import {useCallback, useEffect, useMemo, useState} from 'react'
import {Pressable, View} from 'react-native'
import {Image} from 'expo-image'
import {msg, plural} from '@lingui/core/macro'
import {useLingui} from '@lingui/react'
import {Trans} from '@lingui/react/macro'
import {useQueryClient} from '@tanstack/react-query'

import {resolveLocalAssetUrl} from '#/lib/media/localAsset'
import {updatePostShadow} from '#/state/cache/post-shadow'
import {useEndPollMutation, useVotePollMutation} from '#/state/queries/polls'
import {useGetPost} from '#/state/queries/post'
import {useRequireAuth, useSession} from '#/state/session'
import {atoms as a, useTheme, utils} from '#/alf'
import {useFormatDistance} from '#/components/hooks/dates'
import {Check_Stroke2_Corner0_Rounded as Check} from '#/components/icons/Check'
import * as Prompt from '#/components/Prompt'
import * as Toast from '#/components/Toast'
import {Text} from '#/components/Typography'
import {type EmbedType, parseEmbed} from '#/types/bsky/post'
import {type CommonProps} from './types'

/*
 * Mirrors x.com's current poll card: 15/20 option type, 36px vote row,
 * 48px result row, 8px row gap, and an 80px tail reserved for the check and
 * percentage. Keep these values together so the card stays visually stable.
 */
const OPTION_GAP = 8
const OPTION_MIN_HEIGHT = 36
const RESULT_MIN_HEIGHT = 48
const RESULT_WITH_IMAGE_MIN_HEIGHT = 56
const RESULT_THUMB_SIZE = 36
const OPTION_PADDING_X = 16
const OPTION_PADDING_Y = 8
const PERCENT_MIN_WIDTH = 48
const PERCENT_GAP = 12
const LABEL_LINE_HEIGHT = 20

export function PollEmbed({
  embed,
  post,
  isWithinQuote,
  readOnly,
  style,
}: CommonProps & {
  embed: EmbedType<'poll'>
  readOnly?: boolean
}) {
  const t = useTheme()
  const {_, i18n} = useLingui()
  const queryClient = useQueryClient()
  const {currentAccount} = useSession()
  const requireAuth = useRequireAuth()
  const getPost = useGetPost()
  const formatDistance = useFormatDistance()
  const voteMutation = useVotePollMutation()
  const endMutation = useEndPollMutation()
  const endPromptControl = Prompt.usePromptControl()
  const [failedImageKeys, setFailedImageKeys] = useState<Record<string, true>>(
    {},
  )
  const markImageFailed = useCallback((key: string) => {
    setFailedImageKeys(prev => (prev[key] ? prev : {...prev, [key]: true}))
  }, [])

  const view = embed.view
  const optionImages = useMemo(
    () =>
      view.options.map((option, index) => {
        const uri = resolveLocalAssetUrl(option.image?.thumb)
        if (!uri) return undefined
        const key = `${index}:${uri}`
        if (failedImageKeys[key]) return undefined
        return {uri, key}
      }),
    [failedImageKeys, view.options],
  )
  const hasOptionImages = optionImages.some(Boolean)
  const totalVotes =
    view.totalVotes ??
    view.options.reduce((sum, option) => sum + (option.votes ?? 0), 0)
  const isClosed = view.isClosed
  const showResults = view.showResults || isClosed
  const isAuthor = !!post && currentAccount?.did === post.author.did
  const isReadOnly = readOnly || isWithinQuote
  const canVote = !isReadOnly && !isClosed && !!post
  const canEnd = !!post && isAuthor && !isClosed && !isReadOnly
  const maxVotes = Math.max(0, ...view.options.map(option => option.votes ?? 0))
  const resultFill = utils.alpha(
    t.scheme === 'light' ? t.palette.black : t.palette.white,
    0.3,
  )
  const winnerFill = utils.alpha(t.palette.primary_500, 0.58)

  const distance = useMemo(() => {
    if (isClosed) return ''
    try {
      return formatDistance(new Date(view.closesAt), new Date(), {
        addSuffix: false,
      })
    } catch {
      return ''
    }
  }, [formatDistance, isClosed, view.closesAt])

  const refreshPoll = useCallback(async () => {
    if (!post) return
    try {
      const fresh = await getPost({uri: post.uri})
      const parsed = parseEmbed(fresh.embed)
      if (parsed.type === 'poll') {
        updatePostShadow(queryClient, post.uri, {poll: parsed.view})
      }
    } catch {
      // The post may have been deleted; the next fetch will settle the view.
    }
  }, [getPost, post, queryClient])

  useEffect(() => {
    if (isClosed || !post) return
    const remaining = new Date(view.closesAt).getTime() - Date.now()
    const timer = setTimeout(
      () => void refreshPoll(),
      Math.max(0, Math.min(remaining + 1000, 2_147_000_000)),
    )
    return () => clearTimeout(timer)
  }, [isClosed, post, refreshPoll, view.closesAt])

  const onVote = useCallback(
    (index: number) => {
      if (!post || !canVote || voteMutation.isPending) return
      requireAuth(() => {
        voteMutation.mutate(
          {post: post.uri, option: index},
          {
            onError: () => {
              Toast.show(_(msg`Could not vote. Please try again.`), {
                type: 'error',
              })
            },
          },
        )
      })
    },
    [_, canVote, post, requireAuth, voteMutation],
  )

  const onEndPoll = useCallback(() => {
    requireAuth(() => endPromptControl.open())
  }, [endPromptControl, requireAuth])

  const confirmEndPoll = useCallback(() => {
    if (!post) return
    endMutation.mutate(
      {post: post.uri},
      {
        onError: () => {
          Toast.show(_(msg`Could not end the poll. Please try again.`), {
            type: 'error',
          })
        },
      },
    )
  }, [_, endMutation, post])

  const voteCount = _(
    msg`${plural(totalVotes, {one: '# vote', other: '# votes'})}`,
  )
  const footerCopy = isClosed ? (
    <>
      {voteCount}
      {' · '}
      <Trans>Final results</Trans>
    </>
  ) : showResults ? (
    <>
      {voteCount}
      {distance ? (
        <>
          {' · '}
          <Trans>Ends in {distance}</Trans>
        </>
      ) : null}
    </>
  ) : isReadOnly ? (
    <>
      <Trans>Open the original post to vote</Trans>
      {distance ? (
        <>
          {' · '}
          <Trans>Ends in {distance}</Trans>
        </>
      ) : null}
    </>
  ) : (
    <>
      <Trans>Vote to see results</Trans>
      {distance ? (
        <>
          {' · '}
          <Trans>Ends in {distance}</Trans>
        </>
      ) : null}
    </>
  )

  const optionRows = useMemo(() => {
    const rows: {
      option: (typeof view.options)[number]
      index: number
      image?: {uri: string; key: string}
    }[][] = []
    for (let i = 0; i < view.options.length; i += 2) {
      rows.push(
        view.options.slice(i, i + 2).map((option, offset) => {
          const index = i + offset
          return {option, index, image: optionImages[index]}
        }),
      )
    }
    return rows
  }, [optionImages, view.options])

  return (
    <View style={[a.mt_sm, a.gap_md, style]}>
      {!showResults && hasOptionImages ? (
        <View testID="pollImageGrid" style={[{gap: OPTION_GAP}]}>
          {optionRows.map((row, rowIndex) => {
            const isFullWidth = row.length === 1
            const aspectRatio = isFullWidth ? 2 : 1
            return (
              <View key={rowIndex} style={[a.flex_row, {gap: OPTION_GAP}]}>
                {row.map(({option, index, image}) => {
                  const isDisabled = !canVote || voteMutation.isPending
                  return (
                    <Pressable
                      key={index}
                      testID={`pollOptionCard-${index}`}
                      accessibilityRole="button"
                      accessibilityLabel={_(msg`Vote for ${option.text}`)}
                      accessibilityHint={_(
                        msg`Votes cannot be changed after they are submitted`,
                      )}
                      disabled={isDisabled}
                      onPress={() => onVote(index)}
                      style={({pressed}) => [
                        a.flex_1,
                        a.flex_col,
                        a.overflow_hidden,
                        a.border,
                        t.atoms.border_contrast_low,
                        a.rounded_md,
                        !image && a.justify_center,
                        pressed && {
                          backgroundColor: utils.alpha(
                            t.palette.primary_500,
                            0.1,
                          ),
                        },
                        isDisabled && {opacity: 0.5},
                      ]}>
                      {image ? (
                        <>
                          <View
                            style={[
                              a.w_full,
                              a.overflow_hidden,
                              t.atoms.bg_contrast_25,
                              {aspectRatio},
                            ]}>
                            <Image
                              testID={`pollOptionImage-${index}`}
                              source={{uri: image.uri}}
                              contentFit="cover"
                              style={[a.w_full, a.h_full]}
                              accessible
                              accessibilityLabel={option.text}
                              accessibilityHint=""
                              accessibilityIgnoresInvertColors
                              loading="lazy"
                              useAppleWebpCodec
                              onError={() => markImageFailed(image.key)}
                            />
                          </View>
                          <View
                            style={[
                              a.flex_1,
                              a.justify_center,
                              a.border_t,
                              t.atoms.border_contrast_low,
                              a.px_sm,
                              a.py_sm,
                            ]}>
                            <Text
                              emoji
                              style={[
                                a.text_md,
                                a.font_bold,
                                a.text_center,
                                {
                                  lineHeight: LABEL_LINE_HEIGHT,
                                  color: t.palette.primary_500,
                                },
                              ]}>
                              {option.text}
                            </Text>
                          </View>
                        </>
                      ) : (
                        <View
                          style={[
                            a.w_full,
                            a.align_center,
                            a.justify_center,
                            a.p_md,
                            {aspectRatio},
                          ]}>
                          <Text
                            emoji
                            style={[
                              a.text_md,
                              a.font_bold,
                              a.text_center,
                              {
                                lineHeight: LABEL_LINE_HEIGHT,
                                color: t.palette.primary_500,
                              },
                            ]}>
                            {option.text}
                          </Text>
                        </View>
                      )}
                    </Pressable>
                  )
                })}
              </View>
            )
          })}
        </View>
      ) : (
        <View style={[{gap: OPTION_GAP}]}>
          {view.options.map((option, index) => {
            const votes = option.votes ?? 0
            const share = totalVotes > 0 ? votes / totalVotes : 0
            const percent = i18n.number(share, {
              style: 'percent',
              maximumFractionDigits: 1,
            })
            const selected = view.viewerVote === index
            const isWinner = isClosed && votes > 0 && votes === maxVotes
            const image = optionImages[index]

            const rowStyle = [
              a.relative,
              a.flex_row,
              a.align_center,
              a.overflow_hidden,
              a.border,
              t.atoms.border_contrast_low,
              a.rounded_full,
              {
                minHeight: showResults
                  ? hasOptionImages
                    ? RESULT_WITH_IMAGE_MIN_HEIGHT
                    : RESULT_MIN_HEIGHT
                  : OPTION_MIN_HEIGHT,
                paddingHorizontal: OPTION_PADDING_X,
                paddingVertical: OPTION_PADDING_Y,
              },
            ]

            if (showResults) {
              return (
                <View
                  key={index}
                  testID={`pollResultRow-${index}`}
                  accessibilityLabel={_(
                    msg`${option.text}: ${percent}, ${plural(votes, {
                      one: '# vote',
                      other: '# votes',
                    })}`,
                  )}
                  accessibilityHint={_(msg`Poll result`)}
                  accessibilityState={{selected}}
                  style={rowStyle}>
                  {share > 0 ? (
                    <View
                      pointerEvents="none"
                      style={{
                        position: 'absolute',
                        top: 0,
                        bottom: 0,
                        left: 0,
                        width: `${share * 100}%`,
                        borderRadius: 999,
                        backgroundColor: isWinner ? winnerFill : resultFill,
                      }}
                    />
                  ) : null}
                  <View
                    style={[
                      a.flex_row,
                      a.align_center,
                      a.flex_1,
                      {minWidth: 0},
                    ]}>
                    {image ? (
                      <Image
                        testID={`pollResultThumb-${index}`}
                        source={{uri: image.uri}}
                        contentFit="cover"
                        style={[
                          a.rounded_sm,
                          t.atoms.bg_contrast_25,
                          {
                            width: RESULT_THUMB_SIZE,
                            height: RESULT_THUMB_SIZE,
                            marginRight: 10,
                            flexShrink: 0,
                          },
                        ]}
                        accessible
                        accessibilityLabel={option.text}
                        accessibilityHint=""
                        accessibilityIgnoresInvertColors
                        loading="lazy"
                        useAppleWebpCodec
                        onError={() => markImageFailed(image.key)}
                      />
                    ) : null}
                    <Text
                      emoji
                      style={[
                        a.text_md,
                        isWinner && a.font_bold,
                        {lineHeight: LABEL_LINE_HEIGHT, flexShrink: 1},
                      ]}>
                      {option.text}
                    </Text>
                    <View style={{width: 20, flexShrink: 0}}>
                      {selected ? (
                        <Check
                          width={16}
                          height={16}
                          fill={t.palette.primary_500}
                          style={{marginLeft: 4}}
                        />
                      ) : null}
                    </View>
                  </View>
                  <Text
                    style={[
                      a.text_md,
                      isWinner && a.font_bold,
                      {
                        lineHeight: LABEL_LINE_HEIGHT,
                        marginLeft: PERCENT_GAP,
                        minWidth: PERCENT_MIN_WIDTH,
                        textAlign: 'right',
                      },
                    ]}>
                    {percent}
                  </Text>
                </View>
              )
            }

            return (
              <Pressable
                key={index}
                accessibilityRole="button"
                accessibilityLabel={_(msg`Vote for ${option.text}`)}
                accessibilityHint={_(
                  msg`Votes cannot be changed after they are submitted`,
                )}
                disabled={!canVote || voteMutation.isPending}
                onPress={() => onVote(index)}
                style={({pressed}) => [
                  ...rowStyle,
                  pressed && {
                    backgroundColor: utils.alpha(t.palette.primary_500, 0.1),
                  },
                  (!canVote || voteMutation.isPending) && {opacity: 0.5},
                ]}>
                <Text
                  emoji
                  style={[
                    a.text_md,
                    a.font_bold,
                    a.flex_1,
                    a.text_center,
                    {
                      lineHeight: LABEL_LINE_HEIGHT,
                      color: t.palette.primary_500,
                    },
                  ]}>
                  {option.text}
                </Text>
              </Pressable>
            )
          })}
        </View>
      )}

      <View style={[a.flex_row, a.align_center, a.justify_between, a.gap_sm]}>
        <Text
          style={[
            a.text_sm,
            t.atoms.text_contrast_medium,
            {lineHeight: 16, flexShrink: 1},
          ]}>
          {footerCopy}
        </Text>
        {canEnd ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={_(msg`End poll`)}
            accessibilityHint={_(msg`Closes the poll for everyone`)}
            hitSlop={8}
            onPress={onEndPoll}
            style={[a.py_2xs]}>
            <Text style={[a.text_sm, {color: t.palette.primary_500}]}>
              <Trans>End poll</Trans>
            </Text>
          </Pressable>
        ) : null}
      </View>

      <Prompt.Basic
        control={endPromptControl}
        title={_(msg`End this poll?`)}
        description={_(
          msg`No one will be able to vote after the poll ends. This cannot be undone.`,
        )}
        onConfirm={confirmEndPoll}
        confirmButtonCta={_(msg`End poll`)}
        confirmButtonColor="negative"
      />
    </View>
  )
}
