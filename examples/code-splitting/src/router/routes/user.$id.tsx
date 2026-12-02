import { createFileRoute, lazyRouteComponent } from '@tanstack/solid-router'
import { Spinner } from '../../hn/components/Spinner'

/** Same shape as the item route, a second lazy bundle for the profile page. */
export const Route = createFileRoute('/user/$id')({
  component: lazyRouteComponent(() => import('../../hn/pages/user-route')),
  pendingComponent: () => <Spinner label="loading profile bundle…" />,
})
