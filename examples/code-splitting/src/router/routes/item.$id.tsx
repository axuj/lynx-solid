import { createFileRoute, lazyRouteComponent } from '@tanstack/solid-router'
import { Spinner } from '../../hn/components/Spinner'

/**
 * Split by route. `lazyRouteComponent` is Solid's `lazy()` plus an export-name
 * option and a deduped `preload`, so the dynamic import specifier below is the
 * whole build contract: `hn/pages/item-route` and everything only it uses —
 * the page, the comment tree, their CSS — become one `.lynx.bundle`, fetched
 * the first time this route is entered.
 *
 * The router awaits that `preload()` before rendering the match, so the
 * component never needs a `<Loading>` boundary of its own; `pendingComponent`
 * is the router's slot for the wait.
 */
export const Route = createFileRoute('/item/$id')({
  component: lazyRouteComponent(() => import('../../hn/pages/item-route')),
  pendingComponent: () => <Spinner label="loading thread bundle…" />,
})
