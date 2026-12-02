import { Show } from 'solid-js'
import { back } from '../../router/router'
import { fetchUser } from '../api'
import { Spinner } from '../components/Spinner'
import { useHnQuery } from '../query'
import { stripHtml } from '../utils'

interface UserPageProps {
  userId: string
}

/** Reached through `lazyRouteComponent`; profiles are a separate bundle too. */
export function UserPage(props: UserPageProps) {
  const { data: user, isLoading, isError } = useHnQuery(
    () => `user#${props.userId}`,
    key => fetchUser(key.split('#')[1]),
  )

  return (
    <scroll-view class="page" scroll-y>
      <text class="back" bindtap={back}>‹ Back</text>

      <Show when={isLoading()}>
        <Spinner label="loading profile…" />
      </Show>

      <Show when={!isLoading() && isError()}>
        <view class="notice">
          <text class="notice__title">User not found.</text>
        </view>
      </Show>

      <Show when={user()}>
        <view class="profile">
          <text class="profile__id">
            User:
            {' '}
            {user()?.id}
          </text>

          <view class="profile__row">
            <text class="profile__label">Created:</text>
            <text class="profile__value">{user()?.created}</text>
          </view>
          <view class="profile__row">
            <text class="profile__label">Karma:</text>
            <text class="profile__value">{user()?.karma}</text>
          </view>

          <Show when={user()?.about}>
            <view class="profile__about">
              <text class="profile__about-text">{stripHtml(user()?.about ?? '')}</text>
            </view>
          </Show>
        </view>
      </Show>
    </scroll-view>
  )
}
