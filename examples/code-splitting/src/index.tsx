import { render } from '@lynx-solid/runtime'
import { createSignal, Errored, lazy, Loading, Show } from 'solid-js'
import './app.css'

// Each `lazy()` owns one dynamic import. The same component used twice below
// shares this promise — the bundle is fetched and evaluated once.
const LazyCard = lazy(() => import('./lazy/LazyCard'))
const LazyPanel = lazy(() => import('./lazy/LazyPanel'))

// A rejected import exercises the error UI without shipping a broken chunk.
// The rejection comes from the loader function itself, so `Errored`'s reset can
// retry it. A real failed bundle load is cached by the chunk-loading runtime
// and stays failed until the page reloads.
const BrokenCard = lazy(() =>
  Promise.reject(new Error('simulated lazy bundle failure')),
)

function Hint(props: { children: string }) {
  return <text class="hint">{props.children}</text>
}

function App() {
  const [showPanel, setShowPanel] = createSignal(false)

  return (
    <scroll-view class="page" scroll-y>
      <text class="title">Code splitting</text>
      <text class="subtitle">
        lazy() + Loading, one bundle per dynamic import
      </text>

      <Loading fallback={<Hint>loading LazyCard…</Hint>}>
        <LazyCard />
      </Loading>

      {/* Second use of the same lazy component: no second fetch. */}
      <Loading fallback={<Hint>loading second copy…</Hint>}>
        <LazyCard title="Second copy (same bundle)" />
      </Loading>

      <view class="button" bindtap={() => setShowPanel(true)}>
        <text class="button-label">load LazyPanel on demand</text>
      </view>

      <Show when={showPanel()}>
        <Loading fallback={<Hint>loading LazyPanel…</Hint>}>
          <LazyPanel />
        </Loading>
      </Show>

      <Errored
        fallback={(err, reset) => (
          <view class="error">
            <text class="error-title">Lazy load failed</text>
            <text class="error-body">{String(err())}</text>
            <view class="button" bindtap={reset}>
              <text class="button-label">retry</text>
            </view>
          </view>
        )}
      >
        <Loading fallback={<Hint>loading BrokenCard…</Hint>}>
          <BrokenCard />
        </Loading>
      </Errored>
    </scroll-view>
  )
}

render(() => <App />)
