import { render } from '@lynx-solid/runtime'
import { createMemo, createSignal, For, Show } from 'solid-js'

interface PointerLike {
  detail?: { x?: number }
  touches?: Array<{ x?: number, pageX?: number, clientX?: number }>
  x?: number
  clientX?: number
}

interface Circle {
  id: number
  x: number
  y: number
  r: number
}

const sliderWidth = 200 // slider track width in px
const minRadius = 5
const maxRadius = 150

const DOUBLE_TAP_DELAY = 300 // ms

// The background thread has no `window` (native has none, the web host runs
// it in a worker), so the slider cannot derive its track position from
// `innerWidth`. It measures the track with `boundingClientRect` instead —
// the same approach as `@lynx-js/lynx-ui-slider` — and feeds the touch x
// through the measured bounds. `detail.x` is page-relative on native and
// lynx-view-relative on web, matching what `boundingClientRect` returns.
const isWeb = typeof SystemInfo !== 'undefined' && String(SystemInfo.platform) === 'web'

let nextId = 0

function App() {
  const [history, setHistory] = createSignal<Circle[][]>([[]])
  const [historyIndex, setHistoryIndex] = createSignal(0)
  const [circles, setCircles] = createSignal<Circle[]>([])
  const [selectedId, setSelectedId] = createSignal(-1)
  const [showModal, setShowModal] = createSignal(false)

  const [lastTapTime, setLastTapTime] = createSignal(0)
  const [lastTapId, setLastTapId] = createSignal(-1)

  // Slider interaction state. Mirrors lynx-ui-slider: bounds are measured
  // asynchronously, so the first move waits for the rect before mapping.
  let trackLeft = 0
  let trackWidth = 0
  let trackMeasured = false
  let measuring = false
  let pointerActive = false
  let pendingX: number | null = null
  let pendingEnd = false

  const selectedCircle = createMemo(() => {
    return circles().find(c => c.id === selectedId())
  })

  const setSliderValue = (val: number): void => {
    const r = Math.max(minRadius, Math.min(maxRadius, val))
    setCircles(prev => prev.map(c => c.id === selectedId() ? { ...c, r } : c))
  }

  function onCanvasTap(e: { detail?: { x?: number, y?: number }, touches?: Array<{ pageX?: number, pageY?: number }> }): void {
    if (showModal()) {
      closeModal()
      return
    }

    // Tap coordinates are relative to the full view.
    const x = e.detail?.x ?? e.touches?.[0]?.pageX ?? 0
    const y = e.detail?.y ?? e.touches?.[0]?.pageY ?? 0

    const hit = [...circles()].reverse().find((c) => {
      const dx = c.x - x
      const dy = c.y - y
      return Math.sqrt(dx * dx + dy * dy) <= c.r
    })

    if (hit) {
      handleCircleTap(hit.id)
    }
    else {
      setCircles(prev => [...prev, { id: nextId++, x, y, r: 30 }])
      setSelectedId(-1)
      push()
    }
  }

  function handleCircleTap(circleId: number): void {
    const now = Date.now()
    const timeSinceLastTap = now - lastTapTime()

    if (lastTapId() === circleId && timeSinceLastTap < DOUBLE_TAP_DELAY) {
      setShowModal(true)
      setLastTapId(-1)
      setLastTapTime(0)
    }
    else {
      setSelectedId(circleId)
      setLastTapId(circleId)
      setLastTapTime(now)
    }
  }

  function closeModal(): void {
    if (showModal()) {
      setShowModal(false)
      push()
    }
  }

  function getWebPointerX(e: PointerLike): number {
    // Modern web events and boundingClientRect use lynx-view coordinates.
    // Older web runtimes expose only viewport coordinates for both APIs.
    const candidates = [
      e.touches?.[0]?.x,
      e.x,
      e.detail?.x,
      e.touches?.[0]?.clientX,
      e.clientX,
    ]
    for (const candidate of candidates) {
      if (typeof candidate === 'number' && Number.isFinite(candidate))
        return candidate
    }
    return Number.NaN
  }

  function getTouchX(e: PointerLike): number {
    if (isWeb)
      return getWebPointerX(e)
    return Number(e.detail?.x ?? e.touches?.[0]?.pageX)
  }

  function getMouseX(e: PointerLike): number {
    if (isWeb)
      return getWebPointerX(e)
    const touchX = Number(e.touches?.[0]?.clientX)
    return Number.isFinite(touchX) ? touchX : Number(e.clientX)
  }

  function updateBounds(res: { left?: unknown, width?: unknown }): boolean {
    const left = typeof res.left === 'number' ? res.left : Number.NaN
    const width = typeof res.width === 'number' ? res.width : Number.NaN
    if (!Number.isFinite(left) || !Number.isFinite(width) || width <= 0) {
      trackWidth = 0
      trackMeasured = false
      return false
    }
    trackLeft = left
    trackWidth = width
    trackMeasured = true
    return true
  }

  function applySliderX(x: number): void {
    if (!Number.isFinite(x) || trackWidth <= 0)
      return
    const percentage = Math.max(0, Math.min(1, (x - trackLeft) / trackWidth))
    setSliderValue(minRadius + percentage * (maxRadius - minRadius))
  }

  function measureBounds(): void {
    if (measuring)
      return
    measuring = true
    lynx.createSelectorQuery()
      .select('#radius-slider-track')
      .invoke({
        method: 'boundingClientRect',
        params: {
          androidEnableTransformProps: true,
          iosEnableTransformProps: true,
          harmonyEnableTransformProps: true,
        },
        success: (res: { left?: unknown, width?: unknown }) => {
          measuring = false
          if (updateBounds(res)) {
            const x = pendingX
            pendingX = null
            if (x !== null)
              applySliderX(x)
            if (pendingEnd)
              finishSliderInteraction()
          }
          else if (pendingEnd) {
            finishSliderInteraction()
          }
        },
        fail: () => {
          measuring = false
          if (pendingEnd)
            finishSliderInteraction()
        },
      })
      .exec()
  }

  function finishSliderInteraction(): void {
    pointerActive = false
    pendingEnd = false
    pendingX = null
  }

  function handleSliderStart(x: number): void {
    if (!Number.isFinite(x))
      return
    pointerActive = true
    pendingEnd = false
    pendingX = x
    trackMeasured = false
    measureBounds()
  }

  function handleSliderMove(x: number): void {
    if (!pointerActive || !Number.isFinite(x))
      return
    if (!trackMeasured || trackWidth <= 0) {
      pendingX = x
      measureBounds()
      return
    }
    applySliderX(x)
  }

  function handleSliderEnd(): void {
    pointerActive = false
    if (pendingX !== null && !trackMeasured && measuring) {
      pendingEnd = true
      return
    }
    finishSliderInteraction()
  }

  function onSliderLayout(e: { detail?: { width?: number }, params?: { width?: number } }): void {
    const width = Number(e.detail?.width ?? e.params?.width)
    if (Number.isFinite(width) && width > 0) {
      trackWidth = width
      trackMeasured = false
      measureBounds()
    }
    else {
      trackWidth = 0
      trackMeasured = false
    }
  }

  function push(): void {
    const snapshot = circles().map(c => ({ ...c }))
    const idx = historyIndex() + 1
    setHistory(prev => [...prev.slice(0, idx), snapshot])
    setHistoryIndex(idx)
  }

  function undo(): void {
    if (historyIndex() > 0) {
      const idx = historyIndex() - 1
      setCircles(history()[idx].map(c => ({ ...c })))
      setHistoryIndex(idx)
      setSelectedId(-1)
      setShowModal(false)
    }
  }

  function redo(): void {
    if (historyIndex() < history().length - 1) {
      const idx = historyIndex() + 1
      setCircles(history()[idx].map(c => ({ ...c })))
      setHistoryIndex(idx)
      setSelectedId(-1)
      setShowModal(false)
    }
  }

  const fillWidth = createMemo(() =>
    (((selectedCircle()?.r ?? minRadius) - minRadius) / (maxRadius - minRadius)) * sliderWidth,
  )

  return (
    <view
      style={{ width: '100%', height: '100vh', minHeight: '400px', backgroundColor: '#f0f0f0', position: 'relative' }}
      bindtap={onCanvasTap}
      bindmouseup={handleSliderEnd}
    >
      <Show when={circles().length === 0}>
        <text
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            color: '#bbb',
            fontSize: '14px',
            textAlign: 'center',
          }}
        >
          Tap to draw circles
        </text>
      </Show>

      {/* Circles — catchtap stops propagation to the canvas natively */}
      <For each={circles()}>
        {circle => (
          <view
            style={{
              position: 'absolute',
              left: `${circle.x - circle.r}px`,
              top: `${circle.y - circle.r}px`,
              width: `${circle.r * 2}px`,
              height: `${circle.r * 2}px`,
              borderRadius: `${circle.r}px`,
              backgroundColor: circle.id === selectedId() ? '#0077ff' : '#fff',
              borderWidth: circle.id === selectedId() ? '3px' : '1px',
              borderColor: circle.id === selectedId() ? '#0055cc' : '#333',
            }}
            catchtap={() => handleCircleTap(circle.id)}
          />
        )}
      </For>

      <view style={{ position: 'absolute', top: '10px', left: '0px', right: '0px', display: 'flex', flexDirection: 'row', gap: '8px', justifyContent: 'center' }}>
        <view
          style={{ padding: '6px 16px', backgroundColor: historyIndex() > 0 ? '#0077ff' : '#ccc', borderRadius: '6px' }}
          catchtap={undo}
        >
          <text style={{ color: '#fff', fontSize: '14px' }}>Undo</text>
        </view>
        <view
          style={{ padding: '6px 16px', backgroundColor: historyIndex() < history().length - 1 ? '#0077ff' : '#ccc', borderRadius: '6px' }}
          catchtap={redo}
        >
          <text style={{ color: '#fff', fontSize: '14px' }}>Redo</text>
        </view>
      </view>

      <Show when={circles().length > 0 && !showModal()}>
        <text
          style={{ position: 'absolute', bottom: '20px', left: '0px', right: '0px', textAlign: 'center', color: '#666', fontSize: '12px' }}
        >
          Double-tap a circle to adjust radius
        </text>
      </Show>

      <Show when={showModal()}>
        <view
          style={{
            position: 'absolute',
            top: '0px',
            left: '0px',
            right: '0px',
            bottom: '0px',
            backgroundColor: 'rgba(0,0,0,0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: '100',
          }}
          catchtap={closeModal}
        >
          {/* Modal Content — catchtap keeps taps inside from reaching the overlay */}
          <view
            style={{ backgroundColor: '#fff', borderRadius: '12px', padding: '24px 32px', alignItems: 'center', minWidth: '280px' }}
            catchtap={() => {}}
          >
            <text style={{ fontSize: '18px', fontWeight: 'bold', color: '#333', marginBottom: '16px' }}>
              Adjust Radius
            </text>

            <text style={{ fontSize: '24px', fontWeight: 'bold', color: '#0077ff', marginBottom: '20px' }}>
              {Math.round(selectedCircle()?.r ?? 0)}
              px
            </text>

            <view
              style={{ width: `${sliderWidth}px`, padding: '10px 0px', position: 'relative' }}
              consume-slide-event={[[-180, 180]]}
              catchtouchstart={e => handleSliderStart(getTouchX(e))}
              catchtouchmove={e => handleSliderMove(getTouchX(e))}
              catchtouchend={handleSliderEnd}
              catchtouchcancel={handleSliderEnd}
              catchmousedown={e => handleSliderStart(getMouseX(e))}
              catchmousemove={e => handleSliderMove(getMouseX(e))}
              catchmouseup={handleSliderEnd}
            >
              <view
                id="radius-slider-track"
                style={{ width: `${sliderWidth}px`, height: '6px', backgroundColor: '#e0e0e0', borderRadius: '3px', position: 'relative' }}
                bindlayoutchange={onSliderLayout}
              >
                <view
                  style={{ position: 'absolute', left: '0px', top: '0px', height: '6px', width: `${fillWidth()}px`, backgroundColor: '#0077ff', borderRadius: '3px' }}
                />
                <view
                  style={{
                    position: 'absolute',
                    top: '-7px',
                    left: `${fillWidth() - 10}px`,
                    width: '20px',
                    height: '20px',
                    backgroundColor: '#0077ff',
                    borderRadius: '10px',
                    borderWidth: '2px',
                    borderColor: '#fff',
                    boxShadow: '0 2px 4px rgba(0,0,0,0.2)',
                  }}
                />
              </view>
            </view>

            <view style={{ width: `${sliderWidth}px`, display: 'flex', flexDirection: 'row', justifyContent: 'space-between', marginTop: '8px' }}>
              <text style={{ fontSize: '12px', color: '#999' }}>
                {minRadius}
                px
              </text>
              <text style={{ fontSize: '12px', color: '#999' }}>
                {maxRadius}
                px
              </text>
            </view>

            <view
              style={{ marginTop: '24px', padding: '10px 32px', backgroundColor: '#0077ff', borderRadius: '6px' }}
              bindtap={closeModal}
            >
              <text style={{ color: '#fff', fontSize: '16px', fontWeight: 'bold' }}>Done</text>
            </view>
          </view>
        </view>
      </Show>
    </view>
  )
}

render(() => <App />)
