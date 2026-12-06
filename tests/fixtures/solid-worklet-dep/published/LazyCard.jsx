// Reached only through the package's `./lazy` entry (`published/lazy.js`), so
// its template belongs to the lazy bundle's main-thread section.
export function FakeLazyCard() {
  return (
    <view class="fake-lazy-card">
      <text>fake-lazy-probe</text>
    </view>
  )
}
