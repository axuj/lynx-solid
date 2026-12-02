import { useParams } from '@tanstack/solid-router'
import { ItemPage } from './ItemPage'

/**
 * Route-level entry for the thread page. Living in its own module keeps
 * `ItemPage` + `Comment` in the lazy bundle: the dynamic import below names
 * this file, and whatever only it imports travels with it.
 */
export default function ItemRoute() {
  const params = useParams({ from: '/item/$id' })
  return <ItemPage itemId={Number(params().id)} />
}
