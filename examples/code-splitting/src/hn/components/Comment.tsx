import type { CommentData } from '../api'
import { createSignal, For, Show } from 'solid-js'
import { push } from '../../router/router'
import { pluralize, stripHtml } from '../utils'

interface CommentProps {
  comment: CommentData
  depth?: number
}

/** Threaded comment; each level indents and can collapse its subtree. */
export function Comment(props: CommentProps) {
  const [open, setOpen] = createSignal(true)

  return (
    <Show when={props.comment && props.comment.user}>
      <view class="comment" style={{ paddingLeft: `${(props.depth ?? 0) * 24}px` }}>
        <view class="comment__head">
          <text class="comment__user" bindtap={() => push(`/user/${props.comment.user}`)}>
            {props.comment.user}
          </text>
          <text class="comment__time">{props.comment.time_ago}</text>
        </view>

        <text class="comment__body">{stripHtml(props.comment.content)}</text>

        <Show when={props.comment.comments && props.comment.comments.length}>
          <view
            class={open() ? 'comment__toggle' : 'comment__toggle comment__toggle--closed'}
            bindtap={() => setOpen(prev => !prev)}
          >
            <text class="comment__toggle-label">
              {open()
                ? '[-]'
                : `[+] ${pluralize(props.comment.comments.length, 'reply', 'replies')}`}
            </text>
          </view>
        </Show>

        <Show when={open() && props.comment.comments && props.comment.comments.length}>
          <For each={props.comment.comments}>
            {child => <Comment comment={child} depth={(props.depth ?? 0) + 1} />}
          </For>
        </Show>
      </view>
    </Show>
  )
}
