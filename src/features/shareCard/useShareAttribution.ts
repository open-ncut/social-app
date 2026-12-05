import {useEffect, useRef} from 'react'

import {trackPostView, trackScan} from '#/lib/api/share-card'
import {OPEN_CAMPUS_SERVICE} from '#/lib/constants'
import {
  setShareCardId,
  shouldTrackPostView,
  shouldTrackShareScan,
} from './attribution'
import {isValidShareCardId} from './attribution-utils'

/**
 * Best-effort attribution for a public post thread.
 *
 * Storing the card ID must survive until signup, while scans and views are
 * deduped per UTC day on the client and again by the server. Tracking never
 * blocks rendering and failures are swallowed by the API layer.
 */
export function useShareAttribution({
  postUri,
  share,
}: {
  postUri: string
  share?: string
}) {
  const runKey = `${postUri}\n${share ?? ''}`
  const lastRunRef = useRef<string | null>(null)

  useEffect(() => {
    if (lastRunRef.current === runKey) return
    lastRunRef.current = runKey

    const cardId = share && isValidShareCardId(share) ? share : undefined
    if (cardId) {
      setShareCardId(cardId)
      if (shouldTrackShareScan(cardId)) {
        void trackScan(OPEN_CAMPUS_SERVICE, cardId)
      }
    }

    if (shouldTrackPostView(postUri)) {
      void trackPostView(OPEN_CAMPUS_SERVICE, postUri)
    }
  }, [postUri, share, runKey])
}
