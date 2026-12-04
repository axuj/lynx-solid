// No worklet directive: the old MT loader shelled this module (outside srcRoot)
// and its template never reached the renderer.
export function PlainDep() {
  return (
    <view class="fixture-plain">
      <text>plain dependency</text>
    </view>
  )
}
