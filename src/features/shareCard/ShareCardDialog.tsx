import {useEffect, useRef, useState} from 'react'
import {useWindowDimensions, View} from 'react-native'
import {type ViewShotRef} from 'react-native-view-shot'
import {setStringAsync} from 'expo-clipboard'
import {Image} from 'expo-image'
import * as Sharing from 'expo-sharing'
import {useLingui} from '@lingui/react/macro'

import {
  createShareCard,
  type CreateShareCardResponse,
} from '#/lib/api/share-card'
import {OPEN_CAMPUS_SERVICE} from '#/lib/constants'
import {Asset, requestPermissionsAsync} from '#/lib/media/media-library'
import {toShareUrl} from '#/lib/strings/url-helpers'
import {logger} from '#/logger'
import {useRequireAuth, useSession} from '#/state/session'
import {atoms as a, useTheme} from '#/alf'
import {Button, ButtonIcon, ButtonText} from '#/components/Button'
import * as Dialog from '#/components/Dialog'
import {type DialogControlProps} from '#/components/Dialog'
import {ArrowShareRight_Stroke2_Corner2_Rounded as ShareIcon} from '#/components/icons/ArrowShareRight'
import {ChainLink_Stroke2_Corner0_Rounded as ChainLinkIcon} from '#/components/icons/ChainLink'
import {Download_Stroke2_Corner0_Rounded as DownloadIcon} from '#/components/icons/Download'
import {FloppyDisk_Stroke2_Corner0_Rounded as SaveIcon} from '#/components/icons/FloppyDisk'
import {Loader} from '#/components/Loader'
import * as Toast from '#/components/Toast'
import {Text} from '#/components/Typography'
import {IS_WEB} from '#/env'
import {type app} from '#/lexicons'
import {getPostMediaUrls, getPostRkey, SHARE_CARD_WIDTH} from './helpers'
import {ShareCard} from './ShareCard'

export function ShareCardDialog({
  control,
  post,
}: {
  control: DialogControlProps
  post: app.bsky.feed.defs.PostView
}) {
  const imageUrls = getPostMediaUrls(post)
  const [openRequestId, setOpenRequestId] = useState(0)

  return (
    <Dialog.Outer
      control={control}
      nativeOptions={{preventExpansion: true}}
      testID="shareCardDialog"
      onOpen={() => {
        setOpenRequestId(id => id + 1)
        if (imageUrls.length > 0) {
          void Image.prefetch(imageUrls)
        }
      }}>
      <ShareCardDialogInner
        control={control}
        post={post}
        openRequestId={openRequestId}
      />
    </Dialog.Outer>
  )
}

function ShareCardDialogInner({
  control,
  post,
  openRequestId,
}: {
  control: DialogControlProps
  post: app.bsky.feed.defs.PostView
  openRequestId: number
}) {
  const {t: l} = useLingui()
  const t = useTheme()
  const {currentAccount} = useSession()
  const requireAuth = useRequireAuth()
  const {availableWidth} = Dialog.useDialogContext()
  const {width: windowWidth} = useWindowDimensions()

  const previewRef = useRef<ViewShotRef>(null)
  const [cardHeight, setCardHeight] = useState(0)
  const [mediaReady, setMediaReady] = useState(false)
  const [busy, setBusy] = useState<'save' | 'share' | 'copy' | null>(null)
  const [card, setCard] = useState<CreateShareCardResponse | null>(null)
  const [cardLoading, setCardLoading] = useState(false)
  const [cardError, setCardError] = useState<Error | null>(null)
  const [needsAuth, setNeedsAuth] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)

  const serviceUrl = currentAccount?.service || OPEN_CAMPUS_SERVICE
  const accessJwt = currentAccount?.accessJwt
  const sessionRef = useRef({serviceUrl, accessJwt, postUri: post.uri})
  sessionRef.current = {serviceUrl, accessJwt, postUri: post.uri}

  useEffect(() => {
    if (openRequestId === 0) return
    const request = sessionRef.current
    let cancelled = false
    setCard(null)
    setCardError(null)
    setNeedsAuth(false)

    if (!request.accessJwt) {
      setCardLoading(false)
      setNeedsAuth(true)
      return
    }

    setCardLoading(true)
    void createShareCard(
      request.serviceUrl,
      request.accessJwt,
      request.postUri,
    ).then(
      result => {
        if (cancelled) return
        setCard(result)
        setCardLoading(false)
      },
      err => {
        if (cancelled) return
        setCardError(
          err instanceof Error ? err : new Error('Failed to create share card'),
        )
        setCardLoading(false)
      },
    )

    return () => {
      cancelled = true
    }
  }, [openRequestId, retryNonce])

  const shareUrl = card ? toShareUrl(card.sharePath) : ''
  const filename = `open-campus-${
    card?.cardId || getPostRkey(post) || 'post'
  }.png`

  const available =
    availableWidth && availableWidth > 0
      ? availableWidth
      : Math.min(windowWidth, 600)
  const scale = Math.min(1, Math.max(1, available) / SHARE_CARD_WIDTH)
  const previewWidth = SHARE_CARD_WIDTH * scale
  const previewHeight = cardHeight * scale

  const captureCard = async () => {
    /*
     * The web capturer is html2canvas. It draws text twice when the captured
     * element lives under a scaled ancestor, which is how the preview is
     * shrunk. The caller removes that scale while `busy` is `save`, so give
     * React and the browser a paint before capturing the unscaled card.
     */
    if (IS_WEB) await waitForPaint()
    const uri = await previewRef.current?.capture?.()
    if (!uri) throw new Error('Share card capture returned no data')
    return uri
  }

  /**
   * Web capture goes through html2canvas, which can fail on cross-origin
   * images or unsupported SVG paint. Copying the real card link keeps the
   * action useful instead of leaving the user with an error and no result.
   */
  const copyLinkAsFallback = async () => {
    if (!shareUrl) {
      Toast.show(l`图片导出失败，请重试`, {type: 'error'})
      return
    }
    try {
      await setStringAsync(shareUrl)
      Toast.show(l`图片导出失败，已复制帖子链接`, {type: 'warning'})
    } catch (err) {
      logger.error('ShareCardDialog: fallback copy failed', {safeMessage: err})
      Toast.show(l`图片导出失败，请重试`, {type: 'error'})
    }
  }

  const onCopyLink = async () => {
    if (!shareUrl || busy) return
    setBusy('copy')
    try {
      await setStringAsync(shareUrl)
      Toast.show(l`链接已复制`, {type: 'success'})
    } catch (err) {
      logger.error('ShareCardDialog: copy failed', {safeMessage: err})
      Toast.show(l`复制失败，请重试`, {type: 'error'})
    } finally {
      setBusy(null)
    }
  }

  const onSave = async () => {
    if (!card || !mediaReady || cardHeight <= 0 || busy) return
    setBusy('save')
    try {
      const uri = await captureCard()
      if (IS_WEB) {
        downloadDataUri(uri, filename)
        Toast.show(l`图片已下载`, {type: 'success'})
      } else {
        // Write-only permission - saving the image does not require read access.
        const permission = await requestPermissionsAsync(true)
        if (!permission.granted) {
          Toast.show(l`需要相册权限才能保存图片`, {type: 'error'})
          return
        }
        await Asset.create(uri.startsWith('file://') ? uri : `file://${uri}`)
        Toast.show(l`已保存到相册`, {type: 'success'})
      }
    } catch (err) {
      logger.error('ShareCardDialog: save failed', {safeMessage: err})
      if (IS_WEB) {
        await copyLinkAsFallback()
      } else {
        Toast.show(l`保存失败，请重试`, {type: 'error'})
      }
    } finally {
      setBusy(null)
    }
  }

  const onShare = async () => {
    if (!card || !mediaReady || cardHeight <= 0 || busy) return
    setBusy('share')
    try {
      const isAvailable = await Sharing.isAvailableAsync()
      if (!isAvailable) {
        Toast.show(l`当前设备不支持系统分享`, {type: 'error'})
        return
      }
      const uri = await captureCard()
      // expo-sharing expects a file URI. Capture returns a bare path on native.
      const shareUri = uri.startsWith('file://') ? uri : `file://${uri}`
      control.close(() => {
        void Sharing.shareAsync(shareUri, {
          mimeType: 'image/png',
          UTI: 'image/png',
        }).catch(err => {
          logger.error('ShareCardDialog: share failed', {safeMessage: err})
          Toast.show(l`分享失败，请重试`, {type: 'error'})
        })
      })
    } catch (err) {
      logger.error('ShareCardDialog: share failed', {safeMessage: err})
      Toast.show(l`生成图片失败，请重试`, {type: 'error'})
    } finally {
      setBusy(null)
    }
  }

  const onLogin = () => {
    control.close(() => {
      requireAuth(() => {})
    })
  }

  const actionsDisabled =
    !card || !mediaReady || cardHeight <= 0 || busy !== null

  return (
    <Dialog.ScrollableInner
      label={l`生成分享图`}
      contentContainerStyle={[a.p_0]}
      header={
        <Dialog.Header
          renderLeft={() => (
            <Button
              label={l`完成`}
              onPress={() => control.close()}
              size="small"
              color="primary"
              variant="ghost"
              style={[a.rounded_full]}>
              <ButtonText style={[a.text_md]}>{l`完成`}</ButtonText>
            </Button>
          )}>
          <Dialog.HeaderText>{l`生成分享图`}</Dialog.HeaderText>
        </Dialog.Header>
      }>
      <View
        style={[
          a.w_full,
          a.align_center,
          t.atoms.bg_contrast_25,
          {paddingVertical: 20},
        ]}>
        <View
          style={{
            width: previewWidth,
            height: cardHeight > 0 ? previewHeight : undefined,
            overflow: 'hidden',
            backgroundColor: '#fff',
          }}>
          <View
            style={{
              width: SHARE_CARD_WIDTH,
              transform: IS_WEB && busy === 'save' ? undefined : [{scale}],
              transformOrigin: 'top left',
            }}>
            <ShareCard
              post={post}
              viewRef={previewRef}
              shareUrl={shareUrl}
              qrLoading={cardLoading}
              onLayout={setCardHeight}
              onMediaReady={setMediaReady}
            />
          </View>
          {IS_WEB && busy === 'save' ? (
            <View
              style={[
                a.absolute,
                a.inset_0,
                a.align_center,
                a.justify_center,
                {backgroundColor: '#fff'},
              ]}>
              <Loader size="lg" />
            </View>
          ) : null}
        </View>
      </View>

      <View style={[a.px_xl, a.pb_xl, {gap: 16}]}>
        {cardLoading ? (
          <View
            style={[a.flex_row, a.align_center, a.justify_center, {gap: 8}]}>
            <Loader size="sm" />
            <Text style={[a.text_sm, t.atoms.text_contrast_medium]}>
              {l`正在生成分享链接…`}
            </Text>
          </View>
        ) : cardError ? (
          <View style={[a.flex_row, a.align_center, {gap: 12}]}>
            <Text style={[a.flex_1, a.text_sm, t.atoms.text_contrast_medium]}>
              {l`生成分享链接失败：${cardError.message}`}
            </Text>
            <Button
              testID="shareCardRetryBtn"
              label={l`重试`}
              size="small"
              color="primary_subtle"
              onPress={() => setRetryNonce(n => n + 1)}>
              <ButtonText>{l`重试`}</ButtonText>
            </Button>
          </View>
        ) : needsAuth ? (
          <View style={[a.flex_row, a.align_center, {gap: 12}]}>
            <Text style={[a.flex_1, a.text_sm, t.atoms.text_contrast_medium]}>
              {l`请先登录后再生成分享图`}
            </Text>
            <Button
              testID="shareCardLoginBtn"
              label={l`登录`}
              size="small"
              color="primary_subtle"
              onPress={onLogin}>
              <ButtonText>{l`登录`}</ButtonText>
            </Button>
          </View>
        ) : !mediaReady ? (
          <View
            style={[a.flex_row, a.align_center, a.justify_center, {gap: 8}]}>
            <Loader size="sm" />
            <Text style={[a.text_sm, t.atoms.text_contrast_medium]}>
              {l`正在加载图片…`}
            </Text>
          </View>
        ) : null}

        <View style={[a.flex_row, {gap: 12}]}>
          {IS_WEB ? (
            <>
              <Button
                testID="shareCardDownloadBtn"
                label={l`下载图片`}
                color="primary"
                size="large"
                style={[a.flex_1]}
                disabled={actionsDisabled}
                onPress={() => void onSave()}>
                <ButtonIcon icon={busy === 'save' ? Loader : DownloadIcon} />
                <ButtonText>{l`下载图片`}</ButtonText>
              </Button>
              <Button
                testID="shareCardCopyLinkBtn"
                label={l`复制链接`}
                color="secondary"
                size="large"
                style={[a.flex_1]}
                disabled={!shareUrl || busy !== null}
                onPress={() => void onCopyLink()}>
                <ButtonIcon icon={busy === 'copy' ? Loader : ChainLinkIcon} />
                <ButtonText>{l`复制链接`}</ButtonText>
              </Button>
            </>
          ) : (
            <>
              <Button
                testID="shareCardShareBtn"
                label={l`分享图片`}
                color="primary"
                size="large"
                style={[a.flex_1]}
                disabled={actionsDisabled}
                onPress={() => void onShare()}>
                <ButtonIcon icon={busy === 'share' ? Loader : ShareIcon} />
                <ButtonText>{l`分享图片`}</ButtonText>
              </Button>
              <Button
                testID="shareCardSaveBtn"
                label={l`保存图片`}
                color="secondary"
                size="large"
                style={[a.flex_1]}
                disabled={actionsDisabled}
                onPress={() => void onSave()}>
                <ButtonIcon icon={busy === 'save' ? Loader : SaveIcon} />
                <ButtonText>{l`保存图片`}</ButtonText>
              </Button>
            </>
          )}
        </View>
      </View>

      <Dialog.Close />
    </Dialog.ScrollableInner>
  )
}

function waitForPaint() {
  return new Promise<void>(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
}

function downloadDataUri(dataUri: string, filename: string) {
  if (typeof document === 'undefined') return
  const link = document.createElement('a')
  link.setAttribute('download', filename)
  link.setAttribute('href', dataUri)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
}
