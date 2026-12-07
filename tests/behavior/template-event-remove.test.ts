/**
 * A template binding (`bindtap={...}` on a static cell) can lose its handler:
 * the fork compiles member-expression event props into a reactive effect, so
 * the value can flip back to undefined. node-ops.setProperty already clears
 * the listener in that case; the template `setAttribute` path must agree —
 * `setAttribute` receives no `prev` from compiled bindings (element.ts setAttr
 * emits `_$setAttribute(root, el, key, value)`), so the tracked
 * template-events entry is the only evidence that something is bound.
 */
import { beforeEach, describe, expect, it } from 'vitest'

import {
  publishEvent,
  resetRegistry,
} from '../../packages/runtime/src/background/event-registry'
import { flushNow, resetFlushState, setOpsExecutor } from '../../packages/runtime/src/background/flush'
import {
  registerTemplate,
  resetLynxTemplateState,
  setAttribute,
} from '../../packages/runtime/src/background/lynx-template'
import { nodeOps, resetNodeOpsState } from '../../packages/runtime/src/background/node-ops'
import { resetOpsBuffer } from '../../packages/runtime/src/background/ops-buffer'
import { resetShadowState } from '../../packages/runtime/src/background/shadow-element'
import { iterOps, OP } from '../../packages/runtime/src/internal/ops'
import { flushPromises } from '../helpers/async'

function decode(batch: unknown[]): unknown[][] {
  return [...iterOps(batch)].map(f => f as unknown[])
}

function framesOf(batches: unknown[][]): unknown[][] {
  return batches.flatMap(decode)
}

function eventFrame(frames: unknown[][], name: string, op: number = OP.SET_EVENT): unknown[] | undefined {
  return frames.find(f => f[0] === op && f[3] === name)
}

/** Batch collector + a flushed instance whose instantiate frames are dropped. */
function makeHarness(templateId: number): {
  inst: ReturnType<ReturnType<typeof registerTemplate>>
  batches: unknown[][]
} {
  const batches: unknown[][] = []
  setOpsExecutor(b => batches.push([...b]))
  const tmpl = registerTemplate(templateId, { anchors: [], nodeCount: 4 })
  const inst = tmpl()
  flushNow()
  batches.length = 0
  return { inst, batches }
}

describe('template event binding removal', () => {
  beforeEach(() => {
    resetOpsBuffer()
    resetFlushState()
    resetShadowState()
    resetRegistry()
    resetNodeOpsState()
    resetLynxTemplateState()
  })

  it('clears the listener when the handler becomes undefined', () => {
    const { inst, batches } = makeHarness(987101)
    let calls = 0

    setAttribute(inst, inst, 'bindtap', () => calls++)
    flushNow()
    const sign = String(eventFrame(framesOf(batches), 'tap')![4])
    publishEvent(sign, {})
    expect(calls).toBe(1)
    batches.length = 0

    setAttribute(inst, inst, 'bindtap', undefined)
    flushNow()

    const frames = framesOf(batches)
    const removed = eventFrame(frames, 'tap', OP.REMOVE_EVENT)
    expect(removed).toBeDefined()
    expect(removed![1]).toBe(inst.id)
    expect(removed![2]).toBe('bindEvent')
    // No stale prop write may reach the MT alongside the removal.
    expect(frames.some(f => f[0] === OP.SET_PROP && f[2] === 'bindtap')).toBe(false)
    // The old sign is unregistered, not merely unbound on the MT.
    publishEvent(sign, {})
    expect(calls).toBe(1)
  })

  it('only removes the event that cleared', () => {
    const { inst, batches } = makeHarness(987102)
    let taps = 0
    let mouseUps = 0

    setAttribute(inst, inst, 'bindtap', () => taps++)
    setAttribute(inst, inst, 'bindmouseup', () => mouseUps++)
    flushNow()
    const frames = framesOf(batches)
    const tapSign = String(eventFrame(frames, 'tap')![4])
    const mouseUpSign = String(eventFrame(frames, 'mouseup')![4])
    batches.length = 0

    setAttribute(inst, inst, 'bindtap', undefined)
    flushNow()

    const removed = framesOf(batches).filter(f => f[0] === OP.REMOVE_EVENT)
    expect(removed).toHaveLength(1)
    expect(removed[0]![3]).toBe('tap')

    publishEvent(tapSign, {})
    publishEvent(mouseUpSign, {})
    expect(taps).toBe(0)
    expect(mouseUps).toBe(1)
  })

  it('rebinds after a removal with a fresh sign', () => {
    const { inst, batches } = makeHarness(987103)
    let first = 0
    let second = 0

    setAttribute(inst, inst, 'bindtap', () => first++)
    flushNow()
    const oldSign = String(eventFrame(framesOf(batches), 'tap')![4])
    batches.length = 0

    setAttribute(inst, inst, 'bindtap', undefined)
    flushNow()
    setAttribute(inst, inst, 'bindtap', () => second++)
    flushNow()

    const newSign = String(eventFrame(framesOf(batches), 'tap')![4])
    expect(newSign).not.toBe(oldSign)
    publishEvent(newSign, {})
    publishEvent(oldSign, {})
    expect(second).toBe(1)
    expect(first).toBe(0)
  })

  it('ignores a non-function first binding: no event, no prop', () => {
    const { inst, batches } = makeHarness(987104)

    setAttribute(inst, inst, 'bindtap', 42)
    flushNow()

    const frames = framesOf(batches)
    expect(frames.some(f => f[0] === OP.SET_EVENT)).toBe(false)
    expect(frames.some(f => f[0] === OP.SET_PROP)).toBe(false)
  })

  it('emits setEvent → removeEvent → setEvent for the handler swap', () => {
    const { inst, batches } = makeHarness(987105)
    const handler = (): void => {}

    setAttribute(inst, inst, 'bindtap', handler)
    flushNow()
    setAttribute(inst, inst, 'bindtap', undefined)
    flushNow()
    setAttribute(inst, inst, 'bindtap', handler)
    flushNow()

    const relevant = framesOf(batches).filter(
      f =>
        f[0] === OP.SET_EVENT
        || f[0] === OP.REMOVE_EVENT
        || (f[0] === OP.SET_PROP && f[2] === 'bindtap'),
    )
    expect(relevant.map(f => f[0])).toEqual([OP.SET_EVENT, OP.REMOVE_EVENT, OP.SET_EVENT])
  })

  it('does not ship a second REMOVE_EVENT when the cleared cell dies', () => {
    const { inst, batches } = makeHarness(987106)
    const parent = nodeOps.createElement('view')
    nodeOps.insertNode(parent, inst)
    flushNow()

    setAttribute(inst, inst, 'bindtap', () => {})
    flushNow()
    setAttribute(inst, inst, 'bindtap', undefined)
    flushNow()
    expect(framesOf(batches).filter(f => f[0] === OP.REMOVE_EVENT)).toHaveLength(1)

    // The tracked entry is gone, so instance teardown has nothing left to
    // remove — a second REMOVE_EVENT would address an already-cleared binding.
    batches.length = 0
    nodeOps.removeNode(parent, inst)
    flushNow()
    expect(framesOf(batches).some(f => f[0] === OP.REMOVE_EVENT)).toBe(false)
  })

  it('ships the removal through the scheduled flush, not only flushNow()', async () => {
    const { inst, batches } = makeHarness(987107)

    setAttribute(inst, inst, 'bindtap', () => {})
    await flushPromises()
    expect(eventFrame(framesOf(batches), 'tap')).toBeDefined()
    batches.length = 0

    setAttribute(inst, inst, 'bindtap', undefined)
    await flushPromises()

    expect(eventFrame(framesOf(batches), 'tap', OP.REMOVE_EVENT)).toBeDefined()
  })

  it('clears catch* bindings addressed by a numeric id', () => {
    const { inst, batches } = makeHarness(987108)
    const id = inst.id + 1

    setAttribute(inst, id, 'catchtap', () => {})
    flushNow()
    const bound = eventFrame(framesOf(batches), 'tap')!
    expect(bound[1]).toBe(id)
    expect(bound[2]).toBe('catchEvent')
    batches.length = 0

    setAttribute(inst, id, 'catchtap', undefined)
    flushNow()
    const removed = eventFrame(framesOf(batches), 'tap', OP.REMOVE_EVENT)!
    expect(removed[1]).toBe(id)
    expect(removed[2]).toBe('catchEvent')
  })

  it('keeps one REMOVE_EVENT when the cell dies before the handler clears', () => {
    const { inst, batches } = makeHarness(987109)
    const parent = nodeOps.createElement('view')
    nodeOps.insertNode(parent, inst)
    setAttribute(inst, inst, 'bindtap', () => {})
    flushNow()
    batches.length = 0

    // Solid can release the effect in the same tick as the node: the teardown
    // is deferred to drain, so the entry is still tracked when the clear lands.
    nodeOps.removeNode(parent, inst)
    setAttribute(inst, inst, 'bindtap', undefined)
    flushNow()

    const frames = framesOf(batches)
    expect(frames.filter(f => f[0] === OP.REMOVE_EVENT)).toHaveLength(1)
    const removeEvent = frames.findIndex(f => f[0] === OP.REMOVE_EVENT)
    const release = frames.findIndex(f => f[0] === OP.RELEASE)
    expect(removeEvent).toBeGreaterThanOrEqual(0)
    expect(release).toBeGreaterThan(removeEvent)
  })
})
