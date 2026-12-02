import { createRootRoute, Outlet } from '@tanstack/solid-router'
import { For } from 'solid-js'
import { validFeeds } from '../../hn/api'
import { currentPath, push } from '../router'

const feedKeys = Object.keys(validFeeds)

function Shell() {
  const activeFeed = () => {
    const path = currentPath()
    return feedKeys.find(key => path.startsWith(`/feed/${key}/`))
  }

  return (
    <view class="app">
      <view class="header">
        <view class="header__logo" bindtap={() => push('/')}>
          <text class="header__logo-label">Y</text>
        </view>
        <scroll-view class="header__tabs" scroll-x scroll-orientation="horizontal">
          <view class="header__tabs-row">
            <For each={feedKeys}>
              {key => (
                <text
                  class={activeFeed() === key ? 'header__tab header__tab--active' : 'header__tab'}
                  bindtap={() => push(`/feed/${key}/1`)}
                >
                  {validFeeds[key].title}
                </text>
              )}
            </For>
          </view>
        </scroll-view>
      </view>
      <view class="body">
        <Outlet />
      </view>
    </view>
  )
}

export const Route = createRootRoute({ component: Shell })
