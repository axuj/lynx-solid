import { createSignal } from 'solid-js'
import './LazyPanel.css'

/** A second dynamic import, loaded only after the user asks for it. */
export default function LazyPanel() {
  const [open, setOpen] = createSignal(false)

  return (
    <view class="lazy-panel">
      <text class="lazy-panel__title">On-demand panel</text>
      <view class="lazy-panel__button" bindtap={() => setOpen(v => !v)}>
        <text class="lazy-panel__button-label">
          {open() ? 'hide details' : 'show details'}
        </text>
      </view>
      {open() ? <text class="lazy-panel__body">This bundle arrived after the tap.</text> : null}
    </view>
  )
}
