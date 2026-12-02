import { useMainThreadRef } from '@lynx-solid/runtime'
import { createSignal } from 'solid-js'
import './LazyCard.css'

/** The MT element surface a worklet can touch without crossing threads. */
interface MainThreadElement {
  setStyleProperty: (name: string, value: string) => void
}

/**
 * A lazily loaded component with a `'main thread'` worklet. The worklet is the
 * part that only exists if the build produced a main-thread section for this
 * dynamic import — without it the tap handler would be missing on device even
 * though the component itself renders.
 *
 * The handler paints the card green: a console line from the main thread never
 * reaches logcat, so the visible change is what proves the worklet ran.
 */
export default function LazyCard(props: { title?: string }) {
  const [taps, setTaps] = createSignal(0)
  const cardRef = useMainThreadRef<MainThreadElement | null>(null)

  function onTap() {
    'main thread'
    cardRef.current?.setStyleProperty('background-color', '#dcfce7')
    console.log('[code-splitting] LazyCard tap ran on the main thread')
  }

  return (
    <view class="lazy-card" main-thread:ref={cardRef}>
      <text class="lazy-card__title">{props.title ?? 'Lazy card'}</text>
      <text class="lazy-card__body">
        Loaded from its own bundle. taps:
        {taps()}
      </text>
      <view class="lazy-card__button" bindtap={() => setTaps(n => n + 1)}>
        <text class="lazy-card__button-label">increment (background)</text>
      </view>
      <view class="lazy-card__button lazy-card__button--mt" main-thread:bindtap={onTap}>
        <text class="lazy-card__button-label">worklet (main thread)</text>
      </view>
    </view>
  )
}
