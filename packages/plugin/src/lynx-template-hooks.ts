/**
 * Webpack compilation hooks shared with the Lynx template pipeline.
 *
 * Ported from the equivalent plugins in vue-lynx
 * (https://github.com/Huxpro/vue-lynx — Apache-2.0, same author), keeping the
 * same `test:` regex and `lynx:main-thread` asset flag. Kept in sync
 * intentionally; the long-term plan is to delegate marking to
 * `ReactWebpackPlugin` in ReactLynx (https://github.com/lynx-family/lynx-stack,
 * Apache-2.0).
 */

import type { Chunk, Compilation, Compiler } from '@rspack/core'
import { LynxTemplatePlugin } from '@lynx-js/template-webpack-plugin'

import { mainThreadChunkWrapperEnd, mainThreadChunkWrapperStart } from './main-thread-chunk-wrapper'

/** Webpack module layers separating the dual-thread bundles. */
export const LAYERS = {
  BACKGROUND: 'solid:background',
  MAIN_THREAD: 'solid:main-thread',
  /**
   * Modules on the shared MT pipeline: entered through a root edge marked
   * `with { runtime: 'shared' }`, cascaded to every module they import
   * (rule.layer marks the matched target; issuerLayer picks the cascade
   * back up on its own imports). Never carries source rewrites — the
   * closure is pure module-graph state.
   */
  SHARED: 'solid:shared',
} as const

export const PLUGIN_MARK_MAIN_THREAD = 'lynx:solid-mark-main-thread'
export const PLUGIN_CSS_CONFIG = 'lynx:solid-css-config'
export const PLUGIN_LAZY_BUNDLE_RUNTIME = 'lynx:solid-lazy-bundle-runtime'

/** Read `module.layer` without importing @rspack/binding's Module type. */
function moduleLayer(module: unknown): string | undefined {
  if (module && typeof module === 'object' && 'layer' in module)
    return typeof module.layer === 'string' ? module.layer : undefined
  return undefined
}

/**
 * True for an async chunk group produced only by main-thread modules.
 *
 * Both layers run the same `import()` (the MT copy is a graph-only dependency
 * added by worklet-mt-loader), so each layer gets its own chunk group. The MT
 * one is the lazy bundle's `main-thread` section; the background one is its
 * `background` section.
 */
function isMainThreadAsyncGroup(group: {
  isInitial: () => boolean
  origins: ReadonlyArray<{ module?: unknown }>
}): boolean {
  if (group.isInitial() || group.origins.length === 0)
    return false
  return group.origins.every(origin => moduleLayer(origin.module) === LAYERS.MAIN_THREAD)
}

/**
 * Force webpack to generate startup code for MT entry chunks and mark the
 * main-thread asset with `lynx:main-thread: true` so LynxTemplatePlugin routes
 * it to lepusCode.root. Reason for the startup hack: the Lynx
 * engine sets `chunkLoading: 'lynx'` globally and StartupChunkDependenciesPlugin only
 * adds RuntimeGlobals.startup when the chunk has async dependencies; MT entries
 * usually don't, so without this the entry module factories never execute.
 *
 * Async MT chunks (a lazy bundle's main-thread section) are marked too. Their
 * JS is wrapped as a function returning the chunk object, which is what
 * `lynx.loadScript('main-thread')` hands back to the MT prepare handler.
 */
export class MarkMainThreadPlugin {
  constructor(private readonly mainThreadFilenames: string[]) {}

  apply(compiler: Compiler): void {
    const { RuntimeGlobals } = compiler.webpack

    compiler.hooks.thisCompilation.tap(
      PLUGIN_MARK_MAIN_THREAD,
      (compilation) => {
        compilation.hooks.additionalTreeRuntimeRequirements.tap(
          PLUGIN_MARK_MAIN_THREAD,
          (chunk, set) => {
            const entryOptions = chunk.getEntryOptions()
            if (entryOptions?.layer === LAYERS.MAIN_THREAD) {
              set.add(RuntimeGlobals.startup)
              set.add(RuntimeGlobals.require)
            }
          },
        )

        const mark = (filename: string): void => {
          const asset = compilation.getAsset(filename)
          if (asset) {
            compilation.updateAsset(filename, asset.source, {
              ...asset.info,
              'lynx:main-thread': true,
            })
          }
        }

        compilation.hooks.processAssets.tap(
          {
            name: PLUGIN_MARK_MAIN_THREAD,
            stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL,
          },
          () => {
            for (const filename of this.mainThreadFilenames)
              mark(filename)

            for (const group of compilation.chunkGroups) {
              if (!isMainThreadAsyncGroup(group))
                continue
              for (const filename of group.getFiles()) {
                if (filename.endsWith('.js'))
                  mark(filename)
              }
            }
          },
        )

        // The wrapper must run after the minimizer (otherwise it can be
        // treated as removable and collapse the asset) but before devtool
        // finalizes source maps — the same window ReactLynx uses.
        compilation.hooks.processAssets.tap(
          {
            name: `${PLUGIN_MARK_MAIN_THREAD}:wrap`,
            stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_OPTIMIZE_SIZE + 1,
          },
          () => {
            const { ConcatSource } = compiler.webpack.sources
            for (const group of compilation.chunkGroups) {
              if (!isMainThreadAsyncGroup(group))
                continue
              for (const filename of group.getFiles()) {
                if (!filename.endsWith('.js'))
                  continue
                const asset = compilation.getAsset(filename)
                if (!asset)
                  continue
                compilation.updateAsset(
                  filename,
                  old => new ConcatSource(
                    mainThreadChunkWrapperStart(),
                    old,
                    mainThreadChunkWrapperEnd(),
                  ),
                )
              }
            }
          },
        )
      },
    )
  }
}

/**
 * Inject `__lynxSolidInstallLazyChunk` into the main-thread entry chunk, so the
 * MT prepare handler can install a lazy bundle's chunk (module factories) and
 * execute its modules in the realm that actually runs them.
 *
 * Select the chunk by name: a runtime chunk can hold modules from both layers,
 * and injecting there puts the installer in the *background* realm — where the
 * MT handler never sees it and every lazy component's ops fail with
 * `INSTANTIATE: unknown template`.
 *
 * `ensureChunkHandlers` is what pulls `externalInstallChunk` (`__webpack_require__.C`)
 * into that chunk's runtime; the same trigger ReactLynx uses for
 * `processEvalResultByHost`.
 *
 * The generated body follows ReactLynx's `LynxProcessEvalResultRuntimeModule`
 * (Apache-2.0, react-webpack-plugin): install the chunk, then require every
 * module it carries. See THIRD_PARTY_NOTICES.md.
 */
export class LazyBundleRuntimePlugin {
  constructor(private readonly mainThreadChunkNames: ReadonlyArray<string>) {}

  apply(compiler: Compiler): void {
    const { RuntimeGlobals, RuntimeModule, Template } = compiler.webpack

    class InstallLazyChunkRuntimeModule extends RuntimeModule {
      constructor() {
        super('lynx solid lazy chunk installer', RuntimeModule.STAGE_ATTACH)
      }

      override generate(): string {
        return Template.asString([
          'globalThis.__lynxSolidInstallLazyChunk = function (chunk) {',
          Template.indent([
            'if (chunk && chunk.ids && chunk.modules) {',
            Template.indent([
              `${RuntimeGlobals.externalInstallChunk}(chunk);`,
              'for (var moduleId in chunk.modules) {',
              Template.indent(`${RuntimeGlobals.require}(moduleId);`),
              '}',
            ]),
            '}',
            'return chunk;',
          ]),
          '};',
        ])
      }
    }

    compiler.hooks.thisCompilation.tap(
      PLUGIN_LAZY_BUNDLE_RUNTIME,
      (compilation: Compilation) => {
        const once = new WeakSet<Chunk>()
        const isMainThreadChunk = (chunk: Chunk): boolean =>
          chunk.name !== undefined && this.mainThreadChunkNames.includes(chunk.name)

        compilation.hooks.runtimeRequirementInTree
          .for(RuntimeGlobals.ensureChunkHandlers)
          .tap(PLUGIN_LAZY_BUNDLE_RUNTIME, (chunk, set) => {
            if (isMainThreadChunk(chunk))
              set.add(RuntimeGlobals.externalInstallChunk)
          })

        compilation.hooks.runtimeRequirementInTree
          .for(RuntimeGlobals.externalInstallChunk)
          .tap(PLUGIN_LAZY_BUNDLE_RUNTIME, (chunk) => {
            if (once.has(chunk) || !isMainThreadChunk(chunk))
              return
            once.add(chunk)

            compilation.addRuntimeModule(chunk, new InstallLazyChunkRuntimeModule())
          })
      },
    )
  }
}

/**
 * Inject engine compiler options into the encoded template's
 * sourceContent.config. These are read
 * by the engine at template load, but are NOT LynxTemplatePlugin options —
 * the only channel is the beforeEncode hook. The template hooks are stashed
 * per-compilation (shared by every per-entry LynxTemplatePlugin instance),
 * so one tap covers all entries.
 */
export class CSSConfigPlugin {
  constructor(private readonly compilerOptions: Record<string, unknown>) {}

  apply(compiler: Compiler): void {
    compiler.hooks.thisCompilation.tap(
      PLUGIN_CSS_CONFIG,
      (compilation) => {
        const hooks = LynxTemplatePlugin.getLynxTemplatePluginHooks(compilation)
        hooks.beforeEncode.tap(PLUGIN_CSS_CONFIG, (args) => {
          Object.assign(args.encodeData.sourceContent.config, this.compilerOptions)
          return args
        })
      },
    )
  }
}
