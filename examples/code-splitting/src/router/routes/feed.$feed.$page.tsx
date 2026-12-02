import { createFileRoute } from '@tanstack/solid-router'
import { FeedPage } from '../../hn/pages/FeedPage'

/**
 * The feed lives in the entry bundle: it is the first screen.
 * `/feed/$feed/$page` is where the pager and the tabs both land.
 */
export const Route = createFileRoute('/feed/$feed/$page')({
  component: FeedRoute,
})

function FeedRoute() {
  const params = Route.useParams()
  return <FeedPage feed={params().feed} page={Number(params().page)} />
}
