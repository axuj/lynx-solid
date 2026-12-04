import { lazy, Loading } from 'solid-js'

const LazyChild = lazy(() => import('./LazyChild.jsx'))

export function LazyDep() {
  return (
    <Loading fallback={<text>loading dependency</text>}>
      <LazyChild />
    </Loading>
  )
}
