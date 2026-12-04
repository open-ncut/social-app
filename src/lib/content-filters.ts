import {type ContentFilterPref} from '#/state/queries/content-filters'
import {app} from '#/lexicons'
import * as bsky from '#/types/bsky'

export const SYNCED_LABEL = 'synced'

export function hasSyncedLabel(post: app.bsky.feed.defs.PostView): boolean {
  return Boolean(post.labels?.some(label => label.val === SYNCED_LABEL))
}

export function shouldHideSyncedPost(
  post: app.bsky.feed.defs.PostView,
  pref: ContentFilterPref | undefined,
): boolean {
  if (!pref?.hideUnfollowedSynced) {
    return false
  }
  if (!hasSyncedLabel(post)) {
    return false
  }
  return !post.author.viewer?.following
}

export function isRepostedByFollowedUser(
  feedItem: app.bsky.feed.defs.FeedViewPost,
): boolean {
  return (
    bsky.isType(app.bsky.feed.defs.reasonRepost, feedItem.reason) &&
    Boolean(feedItem.reason.by.viewer?.following)
  )
}

export function shouldHideFeedItem(
  item: app.bsky.feed.defs.FeedViewPost,
  pref: ContentFilterPref | undefined,
): boolean {
  if (isRepostedByFollowedUser(item)) {
    return false
  }
  return shouldHideSyncedPost(item.post, pref)
}
