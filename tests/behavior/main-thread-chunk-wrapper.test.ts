/**
 * Contract test for the async main-thread chunk wrapper.
 *
 * On device `lynx.loadScript(section, { bundleName })` returns the section's
 * completion value; web-core returns `module.exports` after prefixing external
 * bundles with `var exports=(module.exports={});`. Neither host calls anything
 * for us, so the wrapper has to run itself and satisfy both readings.
 *
 * These cases evaluate the *emitted* text the way a host does, instead of
 * stubbing `loadScript` with a shape we hope the host returns. That is what
 * keeps the two halves of the contract (producer and consumer) from drifting.
 */
/* eslint-disable no-new-func -- evaluating the emitted section text in a fresh
   scope is the whole point: the host does the same, and a normal import would
   share the test's `module` / `exports`. */
import { describe, expect, it } from 'vitest'

import {
  mainThreadChunkWrapperEnd,
  mainThreadChunkWrapperStart,
} from '../../packages/plugin/src/main-thread-chunk-wrapper'

const CHUNK_BODY = `
exports.ids = ['lazy-1'];
exports.modules = { './a.js': function () { return 'a' } };
`

/** Assemble a section exactly as the plugin emits it. */
function section(body: string = CHUNK_BODY): string {
  return mainThreadChunkWrapperStart() + body + mainThreadChunkWrapperEnd()
}

/**
 * Run a section the way both hosts do: `module` / `exports` are in scope,
 * the section executes, and the host reads `module.exports` afterwards.
 */
function runSection(
  text: string,
  scope: { module: { exports: unknown } },
): unknown {
  const run = new Function(
    'module',
    'exports',
    text,
  ) as (
    module: { exports: unknown },
    exports: unknown,
  ) => void
  run(scope.module, scope.module.exports)
  return scope.module.exports
}

describe('main-thread chunk wrapper', () => {
  it('publishes the chunk on the outer module.exports', () => {
    // A sentinel: if the wrapper declared its own `module`, the host would
    // still read this value instead of the chunk (the bug that kept lazy
    // components blank on web).
    const scope = { module: { exports: 'untouched' as unknown } }

    const exported = runSection(section(), scope)

    expect(exported).toEqual({
      ids: ['lazy-1'],
      modules: { './a.js': expect.any(Function) },
    })
    expect(scope.module.exports).toBe(exported)
  })

  it('also yields the chunk as the section completion value', () => {
    // A host that reads the evaluation result instead of `module.exports`
    // still gets the chunk, so the wrapper does not depend on which of the
    // two readings the engine implements.
    const evaluate = new Function(
      'module',
      'exports',
      `return ${section()}`,
    ) as (
      module: { exports: unknown },
      exports: unknown,
    ) => unknown

    const module = { exports: {} as unknown }
    expect(evaluate(module, module.exports)).toEqual({
      ids: ['lazy-1'],
      modules: { './a.js': expect.any(Function) },
    })
  })

  it('runs a section without a module object in scope', () => {
    // The `module` guard has to survive hosts that evaluate the section in a
    // scope with no CommonJS globals; the completion value is the chunk.
    const run = new Function(
      `return ${section()}`,
    ) as () => unknown

    expect(run()).toEqual({
      ids: ['lazy-1'],
      modules: { './a.js': expect.any(Function) },
    })
  })
})
