// Worklet-bearing dependency. The file itself reaches worklet-mt-loader because
// `.jsx` is in the built-in JS rule include union; includeWorkletPackages keeps
// the package's own bare imports in the MT graph, which is what the allowlist
// means for MT worklets.
//
// The worklet body deliberately uses `?.` and `??=` — the MT worklet transform
// must downlevel both, because Lepus rejects them. The integration test reads
// the emitted `registerWorklet` block and asserts neither survives.
export function WorkletDep() {
  return (
    <view
      class="fixture-worklet"
      main-thread:bindtap={(event) => {
        'main thread'
        let value = event?.detail?.value
        value ??= 1
        return value
      }}
    >
      <text>worklet dependency</text>
    </view>
  )
}
