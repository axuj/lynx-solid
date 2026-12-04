/**
 * Shared payload between the background compiler (producer) and the
 * main-thread template injector (consumer).
 *
 * `skeleton-loader` compiles every background module; the extracted
 * `createCode` functions are pure data (no imports, no module-scope
 * references), so they can ride `module.buildInfo` until the injector writes
 * them into the main-thread asset. Keeping the key and shape here avoids
 * making the loader bundle import the whole injection plugin.
 *
 * rspack's persistent cache does NOT serialize this key (buildInfo is an
 * open-ended record), so the injector rejects a persistent-cache build: a
 * cache hit would skip skeleton-loader and silently inject nothing.
 */

export const MT_TEMPLATES_BUILD_INFO = 'lynx-solid:templates'

export interface MtTemplateRecord {
  /** Content hash of `createCode`; the BG sends it in INSTANTIATE. */
  id: number
  /** Self-contained `function (P, H, S) { … }` for the main thread. */
  createCode: string
  /** Compiler source that produced it — used for diagnostics only. */
  resourcePath: string
}
