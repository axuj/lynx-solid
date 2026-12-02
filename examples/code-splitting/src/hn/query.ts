import { createEffect, createSignal } from 'solid-js'

/**
 * Three-state async helper, ported from examples/hackernews
 * (`composables/use-hn-query.ts`). Solid 2's async memo only has
 * pending/resolved, but these pages need "cold start" vs "refetch with data on
 * screen" to pick between a spinner and the previous list.
 *
 * A module cache with a timestamp lets route changes reuse a feed page that was
 * fetched seconds ago, and dedupes parallel requests for the same key.
 */
const STALE_MS = 5 * 60 * 1000

const cache = new Map<string, { value: unknown, at: number }>()
const inFlight = new Map<string, Promise<unknown>>()

export interface HnQueryState<T> {
  data: () => T | undefined
  isLoading: () => boolean
  isFetching: () => boolean
  isError: () => boolean
}

export function useHnQuery<T>(
  key: () => string,
  fetcher: (key: string) => Promise<T>,
): HnQueryState<T> {
  const [data, setData] = createSignal<T | undefined>(undefined)
  const [fetching, setFetching] = createSignal(false)
  const [error, setError] = createSignal<unknown>(null)

  createEffect(
    () => key(),
    (k) => {
      const cached = cache.get(k)
      if (cached && Date.now() - cached.at < STALE_MS) {
        setData(() => cached.value as T) // as: module cache erases T to unknown
        setError(null)
        setFetching(false)
        return
      }

      setFetching(true)
      let active = true
      fetchOrCache(k, fetcher)
        .then((v) => {
          if (!active)
            return
          setData(() => v)
          setError(null)
        })
        .catch((e) => {
          if (!active)
            return
          // Keep whatever data we had; remember the error.
          setError(e)
        })
        .finally(() => {
          if (active)
            setFetching(false)
        })
      return () => {
        active = false
      }
    },
  )

  return {
    data,
    isLoading: () => fetching() && data() === undefined,
    isFetching: fetching,
    isError: () => error() !== null && data() === undefined,
  }
}

async function fetchOrCache<T>(key: string, fetcher: (key: string) => Promise<T>): Promise<T> {
  const pending = inFlight.get(key)
  if (pending)
    return pending as Promise<T>
  const p = fetcher(key)
    .then((v) => {
      cache.set(key, { value: v, at: Date.now() })
      return v
    })
    .finally(() => {
      inFlight.delete(key)
    })
  inFlight.set(key, p)
  return p
}
