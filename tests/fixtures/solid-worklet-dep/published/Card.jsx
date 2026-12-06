// Raw JSX behind the package's `.` entry (`published/index.js`). A `.js` entry
// re-exporting a `.jsx` file is the shape @lynx-js/lynx-ui ships: the `.js`
// goes through `solid:deps-swc`, the `.jsx` inherits the background layer and
// is compiled by skeleton-loader.
export function FakeCard() {
  return (
    <view class="fake-card">
      <text>fake-probe-abc</text>
    </view>
  )
}
