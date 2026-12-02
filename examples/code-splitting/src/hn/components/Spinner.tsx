import { Show } from 'solid-js'

export function Spinner(props: { show?: boolean, label?: string }) {
  return (
    <Show when={props.show !== false}>
      <view class="spinner">
        <text class="spinner__label">{props.label ?? 'loading…'}</text>
      </view>
    </Show>
  )
}
