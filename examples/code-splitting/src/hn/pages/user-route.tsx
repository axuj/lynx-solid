import { useParams } from '@tanstack/solid-router'
import { UserPage } from './UserPage'

/** Route-level entry for the profile page; same lazy bundle as `UserPage`. */
export default function UserRoute() {
  const params = useParams({ from: '/user/$id' })
  return <UserPage userId={params().id} />
}
