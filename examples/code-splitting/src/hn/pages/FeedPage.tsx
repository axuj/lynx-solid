import type { FeedItem } from '../api'
import { For, Show } from 'solid-js'
import { push } from '../../router/router'
import { fetchFeed, validFeeds } from '../api'
import { NewsItem } from '../components/NewsItem'
import { Spinner } from '../components/Spinner'
import { useHnQuery } from '../query'

interface FeedPageProps {
  feed: string
  page: number
}

function fetchFeedPage(key: string): Promise<FeedItem[]> {
  const [feed, page] = key.split('#')
  return fetchFeed(feed, Number.parseInt(page, 10))
}

/** A real feed page: paginated list from the HackerWeb JSON API. */
export function FeedPage(props: FeedPageProps) {
  const { data: items, isLoading, isFetching, isError } = useHnQuery(
    () => `${props.feed}#${props.page}`,
    fetchFeedPage,
  )

  const maxPage = () => validFeeds[props.feed]?.pages ?? 1
  const hasPrev = () => props.page > 1
  const hasNext = () => props.page < maxPage()

  return (
    <view class="feed">
      <view class="pager">
        <text
          class={hasPrev() ? 'pager__link' : 'pager__link pager__link--off'}
          bindtap={() => hasPrev() && push(`/feed/${props.feed}/${props.page - 1}`)}
        >
          ‹ prev
        </text>
        <text class="pager__current">
          {props.page}
          {' / '}
          {maxPage()}
        </text>
        <text
          class={hasNext() ? 'pager__link' : 'pager__link pager__link--off'}
          bindtap={() => hasNext() && push(`/feed/${props.feed}/${props.page + 1}`)}
        >
          more ›
        </text>
        <Show when={isFetching() && items() !== undefined}>
          <text class="pager__refetch">refreshing…</text>
        </Show>
      </view>

      <Show when={isLoading()}>
        <Spinner label={`loading ${props.feed}…`} />
      </Show>

      <Show when={!isLoading() && isError()}>
        <view class="notice">
          <text class="notice__title">Could not load the feed.</text>
          <text class="notice__hint">Check the network, then tap a tab again.</text>
        </view>
      </Show>

      <scroll-view class="feed__list" scroll-orientation="vertical">
        <For each={items() ?? []}>
          {item => <NewsItem item={item} />}
        </For>
      </scroll-view>
    </view>
  )
}
