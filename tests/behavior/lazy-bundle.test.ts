/**
 * `lynx.loadLazyBundle` + MT prepare contract.
 *
 * The chunk-loading runtime calls `lynx.loadLazyBundle(url, mode, host)`.
 * FetchBundle evaluates the lazy bundle's background section, then asks the
 * main thread to evaluate its main-thread section. The tests pin the pieces
 * that fail silently on device: the background wrapper's `{ init }` shape,
 * the `rLynxPrepareLazyBundleMTS` call, the success-only dedup cache, and the
 * synchronous `.then` the Lepus first screen relies on.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const PREPARE = 'rLynxPrepareLazyBundleMTS'

interface FakeResponse {
  code: number
  url: string
}

interface FakeHandler {
  then: (callback: (response: FakeResponse) => void) => void
  wait?: (timeout: number) => FakeResponse
}

function resetRuntimeGlobals(): void {
  vi.unstubAllGlobals()
  vi.resetModules()
}

beforeEach(() => {
  resetRuntimeGlobals()
})

describe('loadLazyBundle (FetchBundle)', () => {
  it('unwraps the background bundle, prepares the MT, and caches success', async () => {
    const calls: Array<{ method: string, params: unknown }> = []
    let backgroundLoads = 0
    let fetches = 0

    const fakeLynx: {
      loadLazyBundle?: unknown
      fetchBundle: (source: string) => FakeHandler
      loadScript: (section: string, options: { bundleName: string }) => unknown
      getNativeApp: () => {
        callLepusMethod: (method: string, params: unknown, callback?: () => void) => void
      }
    } = {
      loadLazyBundle: undefined,
      fetchBundle(source: string): FakeHandler {
        fetches++
        return {
          then(callback) {
            callback({ code: 0, url: `/bundles/${source}` })
          },
        }
      },
      loadScript(section: string, _options: { bundleName: string }): unknown {
        if (section !== 'background')
          throw new Error(`unexpected section ${section}`)
        backgroundLoads++
        return {
          init(inject: { tt: unknown }) {
            expect(inject.tt).toEqual({ define: expect.any(Function) })
            return { ids: ['c'], modules: {}, runtime: 'bg' }
          },
        }
      },
      getNativeApp() {
        return {
          callLepusMethod(method: string, params: unknown, callback?: () => void) {
            calls.push({ method, params })
            callback?.()
          },
        }
      },
    }

    vi.stubGlobal('lynx', fakeLynx)
    vi.stubGlobal('lynxCoreInject', { tt: { define: () => {} } })
    vi.stubGlobal('__JS__', true)
    vi.stubGlobal('__MAIN_THREAD__', false)

    const { loadLazyBundle } = await import(
      '../../packages/runtime/src/background/lazy-bundle',
    )

    const first = await loadLazyBundle<{ default: unknown }>('src/Lazy.tsx')
    expect(first).toEqual({ ids: ['c'], modules: {}, runtime: 'bg' })
    expect(backgroundLoads).toBe(1)
    expect(calls).toEqual([{
      method: PREPARE,
      params: { url: 'src/Lazy.tsx', host: undefined },
    }])
    expect(fakeLynx.loadLazyBundle).toBe(loadLazyBundle)

    // A repeat load must not re-fetch or re-prepare.
    const second = await loadLazyBundle<{ default: unknown }>('src/Lazy.tsx')
    expect(second).toBe(first)
    expect(fetches).toBe(1)
    expect(calls).toHaveLength(1)
  })

  it('rejects when the main-thread prepare reports failure', async () => {
    let fetches = 0
    let prepares = 0

    vi.stubGlobal('lynx', {
      fetchBundle(): FakeHandler {
        fetches++
        return {
          then(callback) {
            callback({ code: 0, url: '/bundles/src/Lazy.tsx' })
          },
        }
      },
      loadScript(): unknown {
        // The background half evaluated fine; the failure is on the main thread.
        return { ids: ['c'], modules: {}, runtime: 'bg' }
      },
      getNativeApp() {
        return {
          callLepusMethod(_method: string, _params: unknown, callback?: (status?: unknown) => void) {
            prepares++
            // The engine passes the MT handler's return value here.
            callback?.('failed')
          },
        }
      },
    })
    vi.stubGlobal('__JS__', true)
    vi.stubGlobal('__MAIN_THREAD__', false)

    const { loadLazyBundle } = await import(
      '../../packages/runtime/src/background/lazy-bundle',
    )

    await expect(loadLazyBundle('src/Lazy.tsx')).rejects.toThrow(
      'Lazy bundle main-thread prepare failed: src/Lazy.tsx',
    )
    // A failed prepare must not be remembered as a success: the next import has
    // to fetch and ask the main thread again rather than resolve from cache.
    await expect(loadLazyBundle('src/Lazy.tsx')).rejects.toThrow(
      'Lazy bundle main-thread prepare failed: src/Lazy.tsx',
    )
    expect(fetches).toBe(2)
    expect(prepares).toBe(2)
  })

  // Note: this pins *our* cache (a failed load is not remembered), not the
  // user-visible retry story. The chunk-loading runtime keeps the rejected
  // promise per chunk id, so a second `import()` does not reach this code —
  // see the `fetchBundleBgCache` comment.
  it('rejects a failed fetch without remembering it', async () => {
    let fetches = 0

    vi.stubGlobal('lynx', {
      fetchBundle(): FakeHandler {
        fetches++
        return {
          then(callback) {
            callback({ code: 160101, url: '/bundles/broken' })
          },
        }
      },
      loadScript(): never {
        throw new Error('must not evaluate a failed bundle')
      },
      getNativeApp() {
        return { callLepusMethod: () => {} }
      },
    })
    vi.stubGlobal('__JS__', true)
    vi.stubGlobal('__MAIN_THREAD__', false)

    const { loadLazyBundle } = await import(
      '../../packages/runtime/src/background/lazy-bundle',
    )

    await expect(loadLazyBundle('src/Broken.tsx')).rejects.toThrow(
      'Lazy bundle load failed',
    )
    await expect(loadLazyBundle('src/Broken.tsx')).rejects.toThrow(
      'Lazy bundle load failed',
    )
    expect(fetches).toBe(2)
  })

  it('rejects sync mode on a host whose fetchBundle has no wait()', async () => {
    // web-core's `fetchBundle` is an RPC call returning a Promise: there is
    // nothing to block on, so sync mode cannot work there. The rejection has
    // to say that instead of leaking `handler.wait is not a function`.
    vi.stubGlobal('lynx', {
      fetchBundle() {
        return { then: () => {} }
      },
      loadScript(): never {
        throw new Error('must not evaluate')
      },
    })
    vi.stubGlobal('__JS__', true)
    vi.stubGlobal('__MAIN_THREAD__', false)

    const { loadLazyBundle } = await import(
      '../../packages/runtime/src/background/lazy-bundle',
    )

    await expect(loadLazyBundle('src/Sync.tsx', 'sync')).rejects.toThrow(
      'sync mode is device-only',
    )
  })

  it('loads sync mode through the native wait() and resolves through then', async () => {
    const calls: string[] = []
    const chunk = { ids: ['s'], modules: {} }

    vi.stubGlobal('lynx', {
      fetchBundle() {
        return {
          then: () => {},
          wait(timeout: number) {
            calls.push(`wait:${timeout}`)
            return { code: 0, url: '/bundles/src/Sync.tsx' }
          },
        }
      },
      loadScript(section: string, _options: { bundleName: string }) {
        calls.push(`loadScript:${section}`)
        return chunk
      },
      getNativeApp() {
        return {
          callLepusMethod(method: string, _params: unknown, callback?: () => void) {
            calls.push(`lepus:${method}`)
            callback?.()
          },
        }
      },
    })
    vi.stubGlobal('__JS__', true)
    vi.stubGlobal('__MAIN_THREAD__', false)

    const { loadLazyBundle } = await import(
      '../../packages/runtime/src/background/lazy-bundle',
    )

    let seen: unknown
    const promise = loadLazyBundle('src/Sync.tsx', 'sync')
    promise.then((value) => {
      seen = value
    })
    // `makeSyncThen` must have called the callback before this line: the
    // Lepus first screen renders once and cannot wait for a microtask.
    expect(seen).toBe(chunk)
    await expect(promise).resolves.toBe(chunk)
    expect(calls).toEqual(['wait:5', 'loadScript:background', `lepus:${PREPARE}`])
  })

  it('restores globDynamicComponentEntry around the background evaluation', async () => {
    const seen: Array<string | undefined> = []

    vi.stubGlobal('lynx', {
      fetchBundle() {
        return {
          then(callback: (response: FakeResponse) => void) {
            callback({ code: 0, url: '/bundles/src/Nested.tsx' })
          },
        }
      },
      loadScript() {
        seen.push(globalThis.globDynamicComponentEntry)
        return { ids: [], modules: {} }
      },
      getNativeApp() {
        return { callLepusMethod: (_m: string, _p: unknown, cb?: () => void) => cb?.() }
      },
    })
    vi.stubGlobal('globDynamicComponentEntry', 'src/Host.tsx')
    vi.stubGlobal('__JS__', true)
    vi.stubGlobal('__MAIN_THREAD__', false)

    const { loadLazyBundle } = await import(
      '../../packages/runtime/src/background/lazy-bundle',
    )
    await loadLazyBundle('src/Nested.tsx')

    // The bundle wrapper reads it once to resolve its own modules; a nested
    // `import()` must not resolve against the caller's host.
    expect(seen).toEqual(['src/Nested.tsx'])
    expect(globalThis.globDynamicComponentEntry).toBe('src/Host.tsx')
  })

  it('rejects with the version requirement when the engine has no fetchBundle', async () => {
    // SDK < 3.9: there is no fallback path any more, and the failure has to
    // name the reason instead of throwing `fetchBundle is not a function`.
    vi.stubGlobal('lynx', {
      loadScript(): never {
        throw new Error('must not evaluate without fetchBundle')
      },
    })
    vi.stubGlobal('__JS__', true)
    vi.stubGlobal('__MAIN_THREAD__', false)

    const { loadLazyBundle } = await import(
      '../../packages/runtime/src/background/lazy-bundle',
    )

    await expect(loadLazyBundle('src/Lazy.tsx')).rejects.toThrow(
      'Lazy bundle loading requires Lynx SDK 3.9+',
    )
  })
})

describe('makeSyncThen', () => {
  it('keeps a returned thenable unchanged and rejects a throwing callback', async () => {
    const { makeSyncThen } = await import(
      '../../packages/runtime/src/background/lazy-bundle',
    )

    const thenable = { then: () => {} }
    const chained = makeSyncThen(1).call(Promise.resolve(1), () => thenable)
    expect(chained).toBe(thenable)

    const rejected = makeSyncThen(1).call(Promise.resolve(1), () => {
      throw new Error('boom')
    })
    await expect(rejected).rejects.toThrow('boom')
  })
})

describe('prepareLazyBundleMTS', () => {
  it('installs the main-thread chunk and adopts its CSS once', async () => {
    const install = vi.fn()
    const adopt = vi.fn()
    let fetches = 0

    vi.stubGlobal('lynx', {
      fetchBundle(): FakeHandler {
        fetches++
        return {
          then(callback) {
            callback({ code: 0, url: '/bundles/src/Lazy.tsx' })
          },
        }
      },
      loadScript(section: string, _options: { bundleName: string }) {
        expect(section).toBe('main-thread')
        // Device `loadScript` returns the section's completion value (web-core
        // returns `module.exports`). Our wrapper's value is the chunk object,
        // so nothing needs to be called.
        return { ids: ['m'], modules: { a: () => {} } }
      },
    })
    vi.stubGlobal('__lynxSolidInstallLazyChunk', install)
    vi.stubGlobal('__LoadStyleSheet', () => 7)
    vi.stubGlobal('__AdoptStyleSheet', adopt)

    const { installPrepareLazyBundleMTS } = await import(
      '../../packages/runtime/src/main-thread/lazy-bundle',
    )
    installPrepareLazyBundleMTS()
    expect(globalThis.rLynxPrepareLazyBundleMTS).toBeTypeOf('function')

    expect(globalThis.rLynxPrepareLazyBundleMTS!({ url: 'src/Lazy.tsx' })).toBe('ok')
    expect(install).toHaveBeenCalledWith({ ids: ['m'], modules: { a: expect.any(Function) } })
    expect(adopt).toHaveBeenCalledWith(7)

    // Already prepared: the background gets the same answer without re-running.
    expect(globalThis.rLynxPrepareLazyBundleMTS!({ url: 'src/Lazy.tsx' })).toBe('ok')
    expect(fetches).toBe(1)
    expect(install).toHaveBeenCalledTimes(1)
  })

  it('reports a section that exported a factory instead of a chunk', async () => {
    const install = vi.fn()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    vi.stubGlobal('lynx', {
      fetchBundle(): FakeHandler {
        return {
          then(callback) {
            callback({ code: 0, url: '/bundles/src/Lazy.tsx' })
          },
        }
      },
      loadScript(section: string) {
        expect(section).toBe('main-thread')
        // ReactLynx's chunk evaluates to a function and their loader calls it.
        // On device that is the section's completion value; here it is not a
        // chunk, and calling it would be guessing whose convention we got.
        // Installing it would register nothing.
        return (entry: string) => ({ ids: [entry], modules: {} })
      },
    })
    vi.stubGlobal('__lynxSolidInstallLazyChunk', install)

    const { installPrepareLazyBundleMTS } = await import(
      '../../packages/runtime/src/main-thread/lazy-bundle',
    )
    installPrepareLazyBundleMTS()

    expect(globalThis.rLynxPrepareLazyBundleMTS!({ url: 'src/Lazy.tsx' })).toBe('failed')
    expect(install).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledWith(
      '[lynx-solid] lazy bundle main-thread section did not export a chunk',
      expect.objectContaining({ url: 'src/Lazy.tsx', exported: 'function' }),
    )
    error.mockRestore()
  })

  it('leaves globDynamicComponentEntry alone while the MT section runs', async () => {
    // Only the background section's generated code reads this global. The
    // background scopes its own evaluation; the MT section has no such code,
    // so the MT prepare must not touch the caller's value.
    const seen: Array<string | undefined> = []

    vi.stubGlobal('lynx', {
      fetchBundle(): FakeHandler {
        return {
          then(callback) {
            callback({ code: 0, url: '/bundles/src/Scoped.tsx' })
          },
        }
      },
      loadScript() {
        seen.push(globalThis.globDynamicComponentEntry)
        return { ids: [], modules: {} }
      },
    })
    vi.stubGlobal('__lynxSolidInstallLazyChunk', vi.fn())
    vi.stubGlobal('globDynamicComponentEntry', 'src/Host.tsx')

    const { installPrepareLazyBundleMTS } = await import(
      '../../packages/runtime/src/main-thread/lazy-bundle',
    )
    installPrepareLazyBundleMTS()
    expect(globalThis.rLynxPrepareLazyBundleMTS!({ url: 'src/Scoped.tsx' })).toBe('ok')

    expect(seen).toEqual(['src/Host.tsx'])
    expect(globalThis.globDynamicComponentEntry).toBe('src/Host.tsx')
  })

  it('does not mark a url prepared when the install never happened', async () => {
    // The background calls the prepare once per successful load, so nothing in
    // the shipped flow re-enters here. This pins the ordering anyway: a url
    // whose section could not be installed is not recorded as done.
    const install = vi.fn()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    let attempts = 0

    vi.stubGlobal('lynx', {
      fetchBundle(): FakeHandler {
        return {
          then(callback) {
            callback({ code: 0, url: '/bundles/src/Retry.tsx' })
          },
        }
      },
      loadScript() {
        attempts++
        if (attempts === 1)
          throw new Error('section "main-thread" not found')
        return { ids: ['m'], modules: {} }
      },
    })
    vi.stubGlobal('__lynxSolidInstallLazyChunk', install)

    const { installPrepareLazyBundleMTS } = await import(
      '../../packages/runtime/src/main-thread/lazy-bundle',
    )
    installPrepareLazyBundleMTS()

    // A missing section is a BG-only bundle, not a failure.
    expect(globalThis.rLynxPrepareLazyBundleMTS!({ url: 'src/Retry.tsx' })).toBe('ok')
    expect(install).not.toHaveBeenCalled()

    expect(globalThis.rLynxPrepareLazyBundleMTS!({ url: 'src/Retry.tsx' })).toBe('ok')
    expect(install).toHaveBeenCalledTimes(1)
    error.mockRestore()
  })

  it('swallows a throwing module factory and reports the failure', async () => {
    // A throw escaping this handler would leave the background's promise
    // pending forever. The install is fenced and the status says `failed`, so
    // the background rejects the `import()` instead — an error, not a hang.
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    vi.stubGlobal('lynx', {
      fetchBundle(): FakeHandler {
        return {
          then(callback) {
            callback({ code: 0, url: '/bundles/src/Throws.tsx' })
          },
        }
      },
      loadScript() {
        return { ids: ['m'], modules: {} }
      },
    })
    vi.stubGlobal('__lynxSolidInstallLazyChunk', () => {
      throw new Error('factory blew up')
    })

    const { installPrepareLazyBundleMTS } = await import(
      '../../packages/runtime/src/main-thread/lazy-bundle',
    )
    installPrepareLazyBundleMTS()

    expect(globalThis.rLynxPrepareLazyBundleMTS!({ url: 'src/Throws.tsx' })).toBe('failed')
    expect(error).toHaveBeenCalledWith(
      '[lynx-solid] lazy bundle main-thread install failed',
      expect.any(Error),
    )
    error.mockRestore()
  })

  it('guards hosts without __LoadStyleSheet', async () => {
    const install = vi.fn()

    vi.stubGlobal('lynx', {
      fetchBundle(): FakeHandler {
        return {
          then(callback) {
            callback({ code: 0, url: '/bundles/src/Lazy.tsx' })
          },
        }
      },
      loadScript() {
        return { ids: ['m'], modules: {} }
      },
    })
    vi.stubGlobal('__lynxSolidInstallLazyChunk', install)

    const { installPrepareLazyBundleMTS } = await import(
      '../../packages/runtime/src/main-thread/lazy-bundle',
    )
    installPrepareLazyBundleMTS()
    expect(globalThis.rLynxPrepareLazyBundleMTS!({ url: 'src/Lazy.tsx' })).toBe('ok')
    expect(install).toHaveBeenCalledTimes(1)
  })

  it('stays quiet when a non-component chunk has no main-thread section', async () => {
    const install = vi.fn()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const messages = [
      'lynx.loadScript\'s script is empty. key: main-thread bundleName: /bundles/src/util0.js',
      'lynx.loadScript: section "main-thread" not found in bundle /bundles/src/util1.js',
    ]

    for (const [index, message] of messages.entries()) {
      vi.stubGlobal('lynx', {
        fetchBundle(): FakeHandler {
          return {
            then(callback) {
              callback({ code: 0, url: `/bundles/src/util${index}.js` })
            },
          }
        },
        loadScript() {
          throw new Error(message)
        },
      })
      vi.stubGlobal('__lynxSolidInstallLazyChunk', install)

      const { installPrepareLazyBundleMTS } = await import(
        '../../packages/runtime/src/main-thread/lazy-bundle',
      )
      installPrepareLazyBundleMTS()
      expect(globalThis.rLynxPrepareLazyBundleMTS!({ url: `src/util${index}.js` })).toBe('ok')
    }

    expect(install).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
    error.mockRestore()
  })

  it('reports a main-thread section that exists but failed to evaluate', async () => {
    const install = vi.fn()
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    vi.stubGlobal('lynx', {
      fetchBundle(): FakeHandler {
        return {
          then(callback) {
            callback({ code: 0, url: '/bundles/src/broken.js' })
          },
        }
      },
      loadScript() {
        throw new Error('SyntaxError: unexpected token')
      },
    })
    vi.stubGlobal('__lynxSolidInstallLazyChunk', install)

    const { installPrepareLazyBundleMTS } = await import(
      '../../packages/runtime/src/main-thread/lazy-bundle',
    )
    installPrepareLazyBundleMTS()
    expect(globalThis.rLynxPrepareLazyBundleMTS!({ url: 'src/broken.js' })).toBe('failed')

    expect(install).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledWith(
      '[lynx-solid] lazy bundle main-thread prepare failed',
      expect.any(Error),
    )
    error.mockRestore()
  })

  it('reports pending while an asynchronous fetch is still in flight', async () => {
    const install = vi.fn()
    let settle: ((response: { code: number, url: string }) => void) | undefined

    vi.stubGlobal('lynx', {
      fetchBundle(): FakeHandler {
        return {
          then(callback) {
            settle = callback
          },
        }
      },
      loadScript() {
        return { ids: ['m'], modules: {} }
      },
    })
    vi.stubGlobal('__lynxSolidInstallLazyChunk', install)

    const { installPrepareLazyBundleMTS } = await import(
      '../../packages/runtime/src/main-thread/lazy-bundle',
    )
    installPrepareLazyBundleMTS()

    // Web: `fetchBundle` is an async RPC, so the handler returns before its
    // `.then` runs. There is nothing to report yet; the background treats it
    // as success, which is what it did before the status existed.
    expect(globalThis.rLynxPrepareLazyBundleMTS!({ url: 'src/Slow.tsx' })).toBe('pending')
    expect(install).not.toHaveBeenCalled()

    // The work still happens once the fetch lands; only the report is missing.
    settle!({ code: 0, url: '/bundles/src/Slow.tsx' })
    expect(install).toHaveBeenCalledTimes(1)
  })
})
