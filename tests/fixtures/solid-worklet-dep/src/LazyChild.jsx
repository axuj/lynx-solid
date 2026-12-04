// Reached only through LazyDep's import(): its template belongs to the lazy
// bundle's MT section, not the initial one.
export function LazyChild() {
  return (
    <view class="fixture-lazy">
      <text>lazy dependency child</text>
    </view>
  )
}
