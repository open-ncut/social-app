import {lazy, Suspense, useEffect, useMemo, useState} from 'react'
import {type LayoutChangeEvent, Platform, View} from 'react-native'
// @ts-expect-error missing types
import QRCode from 'react-native-qrcode-styled'
import {type ViewShotRef} from 'react-native-view-shot'
import {Image} from 'expo-image'
import {LinearGradient} from 'expo-linear-gradient'
import {RichText as RichTextAPI} from '@bsky/sdk/richtext'
import {useLingui} from '@lingui/react/macro'

import {resolveLocalAssetUrl} from '#/lib/media/localAsset'
import {Logo} from '#/view/icons/Logo'
import {atoms as a, ThemeProvider} from '#/alf'
import {useThemeName} from '#/alf/util/useColorModeTheme'
import {Image_Stroke2_Corner2_Rounded as ImageIcon} from '#/components/icons/Image'
import {Loader} from '#/components/Loader'
import {Embed, PostEmbedViewContext} from '#/components/Post/Embed'
import {RichText} from '#/components/RichText'
import {Text} from '#/components/Typography'
import {IS_WEB} from '#/env'
import {type app} from '#/lexicons'
import {
  getPostMediaUrls,
  getPostRecord,
  getPostShareUrl,
  getShareCardContentMaxHeight,
  SHARE_CARD_WIDTH,
} from './helpers'

const LazyViewShot = lazy(() => import('react-native-view-shot'))

/**
 * A transparent canvas with a floating GNOME-style window. The outer padding
 * is kept so the soft, low-alpha shadow can fade to fully transparent before
 * the PNG edge, which makes the pasted image look like a window hovering over
 * the chat background.
 */
const OUTER_PADDING = 40
const WINDOW_RADIUS = 10
const WINDOW_BORDER_WIDTH = 1
const CONTENT_PADDING = 24
const ACTIONBAR_HEIGHT = 64
const WINDOW_SHADOW_LAYERS = [
  {spread: 28, opacity: 0.012, offsetY: 10},
  {spread: 22, opacity: 0.016, offsetY: 8},
  {spread: 16, opacity: 0.02, offsetY: 6},
  {spread: 11, opacity: 0.025, offsetY: 5},
  {spread: 7, opacity: 0.03, offsetY: 4},
  {spread: 3, opacity: 0.035, offsetY: 3},
] as const

const QR_SIZE = 48
const QR_TILE_PADDING = 4
const CAPTURE_SCALE = 2
const FADE_HEIGHT = 160

/**
 * The embed loads its own media now, so readiness comes from prefetching every
 * tracked URL (avatar plus embed images/video posters). This fallback keeps a
 * failed or hanging prefetch from disabling the actions forever.
 */
const MEDIA_READY_FALLBACK_TIMEOUT = 8000

const LIGHT_PALETTE = {
  cardBg: '#FFFFFF',
  actionbarBg: '#F6F5F4',
  ink: '#241F31',
  muted: '#5E5C64',
  softBg: '#F6F5F4',
  softBorder: 'transparent',
  windowBorder: 'rgba(0,0,0,0.18)',
  fadeStart: 'rgba(255,255,255,0)',
  qrInk: '#241F31',
}
const DARK_PALETTE = {
  cardBg: '#242424',
  actionbarBg: '#303030',
  ink: '#FFFFFF',
  muted: '#C0BFBC',
  softBg: '#303030',
  softBorder: 'rgba(255,255,255,0.08)',
  windowBorder: 'rgba(255,255,255,0.16)',
  fadeStart: 'rgba(36,36,36,0)',
  qrInk: '#FFFFFF',
}
const BRAND_BLUE = '#3584E4'
const CARD_FONT_FAMILY = Platform.select({
  web: 'Cantarell, "Adwaita Sans", system-ui, sans-serif',
  default: undefined,
})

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
  const {t: l} = useLingui()
  const themeName = useThemeName()
  const palette = themeName === 'light' ? LIGHT_PALETTE : DARK_PALETTE
  const [height, setHeight] = useState(0)
  const [contentHeight, setContentHeight] = useState(0)
  const [footerHeight, setFooterHeight] = useState(ACTIONBAR_HEIGHT)
  const [readyKey, setReadyKey] = useState<string | null>(null)

  /*
   * The QR footer is the conversion target, so it always stays visible. Once
   * the body reaches the cap, the overflow is clipped here and the last visible
   * pixels fade into the footer instead of ending on a hard cut.
   */
  /*
   * The measured header and footer sit inside the window, so reserve the
   * transparent mat, window border, and content padding together. This keeps
   * the exported card at SHARE_CARD_MAX_HEIGHT instead of growing by the chrome.
   */
  const contentMaxHeight = getShareCardContentMaxHeight({
    cardPadding: OUTER_PADDING + WINDOW_BORDER_WIDTH + CONTENT_PADDING,
    footerHeight,
    footerMarginTop: 0,
  })
  const contentIsTruncated = contentHeight > contentMaxHeight + 1

  /*
   * Memoized so the prefetch effect does not restart on every render. The list
   * covers the author avatar as well as embed images and video posters.
   */
  const mediaUrls = useMemo(() => getPostMediaUrls(post), [post])
  const mediaKey = `${post.uri}\n${mediaUrls.join('\n')}`
  const mediaReady = mediaUrls.length === 0 || readyKey === mediaKey

  /*
   * Embed owns its image/video loading, so readiness comes from prefetching
   * every URL the card can show. Posts with no avatar or embed media report
   * ready immediately.
   */
  useEffect(() => {
    if (mediaUrls.length === 0) return
    let cancelled = false
    const markReady = () => {
      if (!cancelled) setReadyKey(mediaKey)
    }
    const id = setTimeout(markReady, MEDIA_READY_FALLBACK_TIMEOUT)
    void Image.prefetch(mediaUrls).then(markReady, markReady)
    return () => {
      cancelled = true
      clearTimeout(id)
    }
  }, [mediaKey, mediaUrls])

  useEffect(() => {
    onMediaReady?.(mediaReady)
  }, [mediaReady, onMediaReady])

  const handleLayout = (event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.height
    setHeight(next)
    onLayout?.(next)
  }

  const handleContentLayout = (event: LayoutChangeEvent) => {
    setContentHeight(event.nativeEvent.layout.height)
  }

  const handleFooterLayout = (event: LayoutChangeEvent) => {
    setFooterHeight(event.nativeEvent.layout.height)
  }

  const qrShareUrl = shareUrl === undefined ? getPostShareUrl(post) : shareUrl
  const shareLink = splitShareLink(qrShareUrl)
  const avatarUrl = resolveLocalAssetUrl(post.author.avatar)
  const displayName = post.author.displayName || post.author.handle
  const record = useMemo(() => getPostRecord(post), [post])
  const richText = useMemo(
    () =>
      record
        ? new RichTextAPI({text: record.text, facets: record.facets})
        : undefined,
    [record],
  )
  const text = richText?.text ?? ''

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
            backgroundColor: 'transparent',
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
            backgroundColor: 'transparent',
          }}>
          <View style={{padding: OUTER_PADDING}}>
            <View style={{position: 'relative'}}>
              {WINDOW_SHADOW_LAYERS.map(layer => (
                <View
                  key={layer.spread}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: -layer.spread,
                    right: -layer.spread,
                    top: layer.offsetY - layer.spread,
                    bottom: -layer.spread - layer.offsetY,
                    borderRadius: WINDOW_RADIUS + layer.spread,
                    backgroundColor: `rgba(36,31,49,${layer.opacity})`,
                  }}
                />
              ))}

              <View
                style={{
                  backgroundColor: palette.cardBg,
                  borderRadius: WINDOW_RADIUS,
                  borderWidth: WINDOW_BORDER_WIDTH,
                  borderColor: palette.windowBorder,
                  overflow: 'hidden',
                }}>
                <View style={{padding: CONTENT_PADDING}}>
                  <View
                    style={{
                      maxHeight: contentMaxHeight,
                      overflow: 'hidden',
                    }}>
                    <View onLayout={handleContentLayout} pointerEvents="none">
                      <View
                        style={[
                          a.flex_row,
                          a.align_center,
                          {gap: 12, marginBottom: 16},
                        ]}>
                        <View
                          style={{
                            width: 44,
                            height: 44,
                            borderRadius: 22,
                            overflow: 'hidden',
                            backgroundColor: palette.softBg,
                          }}>
                          {avatarUrl ? (
                            <Image
                              source={{uri: avatarUrl}}
                              contentFit="cover"
                              transition={0}
                              cachePolicy="memory-disk"
                              accessibilityLabel={displayName}
                              accessibilityHint=""
                              accessibilityIgnoresInvertColors
                              style={{width: 44, height: 44}}
                            />
                          ) : (
                            <View
                              style={[
                                a.flex_1,
                                a.align_center,
                                a.justify_center,
                              ]}>
                              <Text
                                style={{
                                  fontFamily: CARD_FONT_FAMILY,
                                  fontSize: 18,
                                  fontWeight: '600',
                                  color: palette.muted,
                                }}
                                maxFontSizeMultiplier={1.2}>
                                {displayName.slice(0, 1)}
                              </Text>
                            </View>
                          )}
                        </View>
                        <View style={[a.flex_1, {gap: 1}]}>
                          <Text
                            emoji
                            numberOfLines={1}
                            style={{
                              fontFamily: CARD_FONT_FAMILY,
                              fontSize: 18,
                              fontWeight: '600',
                              color: palette.ink,
                            }}
                            maxFontSizeMultiplier={1.2}>
                            {displayName}
                          </Text>
                          <Text
                            numberOfLines={1}
                            style={{
                              fontFamily: CARD_FONT_FAMILY,
                              fontSize: 13,
                              color: palette.muted,
                            }}
                            maxFontSizeMultiplier={1.2}>
                            @{post.author.handle}
                          </Text>
                        </View>
                      </View>

                      {richText && text ? (
                        <View
                          style={{
                            padding: 20,
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: palette.softBorder,
                            backgroundColor: palette.softBg,
                          }}>
                          <RichText
                            enableTags
                            testID="postText"
                            value={richText}
                            style={[a.flex_1, a.text_md]}
                            authorHandle={post.author.handle}
                            shouldProxyLinks={true}
                          />
                        </View>
                      ) : null}

                      {post.embed ? (
                        <View
                          style={{marginTop: text ? 20 : 0}}
                          pointerEvents="none">
                          {/* Keep the captured card light even when the app is dark. */}
                          <ThemeProvider theme={themeName}>
                            <Embed
                              embed={post.embed}
                              post={post}
                              viewContext={PostEmbedViewContext.ShareCard}
                            />
                          </ThemeProvider>
                        </View>
                      ) : null}
                    </View>
                    {contentIsTruncated ? (
                      <LinearGradient
                        colors={[palette.fadeStart, palette.cardBg]}
                        start={{x: 0.5, y: 0}}
                        end={{x: 0.5, y: 1}}
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: 0,
                          height: Math.min(FADE_HEIGHT, contentMaxHeight),
                        }}
                      />
                    ) : null}
                  </View>
                </View>

                <View
                  onLayout={handleFooterLayout}
                  style={{
                    height: ACTIONBAR_HEIGHT,
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingHorizontal: 16,
                    backgroundColor: palette.actionbarBg,
                  }}>
                  <View style={[a.flex_row, a.align_center, {gap: 8}]}>
                    <Logo width={32} fill={BRAND_BLUE} allowVariants={false} />
                    <Text
                      numberOfLines={1}
                      style={{
                        fontFamily: CARD_FONT_FAMILY,
                        fontSize: 17,
                        lineHeight: 22,
                        fontWeight: '700',
                        color: palette.ink,
                      }}
                      maxFontSizeMultiplier={1.2}>
                      {l`加入对话`}
                    </Text>
                  </View>
                  <View
                    style={{
                      flex: 1,
                      alignItems: 'flex-end',
                      marginLeft: 12,
                      paddingRight: 12,
                    }}>
                    {qrShareUrl ? (
                      <>
                        <Text
                          numberOfLines={1}
                          style={{
                            fontFamily: CARD_FONT_FAMILY,
                            fontSize: 12,
                            lineHeight: 16,
                            color: palette.ink,
                          }}
                          maxFontSizeMultiplier={1.2}>
                          {shareLink.prefix}
                        </Text>
                        {shareLink.suffix ? (
                          <Text
                            numberOfLines={1}
                            style={{
                              fontFamily: CARD_FONT_FAMILY,
                              fontSize: 18,
                              lineHeight: 22,
                              fontWeight: '700',
                              color: palette.ink,
                            }}
                            maxFontSizeMultiplier={1.2}>
                            {shareLink.suffix}
                          </Text>
                        ) : null}
                      </>
                    ) : null}
                  </View>
                  <ThemeProvider theme={themeName}>
                    <View
                      style={{
                        width: QR_SIZE + QR_TILE_PADDING * 2,
                        height: QR_SIZE + QR_TILE_PADDING * 2,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}>
                      {qrShareUrl ? (
                        <QRCode
                          data={qrShareUrl}
                          style={{
                            width: QR_SIZE,
                            height: QR_SIZE,
                            backgroundColor: 'transparent',
                          }}
                          pieceSize={4}
                          padding={4}
                          pieceCornerType="rounded"
                          pieceBorderRadius={1}
                          pieceScale={0.94}
                          color={palette.qrInk}
                          outerEyesOptions={{
                            borderRadius: 2,
                            color: palette.qrInk,
                          }}
                          innerEyesOptions={{
                            borderRadius: 1,
                            color: palette.qrInk,
                          }}
                        />
                      ) : qrLoading ? (
                        <Loader size="md" />
                      ) : (
                        <ImageIcon size="md" fill={palette.qrInk} />
                      )}
                    </View>
                  </ThemeProvider>
                </View>
              </View>
            </View>
          </View>
        </View>
      </LazyViewShot>
    </Suspense>
  )
}

function splitShareLink(url: string): {prefix: string; suffix: string} {
  const display = url.replace(/^https?:\/\//i, '')
  const marker = '/s/'
  const index = display.indexOf(marker)
  if (index === -1) {
    return {prefix: display, suffix: ''}
  }
  return {
    prefix: display.slice(0, index + marker.length),
    suffix: display.slice(index + marker.length),
  }
}
