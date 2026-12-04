/**
 * `createCode` is a static skeleton: `buildCreateCode` emits only PAPI calls
 * and JSON literals, so dynamic expressions never reach it. Source syntax the
 * device parser cannot handle (`?.`, `??`, logical assignment) is lowered by
 * rspack's swc pass in the module code; the template string is metadata and
 * never goes through that pass, so the invariant is that it cannot contain
 * the operators in the first place.
 *
 * These tests pin the invariant on real compiler output instead of scanning
 * the appended text with a hand-maintained operator blacklist.
 */

import { describe, expect, it } from 'vitest'
import { compileDomModule } from '../../packages/compiler/src/dom-compile'

const DYNAMIC_SRC = `
import { createSignal } from 'solid-js'
const [on] = createSignal(true)
const user = { name: 'ada' }
function App() {
  return (
    <view class="card">
      <text>{user?.name ?? 'anon'}</text>
      <text>{on() ? 'on' : 'off'}</text>
    </view>
  )
}
`

const PLAIN_SRC = `
import { createSignal } from 'solid-js'
const [on] = createSignal(true)
function App() {
  return (
    <view class="card">
      <text>{name()}</text>
      <text>{on() ? 'on' : 'off'}</text>
    </view>
  )
}
`

const DEVICE_UNSUPPORTED = /\?\.|\?\?|\|\|=|&&=/

describe('template createCode syntax', () => {
  it('keeps device-unsupported operators out of createCode', () => {
    const { code, templates } = compileDomModule(DYNAMIC_SRC)
    expect(templates).toHaveLength(1)
    // The module code still carries them; swc lowers it for the device.
    expect(code).toMatch(/\?\./)
    expect(code).toMatch(/\?\?/)
    expect(templates[0]!.createCode).not.toMatch(DEVICE_UNSUPPORTED)
  })

  it('does not let dynamic expressions change the skeleton', () => {
    const dynamic = compileDomModule(DYNAMIC_SRC)
    const plain = compileDomModule(PLAIN_SRC)
    // Same static tree — `view.card` with two dynamic text slots — so the
    // optional chain and nullish coalescing cannot influence createCode.
    expect(dynamic.templates[0]!.createCode).toBe(plain.templates[0]!.createCode)
  })

  it('keeps operators inside static text as string literals', () => {
    const { templates } = compileDomModule(
      'function App() { return <view><text>?? and ?.</text></view> }',
    )
    expect(templates[0]!.createCode).toContain('P.prop(e1,"text","?? and ?.")')
  })
})
