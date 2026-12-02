/**
 * `lynx.loadLazyBundle` — the background-thread half of code splitting.
 *
 * The chunk-loading runtime (`@lynx-js/chunk-loading-webpack-plugin`) calls
 * this when an `import()` needs a bundle that was split out of the main
 * template. It ports ReactLynx's FetchBundle implementation
 * (`packages/react/runtime/src/core/lynx/lazy-bundle.ts`, Apache-2.0): fetch
 * the bundle, evaluate its background section, then ask the main thread to
 * evaluate the main-thread section (worklet/skeleton registration) and adopt
 * its CSS. The main thread reports back through the `callLepusMethod` return
 * value; a `failed` report rejects the `import()` instead of resolving into a
 * component whose templates were never registered.
 *
 * The legacy `QueryComponent` path for SDK < 3.9 is not implemented:
 * `lynx.fetchBundle` is the contract, and a device without it gets a clear
 * load error.
 */

// RuntimeWrapperWebpackPlugin injects `lynxCoreInject` as a bare parameter of
// the bundle wrapper; the same identifier is visible inside every module in
// the bundle. It is absent on web (no wrapper), hence the typeof guard.
declare let lynxCoreInject:
  | {
    tt?: unknown
  }
  | null
  | undefined

const SECTION_BACKGROUND = 'background'
const LYNX_LAZY_SYNC_TIMEOUT_SECONDS = 5
const PREPARE_LAZY_BUNDLE_MTS = 'rLynxPrepareLazyBundleMTS'

export type LazyBundleMode = 'sync' | 'async'

/**
 * Constraint on the resolved value, not its real shape: `import()` resolves to
 * the evaluated *chunk* (`{ ids, modules }`), and `lazy()`'s `.then` picks the
 * module out of it. Every lazy module must have a `default`, which is what the
 * constraint is here to keep true.
 */
export interface LazyBundleModule {
  default: unknown
}

/**
 * Background-thread dedup cache: a `source` whose FetchBundle load fully
 * succeeded maps to its chunk, so a repeat load returns the same result
 * without re-fetching or re-triggering the main-thread prepare. Only populated
 * on success, so a failure never becomes permanent *here*.
 *
 * The chunk-loading runtime keeps the load promise in `installedChunks[chunkId]`
 * and never clears it on rejection, so a second `import()` of the same chunk
 * re-awaits the same rejected promise instead of calling back in. Recovering
 * from a failed bundle needs a page reload; `Loading`'s `reset` only helps for
 * failures that happen after the chunk resolved.
 */
const fetchBundleBgCache = new Map<string, unknown>()

/**
 * To make code below work for
 * `const App1 = lazy(() => import('./x').then(({ App1 }) => ({ default: App1 })))`
 * and `const App2 = lazy(() => import('./x').then(({ App2 }) => ({ default: App2 })))`,
 * the resolved value must look like a Promise but call `then` synchronously.
 *
 * Lepus runs the first screen once; a microtask-only resolve would leave the
 * lazy component out of that pass.
 */
export function makeSyncThen<T>(result: T): Promise<T>['then'] {
  return function <TR1 = T, TR2 = never>(
    this: Promise<T>,
    onFulfilled?: ((value: T) => TR1 | PromiseLike<TR1>) | null,
    _onRejected?: ((reason: unknown) => TR2 | PromiseLike<TR2>) | null,
  ): Promise<TR1 | TR2> {
    if (!onFulfilled)
      return this as Promise<TR1 | TR2>

    let returned: TR1 | PromiseLike<TR1>
    try {
      returned = onFulfilled(result)
    }
    catch (error) {
      return Promise.reject(error)
    }

    if (returned && typeof (returned as PromiseLike<TR1>).then === 'function') {
      // `lazy(() => import('./x').then(() => new Promise(...)))` cannot settle
      // on Lepus' first screen; hand the thenable back unchanged rather than
      // wrapping it in another Promise whose callback never fires.
      return returned as Promise<TR1>
    }

    const value = returned as TR1 // as: the thenable branch above can't be excluded from the union
    const promise = new Promise<TR1>(resolve => resolve(value))
    promise.then = makeSyncThen(value)
    return promise
  }
}

interface BackgroundBundleWrapper {
  init: (inject: { tt: unknown }) => unknown
}

function isBackgroundBundleWrapper(result: unknown): result is BackgroundBundleWrapper {
  return !!result
    && typeof result === 'object'
    && 'init' in result
    && typeof result.init === 'function'
}

/**
 * `lynx.loadScript('background')` normally returns the chunk object that the
 * chunk-loading runtime installs. On device the background bundle is wrapped
 * by `RuntimeWrapperWebpackPlugin`; with `bundleSupportLoadScript` on, that
 * wrapper returns `{ init }` and expects the caller to invoke it with `tt`.
 * Web hosts and pre-wrapped bundles return the chunk object directly.
 */
function unwrapBackgroundBundle(result: unknown): unknown {
  if (isBackgroundBundleWrapper(result)) {
    const tt = typeof lynxCoreInject !== 'undefined' && lynxCoreInject
      ? lynxCoreInject.tt
      : undefined
    if (tt !== undefined)
      return result.init({ tt })
  }
  return result
}

/**
 * Evaluate a background section with `globalThis.globDynamicComponentEntry`
 * set to `entry` (restored afterwards). The bundle wrapper reads it once, so
 * without this its modules — and nested `import()`s — would resolve against
 * the caller's host.
 */
function loadBackgroundBundle<T>(bundleName: string, entry: string): T {
  const previous = globalThis.globDynamicComponentEntry
  globalThis.globDynamicComponentEntry = entry
  try {
    return unwrapBackgroundBundle(
      lynx.loadScript<unknown>(SECTION_BACKGROUND, { bundleName }),
    ) as T
  }
  finally {
    globalThis.globDynamicComponentEntry = previous
  }
}

/**
 * Delays before re-trying `lynx.loadScript('background')`.
 *
 * On web the host registers a fetched bundle's background section with the
 * worker *after* `fetchBundle` resolves: `web-core` resolves the fetch on the
 * decode worker's `done` message, while the Manifest section's
 * `updateBTSChunk` RPC lands in the worker a moment later. A `loadScript`
 * issued in between misses the section map and falls back to fetching
 * `/background` from the host origin, which 404s. Device hosts have the
 * section ready synchronously, so only this error is retried — a bundle that
 * genuinely lacks the section fails identically every time.
 */
const BACKGROUND_SECTION_RETRY_DELAYS_MS = [0, 20, 80, 200]

function isSectionNotLoadedError(error: unknown): boolean {
  return error instanceof Error && /^Failed to load .*status: \d+/.test(error.message)
}

async function loadBackgroundBundleWhenReady<T>(bundleName: string, entry: string): Promise<T> {
  let lastError: unknown
  for (const delay of BACKGROUND_SECTION_RETRY_DELAYS_MS) {
    if (delay > 0)
      await new Promise<void>((resolve) => { setTimeout(() => resolve(), delay) })
    try {
      return loadBackgroundBundle<T>(bundleName, entry)
    }
    catch (error) {
      if (!isSectionNotLoadedError(error))
        throw error
      lastError = error
    }
  }
  throw lastError
}

/**
 * Load a dynamic component from `source`. Installed as
 * `lynx.loadLazyBundle`; the chunk-loading runtime calls it with the bundle
 * URL and the import's mode.
 */
export const loadLazyBundle: <T extends LazyBundleModule>(
  source: string,
  mode?: LazyBundleMode,
  host?: string,
) => Promise<T> = /* #__PURE__ */ (() => {
  function loadLazyBundleWithFetchBundle<T extends LazyBundleModule>(
    source: string,
    mode?: LazyBundleMode,
    host?: string,
  ): Promise<T> {
    // SDK < 3.9 has no `fetchBundle`; reject with that reason instead of the
    // generic `fetchBundle is not a function`.
    if (typeof lynx === 'undefined' || typeof lynx.fetchBundle !== 'function') {
      return Promise.reject(
        new Error(
          `Lazy bundle loading requires Lynx SDK 3.9+ (lynx.fetchBundle is unavailable): ${source}`,
        ),
      )
    }

    const isMainThread = typeof __MAIN_THREAD__ !== 'undefined' && __MAIN_THREAD__
    const isJs = typeof __JS__ !== 'undefined' && __JS__

    if (isMainThread) {
      // The main thread never resolves a lazy component: the background owns
      // the module and renders it, and the MT's copy of the chunk only
      // registers templates (see `main-thread/lazy-bundle.ts`). So this arm
      // warms the native bundle cache and then stays pending.
      //
      // Under `enableMtIfr` the build refuses dynamic imports, so an app
      // module cannot reach this arm. A module the gate does not scan (the
      // shared layer) still can — and gets this never-settling promise.
      //
      // So this copy has nothing to hand back — it only warms the native
      // bundle cache so the background's own fetch is cheap, and stays pending
      // forever. The chunk's `main-thread` section is evaluated by
      // `rLynxPrepareLazyBundleMTS` when the background asks for it.
      //
      // It used to call `lynx.loadScript('main-thread', …)(source)` and treat
      // the result as a module. On device `loadScript` returns the section's
      // completion value: ours is the chunk record, not a function, so that
      // call threw and was swallowed into a promise that never settles — the
      // same outcome, with a lie in between. (ReactLynx's wrapper evaluates to
      // a function, so the same call is valid for their chunk.)
      try {
        lynx.fetchBundle(source, {})
      }
      catch {}
      return new Promise<T>(() => {})
    }

    if (!isJs)
      throw new Error('unreachable')

    const cached = fetchBundleBgCache.get(source)
    if (cached !== undefined) {
      const chunk = cached as T // as: cache is keyed by URL; T is per-call
      const promise: Promise<T> = Promise.resolve(chunk)
      promise.then = makeSyncThen(chunk)
      return promise
    }

    if (mode === 'sync') {
      let handler
      try {
        handler = lynx.fetchBundle(source, {})
      }
      catch (error) {
        return Promise.reject(toError(error))
      }
      // Blocking the first screen needs the native handle's `wait()`. The web
      // host returns a plain Promise (an RPC call to the worker), so there is
      // nothing to wait on synchronously; reject with that reason.
      if (typeof handler?.wait !== 'function') {
        return Promise.reject(new Error(
          `[lynx-solid] import(..., { with: { mode: 'sync' } }) needs the native fetchBundle handle's wait(); `
          + `the web host returns a Promise, so sync mode is device-only. Use the default async mode with <Loading>. (${source})`,
        ))
      }

      let response
      try {
        response = handler.wait(LYNX_LAZY_SYNC_TIMEOUT_SECONDS)
      }
      catch (error) {
        return Promise.reject(toError(error))
      }
      if (!response || response.code !== 0) {
        console.error('[lynx-solid] Lazy bundle load failed', response)
        const error = new Error(`Lazy bundle load failed, schema: ${source}`)
        Reflect.set(error, 'cause', JSON.stringify(response))
        return Promise.reject(error)
      }

      let result: T
      try {
        result = loadBackgroundBundle<T>(response.url, source)
      }
      catch (error) {
        return Promise.reject(toError(error))
      }

      // The engine passes the MT handler's return value to this callback
      // (`TemplateAssembler::CallLepusMethod` ends with
      // `CallJSApiCallbackWithValue`). On device it runs synchronously, so the
      // status is known before this branch returns.
      let prepareResult: unknown
      try {
        lynx.getNativeApp().callLepusMethod(
          PREPARE_LAZY_BUNDLE_MTS,
          { url: source, host },
          (status) => {
            prepareResult = status
          },
        )
      }
      catch (error) {
        return Promise.reject(toError(error))
      }
      if (prepareResult === 'failed') {
        return Promise.reject(
          new Error(`[lynx-solid] Lazy bundle main-thread prepare failed: ${source}`),
        )
      }

      fetchBundleBgCache.set(source, result)
      const promise: Promise<T> = Promise.resolve(result)
      promise.then = makeSyncThen(result)
      return promise
    }

    return new Promise<T>((resolve, reject) => {
      let handler
      try {
        handler = lynx.fetchBundle(source, {})
      }
      catch (error) {
        reject(toError(error))
        return
      }

      handler.then((response) => {
        if (!response || response.code !== 0) {
          console.error('[lynx-solid] Lazy bundle load failed', response)
          const error = new Error(`Lazy bundle load failed, schema: ${source}`)
          Reflect.set(error, 'cause', JSON.stringify(response))
          reject(error)
          return
        }

        loadBackgroundBundleWhenReady<T>(response.url, source).then(
          (result) => {
            // On device the bundle is already in the native cache, so the
            // MT's `.then` may fire immediately; on web it is an ordinary
            // promise and runs in a microtask. Either way the background
            // resolves only in this `callLepusMethod` callback, i.e. after the
            // MT snapshots are registered.
            try {
              lynx.getNativeApp().callLepusMethod(
                PREPARE_LAZY_BUNDLE_MTS,
                { url: source, host },
                (prepareResult) => {
                  // `'failed'` means the section exists but its registrations
                  // never happened. Resolving now would render a component
                  // with no templates and fail later as `INSTANTIATE: unknown
                  // template`, far from the cause.
                  //
                  // `'pending'` (the MT fetch settled asynchronously — always
                  // the case on web) is treated as success: the main thread
                  // still logs its own failure, and there is nothing more to
                  // wait for here.
                  if (prepareResult === 'failed') {
                    reject(
                      new Error(
                        `[lynx-solid] Lazy bundle main-thread prepare failed: ${source}`,
                      ),
                    )
                    return
                  }
                  fetchBundleBgCache.set(source, result)
                  resolve(result)
                },
              )
            }
            catch (error) {
              reject(toError(error))
            }
          },
          error => reject(toError(error)),
        )
      })
    })
  }

  return loadLazyBundleWithFetchBundle
})()

// Keep the install outside the `#__PURE__`-annotated IIFE above: the
// annotation lets the bundler drop the call when nobody imports
// `loadLazyBundle`, and the assignment with it, leaving the chunk-loading
// runtime calling an undefined hook. A top-level member assignment on an
// unknown global is a side effect the optimizer keeps.
if (typeof lynx !== 'undefined')
  lynx.loadLazyBundle = loadLazyBundle

function toError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value))
}
