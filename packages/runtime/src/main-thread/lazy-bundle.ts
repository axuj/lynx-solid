/**
 * Main-thread half of FetchBundle code splitting.
 *
 * `lynx.loadLazyBundle` (background) fetches a lazy bundle, evaluates its
 * background section, then calls `rLynxPrepareLazyBundleMTS` on the main
 * thread. This handler evaluates the bundle's `main-thread` section so its
 * `registerSkeleton` / worklet registrations run before the background's ops
 * referencing them arrive, then adopts the bundle's CSS section. It also
 * returns a status: the engine hands that value to the background's
 * `callLepusMethod` callback, so a bundle whose main-thread half never
 * installed turns into a rejected `import()` there instead of a component
 * that renders with no templates.
 *
 * Ported from ReactLynx's `snapshot/lynx/prepareLazyBundleMTS.ts`
 * (Apache-2.0), adapted to our flat MT runtime: instead of routing the eval
 * result through `processEvalResultByHost`, the chunk is installed into the
 * page's webpack runtime through `__lynxSolidInstallLazyChunk` (injected by
 * `pluginSolidLynx`).
 */

import type { LazyBundlePrepareResult } from '../internal/lazy-bundle-prepare'
import { isLepusChunk } from '../internal/lepus-chunk'

const SECTION_MAIN_THREAD = 'main-thread'
const SECTION_CSS = 'CSS'

/**
 * A lazy chunk with no `main-thread` section — a plain `import()` of a
 * non-component module. Device and web-core word it differently:
 * "lynx.loadScript's script is empty" vs `section "main-thread" not found`.
 */
const MISSING_MT_SECTION = /loadScript's script is empty|section .* not found/i

const prepared = new Set<string>()

function prepareLazyBundleMTS(payload: { url: string, host?: string }): LazyBundlePrepareResult {
  // `host` names the loading host's entry in ReactLynx, where one main thread
  // can carry several (`processEvalResultByHost`). We have exactly one MT
  // runtime per page and one installer, so it is accepted and ignored. There
  // is no multi-host support: if a page ever carries more than one MT runtime,
  // this has to become a `Map<host, installer>` instead.
  const { url } = payload
  if (prepared.has(url))
    return 'ok'

  // The engine passes this function's return value to the background's
  // `callLepusMethod` callback, which is how a failed install becomes a
  // rejected `import()` instead of a component that renders with no templates.
  // `'pending'` is the honest answer when the fetch settles asynchronously
  // (always on web): this call has learned nothing yet, and the background
  // treats that as success — the behaviour before the status existed.
  let result: LazyBundlePrepareResult = 'pending'

  let handler
  try {
    handler = lynx.fetchBundle(url, {})
  }
  catch {
    // The bundle never loaded; leave it out of the cache so a later prepare
    // can retry.
    return 'failed'
  }

  try {
    handler.then((response) => {
      if (!response || response.code !== 0) {
        result = 'failed'
        return
      }

      let chunk: unknown
      try {
        // Device `loadScript` returns the section's completion value; web-core
        // returns `module.exports`. Our wrapper is self-invoking and both
        // returns the chunk and writes it to `module.exports`, so either
        // reading yields the same object. (ReactLynx's wrapper evaluates to a
        // function instead, which is why their loader calls the result.)
        //
        // No `globDynamicComponentEntry` scoping here: only the background
        // section's generated code reads that global. `loadBackgroundBundle`
        // sets it for that evaluation; an MT section has no such code.
        chunk = lynx.loadScript(SECTION_MAIN_THREAD, { bundleName: response.url })
      }
      catch (error) {
        // A BG-only bundle has no main-thread section to install; that is
        // expected for a plain `import()` of a non-component module. ReactLynx
        // returns quietly here too. Anything else means the section exists but
        // could not run; ops referencing its templates then fail later with
        // `INSTANTIATE: unknown template`, so surface it — and fail the import
        // rather than render into that later error.
        const message = error instanceof Error ? error.message : String(error)
        if (MISSING_MT_SECTION.test(message)) {
          result = 'ok'
          return
        }
        console.error('[lynx-solid] lazy bundle main-thread prepare failed', error)
        result = 'failed'
        return
      }

      if (!isLepusChunk(chunk)) {
        // A section that exported something else — an empty `module.exports`
        // (the wrapper never ran) or a factory function (ReactLynx's
        // convention, whose loader is the one that calls it). Installing that
        // would register nothing and surface later as a blank component, so
        // fail here instead.
        console.error(
          '[lynx-solid] lazy bundle main-thread section did not export a chunk',
          { url, exported: typeof chunk, keys: chunk && typeof chunk === 'object' ? Object.keys(chunk) : null },
        )
        result = 'failed'
        return
      }

      if (typeof globalThis.__lynxSolidInstallLazyChunk !== 'function') {
        // The installer is injected into the MT entry chunk by the plugin. Its
        // absence means the chunk's runtime was not built by `pluginSolidLynx`
        // (or the installer landed in another realm), so the registrations this
        // section performs never reach the page.
        console.error('[lynx-solid] __lynxSolidInstallLazyChunk is not installed')
        result = 'failed'
        return
      }

      try {
        globalThis.__lynxSolidInstallLazyChunk(chunk)
      }
      catch (error) {
        // A module factory that throws must not escape this callback: the
        // background turns the status below into a rejection, and a throw here
        // would leave that promise pending forever — a hang instead of an
        // error.
        console.error('[lynx-solid] lazy bundle main-thread install failed', error)
        result = 'failed'
        return
      }

      // Cache only after a successful install; a failed prepare stays out of
      // the cache so a later retry can run.
      prepared.add(url)
      result = 'ok'

      if (typeof __LoadStyleSheet !== 'function')
        return
      // Same reason as the install above: nothing here may throw back into the
      // native callback the background is waiting on.
      try {
        const styleSheet = __LoadStyleSheet(SECTION_CSS, response.url)
        if (styleSheet !== null && typeof __AdoptStyleSheet === 'function')
          __AdoptStyleSheet(styleSheet)
      }
      catch (error) {
        console.error('[lynx-solid] lazy bundle stylesheet adopt failed', error)
      }
    })
  }
  catch (error) {
    // A host whose fetch handle has no usable `then` must not take the native
    // callback down with it: report the failure instead of throwing.
    console.error('[lynx-solid] lazy bundle main-thread prepare failed', error)
    result = 'failed'
  }

  return result
}

/** Register the engine's `callLepusMethod` target. */
export function installPrepareLazyBundleMTS(): void {
  globalThis.rLynxPrepareLazyBundleMTS = prepareLazyBundleMTS
}
