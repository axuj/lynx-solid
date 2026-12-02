import { createFileRoute, redirect } from '@tanstack/solid-router'

// `/` is just the default feed; the list route is the one that actually
// renders, so the demo has a single entry for "first screen".
export const Route = createFileRoute('/')({
  beforeLoad: () => {
    throw redirect({
      to: '/feed/$feed/$page',
      params: { feed: 'news', page: '1' },
      replace: true,
    })
  },
})
