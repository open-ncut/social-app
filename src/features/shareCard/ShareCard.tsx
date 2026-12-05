import {lazy, Suspense, useEffect, useState} from 'react'
import {
  type ImageStyle,
  type LayoutChangeEvent,
  type StyleProp,
  View,
  type ViewStyle,
} from 'react-native'
// @ts-expect-error missing types
import QRCode from 'react-native-qrcode-styled'
import {type ViewShotRef} from 'react-native-view-shot'
import {Image} from 'expo-image'
import {useLingui} from '@lingui/react/macro'

import {resolveLocalAssetUrl} from '#/lib/media/localAsset'
import {Logo} from '#/view/icons/Logo'
import {atoms as a} from '#/alf'
import {Heart2_Stroke2_Corner0_Rounded as HeartIcon} from '#/components/icons/Heart2'
import {Image_Stroke2_Corner2_Rounded as ImageIcon} from '#/components/icons/Image'
import {Reply_Stroke2_Corner0_Rounded as ReplyIcon} from '#/components/icons/Reply'
import {Repost_Stroke2_Corner0_Rounded as RepostIcon} from '#/components/icons/Repost'
import {Loader} from '#/components/Loader'
import {useFormatPostStatCount} from '#/components/PostControls/util'
import {Text} from '#/components/Typography'
import {IS_WEB} from '#/env'
import {type app} from '#/lexicons'
import {
  getPostCreatedAt,
  getPostImages,
  getPostShareUrl,
  getPostSourceLabel,
  getPostText,
  SHARE_CARD_WIDTH,
  type ShareCardImage,
} from './helpers'

const LazyViewShot = lazy(() => import('react-native-view-shot'))

const CARD_PADDING = 32
const CONTENT_WIDTH = SHARE_CARD_WIDTH - CARD_PADDING * 2
const IMAGE_GAP = 8
const QR_SIZE = 200
const CAPTURE_SCALE = 2

const INK = '#111827'
const MUTED = '#6B7280'
const SOFT_BG = '#F3F4F6'
const BORDER = '#E5E7EB'
const ACCENT = '#0A7AFF'

export function ShareCard({
  post,
  viewRef,
  shareUrl,
  qrLoading = false,
  onLayout,
  onMediaReady,
}: {
  post: app.bsky.feed.defs.PostView
  viewRef: React.Ref<ViewShotRef>
  /**
   * Real share URL from `createCard`. An empty string renders the QR
   * placeholder; `undefined` falls back to the local demo URL for tests.
   */
  shareUrl?: string
  qrLoading?: boolean
  onLayout?: (height: number) => void
  onMediaReady?: (ready: boolean) => void
}) {
  const {t: l, i18n} = useLingui()
  const formatCount = useFormatPostStatCount()

  const [height, setHeight] = useState(0)
  const [settled, setSettled] = useState<Record<string, true>>({})
  const [timedOut, setTimedOut] = useState(false)

  const images = getPostImages(post)
  const avatarUrl = resolveLocalAssetUrl(post.author.avatar)
  const mediaUrls = avatarUrl
    ? [avatarUrl, ...images.map(image => image.url)]
    : images.map(image => image.url)
  const mediaCount = mediaUrls.length
  const mediaKey = `${post.uri}\n${mediaUrls.join('\n')}`

  /*
   * The dialog can be reused for another post. Reset load state during render
   * so readiness never reflects the previous post for even one frame.
   */
  const [trackedMediaKey, setTrackedMediaKey] = useState(mediaKey)
  if (trackedMediaKey !== mediaKey) {
    setTrackedMediaKey(mediaKey)
    setSettled({})
    setTimedOut(false)
  }
  const mediaStateIsCurrent = trackedMediaKey === mediaKey

  const mediaReady =
    mediaCount === 0 ||
    (mediaStateIsCurrent &&
      (timedOut || mediaUrls.every(url => Boolean(settled[url]))))

  useEffect(() => {
    onMediaReady?.(mediaReady)
  }, [mediaReady, onMediaReady])

  useEffect(() => {
    if (mediaCount === 0) return
    /*
     * A failed fetch should not trap the user behind a disabled button. The
     * card still captures whatever rendered after this grace period.
     */
    const id = setTimeout(() => setTimedOut(true), 8000)
    return () => clearTimeout(id)
  }, [mediaKey, mediaCount])

  const markSettled = (url: string) => {
    setSettled(current => (current[url] ? current : {...current, [url]: true}))
  }

  const handleLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.height
    setHeight(next)
    onLayout?.(next)
  }

  const createdAt = new Date(getPostCreatedAt(post))
  const dateLabel = Number.isNaN(createdAt.getTime())
    ? ''
    : i18n.date(createdAt, {dateStyle: 'medium'})

  const qrShareUrl = shareUrl === undefined ? getPostShareUrl(post) : shareUrl
  const sourceLabel = getPostSourceLabel(post)
  const text = getPostText(post)
  const displayName = post.author.displayName || post.author.handle

  const captureOptions = {
    format: 'png' as const,
    quality: 1,
    result: IS_WEB ? ('data-uri' as const) : ('tmpfile' as const),
    ...(height > 0
      ? {
          width: SHARE_CARD_WIDTH * CAPTURE_SCALE,
          height: Math.round(height * CAPTURE_SCALE),
        }
      : {}),
  }

  return (
    <Suspense
      fallback={
        <View
          style={{
            width: SHARE_CARD_WIDTH,
            height: 480,
            backgroundColor: '#fff',
          }}
        />
      }>
      <LazyViewShot
        ref={viewRef}
        options={captureOptions}
        onLayout={handleLayout}>
        <View
          style={{
            width: SHARE_CARD_WIDTH,
            backgroundColor: '#fff',
            padding: CARD_PADDING,
          }}>
          <View style={[a.flex_row, a.align_center, a.justify_between]}>
            <View style={[a.flex_row, a.align_center, {gap: 10}]}>
              <Logo width={30} fill={ACCENT} allowVariants={false} />
              <Text
                style={{fontSize: 22, fontWeight: '700', color: INK}}
                maxFontSizeMultiplier={1.2}>
                Open Campus
              </Text>
            </View>
            <View
              style={{
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 999,
                backgroundColor: SOFT_BG,
              }}>
              <Text
                style={{fontSize: 13, fontWeight: '600', color: MUTED}}
                maxFontSizeMultiplier={1.2}>
                {l`来源`} · {sourceLabel}
              </Text>
            </View>
          </View>

          <View style={[a.flex_row, a.align_center, {gap: 14, marginTop: 24}]}>
            <View
              style={{
                width: 52,
                height: 52,
                borderRadius: 26,
                overflow: 'hidden',
                backgroundColor: SOFT_BG,
              }}>
              {avatarUrl ? (
                <TrackedImage
                  uri={avatarUrl}
                  alt={displayName}
                  onSettled={markSettled}
                  style={{width: 52, height: 52}}
                />
              ) : (
                <View style={[a.flex_1, a.align_center, a.justify_center]}>
                  <Logo width={28} fill={MUTED} allowVariants={false} />
                </View>
              )}
            </View>
            <View style={[a.flex_1, {gap: 2}]}>
              <Text
                emoji
                numberOfLines={1}
                style={{fontSize: 24, fontWeight: '700', color: INK}}
                maxFontSizeMultiplier={1.2}>
                {displayName}
              </Text>
              <Text
                numberOfLines={1}
                style={{fontSize: 16, color: MUTED}}
                maxFontSizeMultiplier={1.2}>
                @{post.author.handle}
              </Text>
            </View>
            {dateLabel ? (
              <Text
                style={{fontSize: 13, color: MUTED}}
                maxFontSizeMultiplier={1.2}>
                {dateLabel}
              </Text>
            ) : null}
          </View>

          {images.length > 0 ? (
            <View style={{marginTop: 24}}>
              <PostImages images={images} onSettled={markSettled} />
            </View>
          ) : null}

          {text ? (
            <View
              style={
                images.length === 0
                  ? {
                      marginTop: 24,
                      padding: 24,
                      borderRadius: 18,
                      backgroundColor: SOFT_BG,
                    }
                  : {marginTop: 24}
              }>
              <Text
                emoji
                numberOfLines={3}
                style={{
                  fontSize: images.length === 0 ? 30 : 26,
                  lineHeight: images.length === 0 ? 42 : 36,
                  fontWeight: '500',
                  color: INK,
                }}
                maxFontSizeMultiplier={1.2}>
                {text}
              </Text>
            </View>
          ) : null}

          <View style={[a.flex_row, a.align_center, {gap: 28, marginTop: 20}]}>
            <Stat
              icon={<HeartIcon size="md" fill={MUTED} />}
              count={formatCount(post.likeCount ?? 0)}
              label={l`点赞`}
            />
            <Stat
              icon={<RepostIcon size="md" fill={MUTED} />}
              count={formatCount(post.repostCount ?? 0)}
              label={l`转发`}
            />
            <Stat
              icon={<ReplyIcon size="md" fill={MUTED} />}
              count={formatCount(post.replyCount ?? 0)}
              label={l`回复`}
            />
          </View>

          <View
            style={[
              a.flex_row,
              a.align_center,
              {
                marginTop: 24,
                paddingTop: 20,
                borderTopWidth: 1,
                borderTopColor: BORDER,
                gap: 18,
              },
            ]}>
            <View
              style={{
                width: QR_SIZE,
                height: QR_SIZE,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: '#fff',
              }}>
              {qrShareUrl ? (
                <QRCode
                  data={qrShareUrl}
                  style={{
                    width: QR_SIZE,
                    height: QR_SIZE,
                    backgroundColor: '#fff',
                  }}
                  pieceSize={4}
                  padding={4}
                  color={INK}
                  outerEyesOptions={{
                    topLeft: {color: INK},
                    topRight: {color: INK},
                    bottomLeft: {color: INK},
                  }}
                  innerEyesOptions={{
                    topLeft: {color: INK},
                    topRight: {color: INK},
                    bottomLeft: {color: INK},
                  }}
                />
              ) : qrLoading ? (
                <Loader size="2xl" />
              ) : (
                <ImageIcon size="2xl" fill={MUTED} />
              )}
            </View>
            <View style={[a.flex_1, {gap: 6}]}>
              <Text
                style={{fontSize: 18, fontWeight: '700', color: INK}}
                maxFontSizeMultiplier={1.2}>
                {l`扫码查看原帖`}
              </Text>
              <Text
                style={{fontSize: 14, lineHeight: 20, color: MUTED}}
                maxFontSizeMultiplier={1.2}>
                {l`打开 Open Campus 阅读全文并参与讨论`}
              </Text>
              <View
                style={[a.flex_row, a.align_center, {gap: 6, marginTop: 4}]}>
                <Logo width={16} fill={ACCENT} allowVariants={false} />
                <Text
                  style={{fontSize: 14, fontWeight: '600', color: ACCENT}}
                  maxFontSizeMultiplier={1.2}>
                  Open Campus
                </Text>
              </View>
            </View>
          </View>
        </View>
      </LazyViewShot>
    </Suspense>
  )
}

function TrackedImage({
  uri,
  alt,
  onSettled,
  style,
}: {
  uri: string
  alt: string
  onSettled: (uri: string) => void
  style?: StyleProp<ImageStyle>
}) {
  return (
    <Image
      source={{uri}}
      style={style}
      contentFit="cover"
      transition={0}
      cachePolicy="memory-disk"
      accessibilityLabel={alt || undefined}
      accessibilityHint=""
      accessibilityIgnoresInvertColors
      onLoadEnd={() => onSettled(uri)}
      onError={() => onSettled(uri)}
    />
  )
}

function PostImages({
  images,
  onSettled,
}: {
  images: ShareCardImage[]
  onSettled: (uri: string) => void
}) {
  const count = images.length

  if (count === 1) {
    return (
      <ImageTile
        image={images[0]}
        onSettled={onSettled}
        style={{width: CONTENT_WIDTH, height: 340, borderRadius: 16}}
      />
    )
  }

  if (count === 2) {
    const size = (CONTENT_WIDTH - IMAGE_GAP) / 2
    return (
      <View style={[a.flex_row, {gap: IMAGE_GAP}]}>
        {images.map((image, index) => (
          <ImageTile
            key={`${image.url}-${index}`}
            image={image}
            onSettled={onSettled}
            style={{width: size, height: size, borderRadius: 14}}
          />
        ))}
      </View>
    )
  }

  if (count === 3) {
    const size = (CONTENT_WIDTH - IMAGE_GAP) / 2
    return (
      <View style={{gap: IMAGE_GAP}}>
        <ImageTile
          image={images[0]}
          onSettled={onSettled}
          style={{width: CONTENT_WIDTH, height: 300, borderRadius: 16}}
        />
        <View style={[a.flex_row, {gap: IMAGE_GAP}]}>
          {images.slice(1).map((image, index) => (
            <ImageTile
              key={`${image.url}-${index}`}
              image={image}
              onSettled={onSettled}
              style={{width: size, height: size, borderRadius: 14}}
            />
          ))}
        </View>
      </View>
    )
  }

  if (count === 4) {
    const size = (CONTENT_WIDTH - IMAGE_GAP) / 2
    return (
      <View style={[a.flex_row, a.flex_wrap, {gap: IMAGE_GAP}]}>
        {images.map((image, index) => (
          <ImageTile
            key={`${image.url}-${index}`}
            image={image}
            onSettled={onSettled}
            style={{width: size, height: size, borderRadius: 14}}
          />
        ))}
      </View>
    )
  }

  const size = (CONTENT_WIDTH - IMAGE_GAP * 2) / 3
  const visible = images.slice(0, 9)
  const remaining = images.length - visible.length

  return (
    <View style={[a.flex_row, a.flex_wrap, {gap: IMAGE_GAP}]}>
      {visible.map((image, index) => (
        <ImageTile
          key={`${image.url}-${index}`}
          image={image}
          onSettled={onSettled}
          overlay={
            remaining > 0 && index === visible.length - 1
              ? `+${remaining}`
              : undefined
          }
          style={{width: size, height: size, borderRadius: 12}}
        />
      ))}
    </View>
  )
}

function ImageTile({
  image,
  onSettled,
  style,
  overlay,
}: {
  image: ShareCardImage
  onSettled: (uri: string) => void
  style?: StyleProp<ViewStyle>
  overlay?: string
}) {
  return (
    <View style={[{overflow: 'hidden', backgroundColor: SOFT_BG}, style]}>
      <TrackedImage
        uri={image.url}
        alt={image.alt}
        onSettled={onSettled}
        style={{width: '100%', height: '100%'}}
      />
      {overlay ? (
        <View
          style={[
            a.absolute,
            a.inset_0,
            a.align_center,
            a.justify_center,
            {backgroundColor: 'rgba(17, 24, 39, 0.58)'},
          ]}>
          <Text
            style={{fontSize: 30, fontWeight: '700', color: '#fff'}}
            maxFontSizeMultiplier={1.2}>
            {overlay}
          </Text>
        </View>
      ) : null}
    </View>
  )
}

function Stat({
  icon,
  count,
  label,
}: {
  icon: React.ReactNode
  count: string
  label: string
}) {
  return (
    <View
      style={[a.flex_row, a.align_center, {gap: 6}]}
      accessibilityLabel={`${label} ${count}`}
      accessibilityHint="">
      {icon}
      <Text
        style={{fontSize: 16, fontWeight: '500', color: MUTED}}
        maxFontSizeMultiplier={1.2}>
        {count}
      </Text>
    </View>
  )
}
