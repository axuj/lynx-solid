/**
 * mt-template-injection — write the background compiler's template
 * registrations into the main-thread asset.
 *
 * Templates are pure data: `createCode` has no imports and no references to
 * module scope. The background compiles each module once (`skeleton-loader`)
 * and leaves `{ id, createCode, resourcePath }` on `module.buildInfo`; this
 * plugin collects them per bundle and appends `registerSkeleton(id, fn)`
 * calls to that bundle's main-thread asset.
 *
 * Why this stage:
 *
 * - `PROCESS_ASSETS_STAGE_ADDITIONAL` is before the minimizer and before
 *   `MarkMainThreadPlugin` wraps an async MT chunk. That ordering is a stage
 *   inequality, not a plugin-registration race: a lazy section's wrapper ends
 *   with `return __lynxSolidChunk.exports`, and text appended after it would
 *   change the section's completion value (the host reads that value). Text
 *   injected here is inside the wrapper.
 * - The asset set is computed here (initial entry files + async MT groups by
 *   layer), so it does not depend on `lynx:main-thread` being stamped first.
 *
 * Bundle scoping is deliberate: an initial bundle gets only the templates of
 * its background entry, a lazy bundle only those of the async group(s) that
 * share its import origins. A global "all templates" set would hide both
 * missing and cross-bundle leakage.
 */

import type { ChunkGroup, Compilation, Compiler } from '@rspack/core'
import type { MtTemplateRecord } from './mt-template-build-info'
import {
  isMainThreadAsyncGroup,
  LAYERS,
  moduleLayer,
  MT_TEMPLATE_INJECTION_STAGE,
} from './lynx-template-hooks'
import { MT_TEMPLATES_BUILD_INFO } from './mt-template-build-info'

export const PLUGIN_INJECT_MT_TEMPLATES = 'lynx:solid-inject-mt-templates'

const MAIN_THREAD_SUFFIX = '__main-thread'

interface BundleTarget {
  kind: 'initial' | 'lazy'
  /** Diagnostics label: entry name for initial, origin key for lazy. */
  label: string
  mtFiles: string[]
  bgGroups: ChunkGroup[]
}

function isTemplateRecord(value: unknown): value is MtTemplateRecord {
  if (!value || typeof value !== 'object')
    return false
  return 'id' in value
    && typeof value.id === 'number'
    && 'createCode' in value
    && typeof value.createCode === 'string'
    && 'resourcePath' in value
    && typeof value.resourcePath === 'string'
}

/**
 * Collect `{ id, createCode }` from a module and every module concatenated
 * into it. Production builds concatenate modules, so the buildInfo owner is
 * usually a nested module of the chunk's top-level `ConcatenatedModule`.
 */
export function collectModuleTemplates(
  module: unknown,
  out: Map<number, MtTemplateRecord>,
): void {
  if (!module || typeof module !== 'object')
    return

  if ('buildInfo' in module && module.buildInfo && typeof module.buildInfo === 'object') {
    const records = (module.buildInfo as Record<string, unknown>)[MT_TEMPLATES_BUILD_INFO] // as: rspack module boundary, buildInfo is an open record
    if (Array.isArray(records)) {
      for (const record of records) {
        if (!isTemplateRecord(record))
          continue
        const previous = out.get(record.id)
        // Same id means same createCode (content hash); keep the first and let
        // the duplicate collapse instead of appending it twice.
        if (!previous)
          out.set(record.id, record)
      }
    }
  }

  if ('modules' in module && module.modules && typeof module.modules === 'object') {
    for (const nested of module.modules as Iterable<unknown>) // as: rspack concatenated-module boundary, nested modules are modules by construction
      collectModuleTemplates(nested, out)
  }
}

function collectGroupTemplates(
  compilation: Compilation,
  group: ChunkGroup,
): Map<number, MtTemplateRecord> {
  const out = new Map<number, MtTemplateRecord>()
  for (const chunk of group.chunks) {
    for (const module of compilation.chunkGraph.getChunkModulesIterable(chunk))
      collectModuleTemplates(module, out)
  }
  return out
}

function readOrigin(origin: unknown): { resource: string, request: string } {
  if (!origin || typeof origin !== 'object')
    return { resource: '', request: '' }
  const request = 'request' in origin && typeof origin.request === 'string' ? origin.request : ''
  let resource = ''
  if ('module' in origin && origin.module && typeof origin.module === 'object' && 'resource' in origin.module && typeof origin.module.resource === 'string')
    resource = origin.module.resource
  return { resource, request }
}

/**
 * Pair an async MT chunk group with its background counterpart.
 *
 * Both layers run the same `import()` (the MT copy is the graph-only edge
 * `lazyGraphOnlyImports` re-emits from the original source), so the importing
 * module's resource and the request string are identical; only the layer
 * differs. Sorting the pairs makes a merged group compare deterministically.
 */
export function groupOriginKey(group: {
  origins: ReadonlyArray<unknown>
}): string {
  const parts = group.origins.map((origin) => {
    const { resource, request } = readOrigin(origin)
    return `${resource}\0${request}`
  })
  parts.sort()
  return parts.join('\u0001')
}

function isBackgroundAsyncGroup(group: ChunkGroup): boolean {
  if (group.isInitial() || group.origins.length === 0)
    return false
  return group.origins.every(origin => moduleLayer(origin.module) === LAYERS.BACKGROUND)
}

function jsFiles(group: ChunkGroup): string[] {
  return group.getFiles().filter(file => file.endsWith('.js'))
}

/**
 * Render the registrations appended to one MT asset.
 *
 * The leading newline is load-bearing: a chunk asset can end with a
 * `//# sourceMappingURL=…` line comment, and without it the first
 * `registerSkeleton` call would be swallowed by that comment. The trailing
 * `;` is the same trap the old skeleton module documented: consecutive calls
 * otherwise parse as `register(...)(...)`.
 */
export function renderSkeletonRegistrations(
  templates: Iterable<Pick<MtTemplateRecord, 'id' | 'createCode'>>,
): string {
  const lines = ['', '// @generated by pluginSolidLynx — MT skeleton registrations']
  for (const template of templates)
    lines.push(`registerSkeleton(${template.id}, ${template.createCode});`)
  return `${lines.join('\n')}\n`
}

export class MtTemplateInjectionPlugin {
  constructor(private readonly mainThreadFilenames: readonly string[]) {}

  apply(compiler: Compiler): void {
    compiler.hooks.thisCompilation.tap(
      PLUGIN_INJECT_MT_TEMPLATES,
      (compilation) => {
        compilation.hooks.processAssets.tap(
          {
            name: PLUGIN_INJECT_MT_TEMPLATES,
            stage: MT_TEMPLATE_INJECTION_STAGE,
          },
          () => this.#inject(compiler, compilation),
        )
      },
    )
  }

  #inject(compiler: Compiler, compilation: Compilation): void {
    const errors: string[] = []
    const initialTargets: BundleTarget[] = []
    const lazyTargets: BundleTarget[] = []

    // Persistent cache is fatal for this design: rspack serializes the module
    // graph but not the open-ended `buildInfo` record, so a cache hit skips
    // skeleton-loader, leaves `buildInfo` empty, and this plugin injects zero
    // templates. The coverage check would then compare an empty BG set against
    // an empty MT set and pass — a silent blank screen on device. Memory cache
    // is fine: module objects (and their buildInfo) survive in the process.
    const cache = compilation.options.cache
    if (cache && cache.type === 'persistent') {
      errors.push(
        '[mt-template-injection] persistent build cache is enabled, but main-thread '
        + 'templates ride module.buildInfo, which rspack does not serialize. A cache '
        + 'hit would inject no templates and render blank on device. Disable the '
        + 'persistent cache (rsbuild performance.buildCache) for this build.',
      )
    }

    for (const file of this.mainThreadFilenames) {
      const group = compilation.chunkGroups.find(
        candidate => candidate.isInitial() && candidate.getFiles().includes(file),
      )
      if (!group) {
        errors.push(`[mt-template-injection] no initial main-thread chunk group owns ${file}`)
        continue
      }
      const entryName = group.name?.endsWith(MAIN_THREAD_SUFFIX)
        ? group.name.slice(0, -MAIN_THREAD_SUFFIX.length)
        : undefined
      const background = entryName
        ? compilation.entrypoints.get(entryName) ?? compilation.namedChunkGroups.get(entryName)
        : undefined
      if (!background) {
        errors.push(
          `[mt-template-injection] ${file}: no background entry group`
          + `${entryName ? ` named ${entryName}` : ''} (MT group ${group.name ?? '<unnamed>'})`,
        )
        continue
      }
      initialTargets.push({
        kind: 'initial',
        label: entryName ?? file,
        mtFiles: [file],
        bgGroups: [background],
      })
    }

    const matchedBackgroundGroups = new Set<ChunkGroup>()
    for (const group of compilation.chunkGroups) {
      if (!isMainThreadAsyncGroup(group) || group.chunks.length === 0)
        continue
      const key = groupOriginKey(group)
      const backgrounds = compilation.chunkGroups.filter(
        candidate =>
          isBackgroundAsyncGroup(candidate)
          && candidate.chunks.length > 0
          && groupOriginKey(candidate) === key,
      )
      for (const background of backgrounds)
        matchedBackgroundGroups.add(background)
      if (backgrounds.length === 0) {
        errors.push(
          `[mt-template-injection] async main-thread group ${group.name ?? '<unnamed>'} `
          + `has no background counterpart (origins: ${key.replaceAll('\u0001', ' | ')})`,
        )
      }
      lazyTargets.push({
        kind: 'lazy',
        label: key,
        mtFiles: jsFiles(group),
        bgGroups: backgrounds,
      })
    }

    // A background async group that carries templates but was never paired
    // means its components would render blank on the MT. Context imports land
    // here (the MT loader only re-emits string-literal imports); they cannot
    // be registered on the MT, so failing is more honest than shipping them.
    for (const group of compilation.chunkGroups) {
      if (!isBackgroundAsyncGroup(group) || group.chunks.length === 0)
        continue
      if (matchedBackgroundGroups.has(group))
        continue
      if (collectGroupTemplates(compilation, group).size > 0) {
        errors.push(
          `[mt-template-injection] background async group ${group.name ?? '<unnamed>'} `
          + `carries templates but has no main-thread counterpart`,
        )
      }
    }

    const injections = new Map<string, Map<number, MtTemplateRecord>>()
    const targetTemplates: Array<{ target: BundleTarget, ids: Set<number> }> = []

    for (const target of [...initialTargets, ...lazyTargets]) {
      const templates = new Map<number, MtTemplateRecord>()
      for (const background of target.bgGroups) {
        for (const [id, record] of collectGroupTemplates(compilation, background))
          templates.set(id, record)
      }
      const ids = new Set(templates.keys())
      targetTemplates.push({ target, ids })
      for (const file of target.mtFiles) {
        const fileTemplates = injections.get(file) ?? new Map<number, MtTemplateRecord>()
        for (const [id, record] of templates)
          fileTemplates.set(id, record)
        injections.set(file, fileTemplates)
      }
    }

    const initialIds = new Set<number>()
    for (const { target, ids } of targetTemplates) {
      if (target.kind !== 'initial')
        continue
      for (const id of ids)
        initialIds.add(id)
    }

    // Validate per FILE, not per target: two async groups can merge into one
    // MT asset, and then each target's own ids are only a subset of that file's
    // injected union. A per-target comparison would report the other group's
    // templates as "from another bundle".
    const allowedByFile = new Map<string, Set<number>>()
    for (const { target, ids } of targetTemplates) {
      for (const file of target.mtFiles) {
        const allowed = allowedByFile.get(file) ?? new Set<number>()
        for (const id of ids)
          allowed.add(id)
        // A lazy bundle may share components with the initial graph.
        if (target.kind === 'lazy') {
          for (const id of initialIds)
            allowed.add(id)
        }
        allowedByFile.set(file, allowed)
      }
    }

    // Hard coverage check: every template the background compiled for a bundle
    // must reach one of that bundle's main-thread assets. The loop above is
    // expected to satisfy this by construction; asserting it here turns a
    // future refactor that silently drops a bundle into a build failure instead
    // of a blank component on device.
    for (const { target, ids } of targetTemplates) {
      const injected = new Set<number>()
      for (const file of target.mtFiles) {
        for (const id of injections.get(file)?.keys() ?? [])
          injected.add(id)
      }
      for (const id of ids) {
        if (!injected.has(id)) {
          errors.push(
            `[mt-template-injection] ${target.kind} bundle ${target.label}: `
            + `background template ${id} was not written to a main-thread asset`,
          )
        }
      }
    }

    // Leak check: an asset must not receive a template that no target writing
    // to it owns. Initial files have no lazy ids in their allowed set, so this
    // also covers "initial bundle received a lazy-only template".
    for (const [file, injected] of injections) {
      const allowed = allowedByFile.get(file)
      if (!allowed) {
        errors.push(`[mt-template-injection] ${file}: injected without a bundle target`)
        continue
      }
      for (const id of injected.keys()) {
        if (!allowed.has(id)) {
          errors.push(
            `[mt-template-injection] ${file}: received template ${id} from another bundle`,
          )
        }
      }
    }

    const { sources } = compiler.webpack
    for (const [file, templates] of injections) {
      if (templates.size === 0)
        continue
      const asset = compilation.getAsset(file)
      if (!asset) {
        errors.push(`[mt-template-injection] ${file}: asset disappeared before injection`)
        continue
      }
      const records = [...templates.values()].sort((a, b) => a.id - b.id)
      compilation.updateAsset(
        file,
        new sources.ConcatSource(asset.source, renderSkeletonRegistrations(records)),
        { ...asset.info },
      )
    }

    for (const message of errors)
      compilation.errors.push(new compiler.webpack.WebpackError(message))
  }
}
