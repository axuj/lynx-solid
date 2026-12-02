import { For, Show } from 'solid-js'
import { back, push } from '../../router/router'
import { fetchItem } from '../api'
import { Comment } from '../components/Comment'
import { Spinner } from '../components/Spinner'
import { useHnQuery } from '../query'
import { isAbsoluteUrl, toHost } from '../utils'

interface ItemPageProps {
  itemId: number
}

/**
 * Reached through `lazyRouteComponent` — this module (and `Comment`) lives in
 * its own bundle, so the feed never pays for the thread view.
 */
export function ItemPage(props: ItemPageProps) {
  const { data: item, isLoading, isError } = useHnQuery(
    () => `item#${props.itemId}`,
    key => fetchItem(Number(key.split('#')[1])),
  )

  const itemUrl = () => toHost(item()?.url ?? '')

  return (
    <scroll-view class="page" scroll-y>
      <text class="back" bindtap={back}>‹ Back</text>

      <Show when={isLoading()}>
        <Spinner label="loading thread…" />
      </Show>

      <Show when={!isLoading() && isError()}>
        <view class="notice">
          <text class="notice__title">Could not load this thread.</text>
        </view>
      </Show>

      <Show when={item()}>
        <view class="item">
          <text class="item__title">{item()?.title}</text>

          <Show when={isAbsoluteUrl(item()?.url ?? '')}>
            <text class="item__host">{itemUrl()}</text>
          </Show>

          <view class="item__meta">
            <text class="item__meta-text">
              {item()?.points}
              {' points | by '}
            </text>
            <text class="item__link" bindtap={() => push(`/user/${item()?.user}`)}>
              {item()?.user}
            </text>
            <text class="item__meta-text">{item()?.time_ago}</text>
          </view>
        </view>

        <view class="comments">
          <text class="comments__title">
            {item()?.comments?.length
              ? `${item()?.comments?.length} comments`
              : 'No comments yet'}
          </text>
          <For each={item()?.comments ?? []}>
            {comment => <Comment comment={comment} depth={0} />}
          </For>
        </view>
      </Show>
    </scroll-view>
  )
}
