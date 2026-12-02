import type { FeedItem } from '../api'
import { createMemo, Show } from 'solid-js'
import { push } from '../../router/router'
import { isAbsoluteUrl, toHost } from '../utils'

interface NewsItemProps {
  item: FeedItem
}

/** One feed row. The title opens the thread, the author opens the profile. */
export function NewsItem(props: NewsItemProps) {
  const itemUrl = createMemo(() => toHost(props.item.url))

  return (
    <view class="news">
      <view class="news__score">
        <text class="news__score-label">{props.item.points}</text>
      </view>

      <view class="news__body">
        <text class="news__title" bindtap={() => push(`/item/${props.item.id}`)}>
          {props.item.title}
        </text>

        <Show when={isAbsoluteUrl(props.item.url)}>
          <text class="news__host">
            {itemUrl()}
          </text>
        </Show>

        <view class="news__meta">
          <Show when={props.item.type !== 'job'}>
            <text class="news__meta-text">by </text>
            <text class="news__link" bindtap={() => push(`/user/${props.item.user}`)}>
              {props.item.user}
            </text>
          </Show>
          <text class="news__meta-text">{props.item.time_ago}</text>
          <Show when={props.item.type !== 'job'}>
            <text class="news__meta-text">|</text>
            <text class="news__link" bindtap={() => push(`/item/${props.item.id}`)}>
              {props.item.comments_count}
              {' comments'}
            </text>
          </Show>
        </view>
      </view>
    </view>
  )
}
