import { describe, expect, it } from 'vitest'
import {
  MT_CHUNK_WRAPPER_STAGE,
  MT_TEMPLATE_INJECTION_STAGE,
} from '../../packages/plugin/src/lynx-template-hooks'
import { MT_TEMPLATES_BUILD_INFO } from '../../packages/plugin/src/mt-template-build-info'
import {
  collectModuleTemplates,
  groupOriginKey,
  renderSkeletonRegistrations,
} from '../../packages/plugin/src/mt-template-injection'

describe('MT template injection', () => {
  it('runs before the async-chunk wrapper', () => {
    // The wrapper's trailing `return` owns the section completion value; the
    // injector must write inside it. Asserting the relation (not two literal
    // numbers) keeps the guard meaningful if rspack renumbers stages.
    expect(MT_TEMPLATE_INJECTION_STAGE).toBeLessThan(MT_CHUNK_WRAPPER_STAGE)
  })

  it('renders one terminated registerSkeleton call per template', () => {
    const text = renderSkeletonRegistrations([
      { id: 11, createCode: 'function (P) { return P.create("view") }' },
      { id: 22, createCode: 'function (P) { return P.create("text") }' },
    ])
    // Leading newline: the chunk asset may end in a sourceMappingURL line
    // comment that would otherwise swallow the first call.
    expect(text.startsWith('\n')).toBe(true)
    expect(text).toContain('registerSkeleton(11, function (P) { return P.create("view") });')
    expect(text).toContain('registerSkeleton(22, function (P) { return P.create("text") });')

    // Evaluate the emitted text the way the host does: consecutive calls
    // without `;` parse as `register(...)(...)` and throw on the second
    // template (the regression the old skeleton module documented).
    const seen: Array<[unknown, unknown]> = []
    new Function('registerSkeleton', text)( // eslint-disable-line no-new-func -- host evaluates the asset text, not a module
      (id: unknown, create: unknown) => { seen.push([id, typeof create]) },
    )
    expect(seen).toEqual([[11, 'function'], [22, 'function']])
  })

  it('collects buildInfo through concatenated modules', () => {
    const out = new Map()
    collectModuleTemplates(
      {
        modules: [
          {
            buildInfo: {
              [MT_TEMPLATES_BUILD_INFO]: [
                { id: 7, createCode: 'function () {}', resourcePath: '/app/src/A.tsx' },
              ],
            },
          },
        ],
      },
      out,
    )
    expect([...out.keys()]).toEqual([7])
  })

  it('pairs MT and BG async groups by origin, ignoring layer', () => {
    const mt = {
      origins: [{
        request: './lazy/Card',
        module: { resource: '/app/src/index.tsx', layer: 'solid:main-thread' },
      }],
    }
    const bg = {
      origins: [{
        request: './lazy/Card',
        module: { resource: '/app/src/index.tsx', layer: 'solid:background' },
      }],
    }
    expect(groupOriginKey(mt)).toBe(groupOriginKey(bg))
    expect(groupOriginKey(mt)).not.toBe(groupOriginKey({
      origins: [{
        request: './lazy/Other',
        module: { resource: '/app/src/index.tsx', layer: 'solid:main-thread' },
      }],
    }))
    expect(groupOriginKey(mt)).not.toBe(groupOriginKey({
      origins: [{
        request: './lazy/Card',
        module: { resource: '/app/src/other.tsx', layer: 'solid:main-thread' },
      }],
    }))
  })
})
