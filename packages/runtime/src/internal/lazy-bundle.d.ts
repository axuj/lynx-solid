/**
 * Engine surface used by code splitting that `@lynx-js/types` does not
 * declare yet.
 *
 * `fetchBundle` / `loadScript` are already on `CommonLynx`; what is missing is
 * the MT PAPI for `callLepusMethod` and CSS adoption, and the global hook the
 * chunk-loading runtime calls. They are declared here rather than cast at
 * every call site.
 *
 * Module augmentation of `@lynx-js/types/background` is the same shape
 * ReactLynx uses (`packages/react/runtime/types/types.d.ts`), so the global
 * `lynx` object gains the members without a local cast.
 */

declare module '@lynx-js/types/background' {
  interface NativeApp {
    callLepusMethod: (
      method: string,
      params: unknown,
      callback?: (result: unknown) => void,
    ) => void
  }

  interface Lynx {
    getNativeApp: () => NativeApp
    loadLazyBundle?: <T extends { default: unknown }>(
      source: string,
      mode?: 'sync' | 'async',
      host?: string,
    ) => Promise<T>
  }
}

declare global {
  /* eslint-disable vars-on-top -- ambient globalThis augmentation requires var */
  /**
   * Set while a dynamic component's bundle is being evaluated — by
   * `loadLazyBundle` on the background, by `rLynxPrepareLazyBundleMTS` on the
   * main thread.
   */
  var globDynamicComponentEntry: string | undefined

  /** MT-only PAPI: load / adopt a lazy bundle's CSS section. */
  function __LoadStyleSheet(section: string, bundleName: string): number | null
  function __AdoptStyleSheet(styleSheet: number): void
}

export {}
