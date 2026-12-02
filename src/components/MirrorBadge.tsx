import {type Insets, View} from 'react-native'

import {
  extractShadowHintFromProfile,
  type LegacyPlatform,
  platformLabel,
} from '#/lib/api/legacy-migration'
import {useSession} from '#/state/session'
import {atoms as a, useTheme, web} from '#/alf'
import {Button, ButtonText} from '#/components/Button'
import * as Dialog from '#/components/Dialog'
import {SquareArrowTopRight_Stroke2_Corner0_Rounded as ExternalLinkIcon} from '#/components/icons/Square'
import {Text} from '#/components/Typography'
import {type com} from '#/lexicons'
import {navigate} from '#/Navigation'
import type * as bsky from '#/types/bsky'

const MIRROR_HANDLE_RE = /^(?:u\d+|anon-[^.]+)\.(dlxy|xym)\./i

function getMirrorPlatform(profile: {
  handle?: string
  labels?: com.atproto.label.defs.Label[]
}): LegacyPlatform | 'external' | null {
  const labels = profile.labels ?? []
  const hasMigrated = labels.some(
    l => l.val === 'migrated-dlxy' || l.val === 'migrated-xym',
  )
  if (hasMigrated) {
    return null
  }
  if (labels.some(l => l.val === 'mirror-dlxy')) {
    return 'dlxy'
  }
  if (labels.some(l => l.val === 'mirror-xym')) {
    return 'xym'
  }
  const match = MIRROR_HANDLE_RE.exec(profile.handle || '')
  if (match) {
    return match[1].toLowerCase() as LegacyPlatform
  }
  if (labels.some(l => l.val === 'anon-mirror')) {
    return 'external'
  }
  return null
}

export function isExternalMirrorAccount(profile: {
  handle?: string
  labels?: com.atproto.label.defs.Label[]
}): boolean {
  return getMirrorPlatform(profile) !== null
}

export function MirrorBadge({
  profile,
  width,
}: {
  profile: bsky.profile.AnyProfileView
  width: number
}) {
  const t = useTheme()

  if (!isExternalMirrorAccount(profile)) {
    return null
  }

  return (
    <View>
      <ExternalLinkIcon width={width} fill={t.atoms.text_contrast_low.color} />
    </View>
  )
}

export function MirrorBadgeButton({
  profile,
  width,
  hitSlop,
}: {
  profile: bsky.profile.AnyProfileView
  width: number
  hitSlop: Insets
}) {
  const t = useTheme()
  const {currentAccount} = useSession()
  const control = Dialog.useDialogControl()
  const platform = getMirrorPlatform(profile)

  if (!platform) {
    return null
  }

  const shadowHint = extractShadowHintFromProfile(profile)
  const isSelf = profile.did === currentAccount?.did
  const description =
    platform === 'external'
      ? '此账号内容同步自外部平台。'
      : `此账号内容同步自${platformLabel(platform)}。`

  return (
    <>
      <Button
        label="外部同步账号"
        hitSlop={hitSlop}
        onPress={evt => {
          evt.preventDefault()
          control.open()
        }}>
        {({hovered}) => (
          <View
            style={[
              a.justify_center,
              a.align_center,
              a.transition_transform,
              {
                width,
                height: width,
                transform: [{scale: hovered ? 1.1 : 1}],
              },
            ]}>
            <ExternalLinkIcon
              width={width}
              fill={t.atoms.text_contrast_low.color}
            />
          </View>
        )}
      </Button>
      <Dialog.Outer control={control} nativeOptions={{preventExpansion: true}}>
        <Dialog.ScrollableInner
          label="外部同步账号"
          style={[web({maxWidth: 320})]}>
          <View style={[a.align_center, a.pb_md]}>
            <ExternalLinkIcon
              width={36}
              fill={t.atoms.text_contrast_medium.color}
            />
          </View>
          <View style={[a.align_center]}>
            <Text
              style={[
                a.leading_snug,
                a.text_center,
                a.pb_xl,
                a.text_md,
                t.atoms.text_contrast_high,
                {maxWidth: 280},
              ]}>
              {description}
            </Text>
          </View>
          <View style={[a.w_full, a.gap_sm]}>
            <Button
              label="知道了"
              onPress={() => control.close()}
              color="primary"
              size="large">
              <ButtonText>知道了</ButtonText>
            </Button>
            {shadowHint && !isSelf ? (
              <Button
                label="关联或下架"
                onPress={() => {
                  control.close(() => {
                    void navigate({
                      name: 'LegacyMigrationSettings',
                      params: {
                        platform: shadowHint.platform,
                        externalUid: shadowHint.externalUid,
                        shadowDid: shadowHint.shadowDid,
                        displayName: shadowHint.displayName,
                      },
                    })
                  })
                }}
                color="secondary"
                size="large">
                <ButtonText>关联或下架</ButtonText>
              </Button>
            ) : null}
          </View>
        </Dialog.ScrollableInner>
      </Dialog.Outer>
    </>
  )
}
