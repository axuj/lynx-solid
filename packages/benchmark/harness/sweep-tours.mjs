/**
 * One scripted interaction per example entry, replayed by the device sweep
 * with `--tour`.
 *
 * Coordinates are fractions of the screen (1080x2160 on the BKL-AL20 they were
 * discovered on). A tap changes the frame because the control is under the
 * point; a scroll changes it because the content moves. A step passes on a
 * frame diff plus the absence of new JS errors; no copy is asserted.
 *
 * Entries not listed here have no scripted interaction:
 *   - 7guis/cells.lynx.bundle: cell editing goes through the IME and leaves no assertable frame change
 *   - main-thread-draggable/main-thread-draggable.lynx.bundle: drag gesture found no handle to assert on
 *   - mini-pure/mini.lynx.bundle: renders no content on this device (already flagged by the sweep)
 *   - raw-lynx/raw.lynx.bundle: static raw-PAPI demo, nothing to tap
 *
 * To re-discover after a layout change: open the entry, tap candidate points
 * until the frame changes, and replace the step. Step types: `tap` [x, y],
 * `swipe` [x1, y1, x2, y2] + `ms`, `text` (types into the focused field).
 *
 * Steps use screen coordinates. DevTool refs work on simple pages (counter,
 * temperature, `Create 1,000 rows`) once `enable_dom_tree` is on and the page
 * is reopened. List rows report
 * boxes that do not match the screen — tapping a story's row returns
 * "covered: … hit node X, expected Y" on every attempt, because the hit test
 * lands on a sibling. Simple pages and list pages would need two step types to
 * stay reliable, so every entry uses the frame.
 */

export const TOURS = {
  '7guis/circle-drawer.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.28,
      ],
    },
  ],
  '7guis/counter.lynx.bundle': [
    {
      name: 'count',
      tap: [
        0.37,
        0.141,
      ],
    },
  ],
  '7guis/crud.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.28,
      ],
    },
  ],
  '7guis/flight-booker.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.28,
      ],
    },
  ],
  '7guis/temperature-converter.lynx.bundle': [
    {
      name: 'focus fahrenheit',
      tap: [
        0.19,
        0.157,
      ],
    },
    {
      name: 'type 100',
      text: '100',
    },
  ],
  '7guis/timer.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.28,
      ],
    },
  ],
  'bench-table-react/main.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.28,
      ],
    },
  ],
  'bench-table/main.lynx.bundle': [
    {
      name: 'create rows',
      tap: [
        0.15,
        0.149,
      ],
      waitMs: 3500,
    },
  ],
  'code-splitting/code-splitting.lynx.bundle': [
    {
      name: 'scroll to panel',
      swipe: [
        0.5,
        0.787,
        0.5,
        0.278,
      ],
      ms: 400,
    },
    {
      name: 'load LazyPanel',
      tap: [
        0.352,
        0.637,
      ],
    },
  ],
  'code-splitting/router.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.28,
      ],
    },
  ],
  'counter/counter.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.28,
      ],
    },
  ],
  'device-lab/selftest.lynx.bundle': [
    {
      name: 'tap TAP ME',
      tap: [
        0.25,
        0.21,
      ],
      waitMs: 1200,
    },
  ],
  'elk/elk.lynx.bundle': [
    {
      name: 'open sign in',
      tap: [
        0.83,
        0.141,
      ],
      waitMs: 1200,
    },
  ],
  'hackernews/hackernews.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.44,
      ],
    },
  ],
  'motion/basic.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.28,
      ],
    },
  ],
  'motion/gesture.lynx.bundle': [
    {
      name: 'scroll',
      swipe: [
        0.5,
        0.72,
        0.5,
        0.38,
      ],
      ms: 350,
    },
  ],
  'motion/motion-value.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.28,
      ],
    },
  ],
  'motion/spring.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.28,
      ],
    },
  ],
  'networking/networking.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.28,
      ],
    },
  ],
  'scrolling/ListBasic.lynx.bundle': [
    {
      name: 'scroll',
      swipe: [
        0.5,
        0.72,
        0.5,
        0.38,
      ],
      ms: 350,
    },
  ],
  'scrolling/ListFilter.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.25,
        0.28,
      ],
    },
  ],
  'scrolling/ListInfinite.lynx.bundle': [
    {
      name: 'scroll',
      swipe: [
        0.5,
        0.72,
        0.5,
        0.38,
      ],
      ms: 350,
    },
  ],
  'scrolling/ListPrepend.lynx.bundle': [
    {
      name: 'scroll',
      swipe: [
        0.5,
        0.72,
        0.5,
        0.38,
      ],
      ms: 350,
    },
  ],
  'scrolling/ListRemove.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.25,
        0.36,
      ],
    },
  ],
  'scrolling/ListReorder.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.28,
      ],
    },
  ],
  'scrolling/ListWaterfall.lynx.bundle': [
    {
      name: 'scroll',
      swipe: [
        0.5,
        0.72,
        0.5,
        0.38,
      ],
      ms: 350,
    },
  ],
  'scrolling/ScrollViewBasic.lynx.bundle': [
    {
      name: 'scroll',
      swipe: [
        0.5,
        0.72,
        0.5,
        0.38,
      ],
      ms: 350,
    },
  ],
  'style-demo/style.lynx.bundle': [
    {
      name: 'scroll',
      swipe: [
        0.5,
        0.72,
        0.5,
        0.38,
      ],
      ms: 350,
    },
  ],
  'tailwind/tailwind.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.36,
      ],
    },
  ],
  'todomvc-async/todomvc-async.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.36,
      ],
    },
  ],
  'todomvc/todomvc.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.36,
      ],
    },
  ],
  'touch-fx/main.lynx.bundle': [
    {
      name: 'tap',
      tap: [
        0.5,
        0.28,
      ],
    },
  ],
}
