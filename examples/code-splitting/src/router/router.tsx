import { createMemoryHistory, createRouter } from '@tanstack/solid-router'
import { createSignal } from 'solid-js'
import { routeTree } from './routeTree.gen'

// Lynx has no History API; a memory history is the supported setup.
const history = createMemoryHistory({ initialEntries: ['/'] })

/**
 * The route table is generated from `src/router/routes` by
 * `@tanstack/router-plugin` — the same file-based setup as
 * `examples/hackernews`, so a route is a file and its `component` option is
 * where the lazy import goes. Only the Generator half of the plugin is used;
 * the CodeSplitter half rewrites route files into re-export shims.
 */
export const router = createRouter({
  routeTree,
  history,
  // Lynx's `document` is a shadowed undefined (BG Function params), which the
  // router reads as "server environment" and diverts to the SSR path.
  isServer: false,
  // Also keeps router-core from reading the bare `window?.origin` on the main
  // thread, where the runtime has no `window`.
  origin: 'http://localhost',
  // The default search codec builds a `URLSearchParams`, which Lynx does not
  // have. This demo has no search params, so an empty codec is enough.
  parseSearch: () => ({}),
  stringifySearch: () => '',
  // Router-core's scroll restoration calls the bare `scrollTo`; Lynx has no
  // DOM viewport, scrolling belongs to a `scroll-view` (see polyfills.ts).
  scrollRestoration: false,
})

// Typed `useParams()` inside route files.
declare module '@tanstack/solid-router' {
  interface Register {
    router: typeof router
  }
}

// ---------------------------------------------------------------------------
// Imperative bridge: `bindtap` handlers live in modules that cannot call
// `useRouter()` (and would otherwise thread it through props), so they import
// these instead.
// ---------------------------------------------------------------------------

const [path, setPath] = createSignal('/')

history.subscribe(() => {
  const loc = history.location
  setPath(loc.pathname + loc.search + loc.hash)
})

export function currentPath() {
  return path()
}

export function push(to: string) {
  void router.navigate({ to })
}

export function back() {
  router.history.back()
}
