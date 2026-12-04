import {useMemo, useRef, useState} from 'react'
import {View} from 'react-native'
import {Trans, useLingui} from '@lingui/react/macro'
import {type NativeStackScreenProps} from '@react-navigation/native-stack'
import {useQueryClient} from '@tanstack/react-query'

import {type CommonNavigatorParams} from '#/lib/routes/types'
import {logger} from '#/logger'
import {
  contentFilterPrefQueryKey,
  useContentFilterPrefQuery,
  useSetContentFilterPrefMutation,
} from '#/state/queries/content-filters'
import {
  usePreferencesQuery,
  useRemoveMutedWordsMutation,
  useUpsertMutedWordsMutation,
} from '#/state/queries/preferences'
import * as SettingsList from '#/screens/Settings/components/SettingsList'
import {atoms as a, useTheme} from '#/alf'
import {Admonition} from '#/components/Admonition'
import {Button, ButtonIcon, ButtonText} from '#/components/Button'
import {useGlobalDialogsControlContext} from '#/components/dialogs/Context'
import * as Toggle from '#/components/forms/Toggle'
import {Check_Stroke2_Corner0_Rounded as CheckIcon} from '#/components/icons/Check'
import {EyeSlash_Stroke2_Corner0_Rounded as EyeSlashIcon} from '#/components/icons/EyeSlash'
import {Filter_Stroke2_Corner0_Rounded as FilterIcon} from '#/components/icons/Filter'
import {PlusSmall_Stroke2_Corner0_Rounded as PlusIcon} from '#/components/icons/Plus'
import * as Layout from '#/components/Layout'
import {Loader} from '#/components/Loader'
import * as Toast from '#/components/Toast'
import {Text} from '#/components/Typography'

const PRESET_MUTED_WORDS = ['代课', '代写', '跑腿', '刷课'] as const

type Props = NativeStackScreenProps<
  CommonNavigatorParams,
  'ContentFiltersSettings'
>

export function ContentFiltersSettingsScreen({}: Props) {
  const t = useTheme()
  const {i18n, t: l} = useLingui()
  const {mutedWordsDialogControl} = useGlobalDialogsControlContext()

  const queryClient = useQueryClient()
  const {data: contentFilterPref, isLoading: isContentFilterLoading} =
    useContentFilterPrefQuery()
  const {
    mutateAsync: setContentFilterPref,
    variables: optimisticContentFilterPref,
    isPending: isSavingContentFilter,
    reset: resetContentFilterMutation,
  } = useSetContentFilterPrefMutation()
  const isSavingContentFilterRef = useRef(false)

  const {data: preferences, isLoading: isPreferencesLoading} =
    usePreferencesQuery()
  const {mutateAsync: upsertMutedWords} = useUpsertMutedWordsMutation()
  const {mutateAsync: removeMutedWords} = useRemoveMutedWordsMutation()
  const [pendingPreset, setPendingPreset] = useState<string | null>(null)
  const pendingPresetRef = useRef<string | null>(null)

  const hideUnfollowedSynced = Boolean(
    isSavingContentFilter
      ? (optimisticContentFilterPref?.hideUnfollowedSynced ??
          contentFilterPref?.hideUnfollowedSynced)
      : contentFilterPref?.hideUnfollowedSynced,
  )

  const mutedWords = useMemo(
    () => preferences?.moderationPrefs.mutedWords ?? [],
    [preferences?.moderationPrefs.mutedWords],
  )

  const onToggleHideUnfollowedSynced = async (value: boolean) => {
    if (
      isContentFilterLoading ||
      isSavingContentFilter ||
      isSavingContentFilterRef.current
    ) {
      return
    }

    isSavingContentFilterRef.current = true
    try {
      await setContentFilterPref({hideUnfollowedSynced: value})
    } catch (err) {
      const e = err as Error
      logger.error('Failed to update content filter preference', {message: e})
      resetContentFilterMutation()
      void queryClient.invalidateQueries({
        queryKey: contentFilterPrefQueryKey,
      })
      Toast.show(l`保存设置失败，请重试`, {type: 'error'})
    } finally {
      isSavingContentFilterRef.current = false
    }
  }

  const onTogglePresetWord = async (preset: string) => {
    if (
      isPreferencesLoading ||
      pendingPreset !== null ||
      pendingPresetRef.current !== null
    ) {
      return
    }

    const matchedEntries = mutedWords.filter(
      word => word.value === preset && word.targets.includes('content'),
    )
    const isActive = matchedEntries.length > 0

    pendingPresetRef.current = preset
    setPendingPreset(preset)
    try {
      if (isActive) {
        await removeMutedWords(matchedEntries)
      } else {
        await upsertMutedWords([
          {value: preset, targets: ['content'], actorTarget: 'all'},
        ])
      }
    } catch (err) {
      const e = err as Error
      logger.error('Failed to update preset muted word', {
        preset,
        action: isActive ? 'remove' : 'add',
        message: e,
      })
      Toast.show(l`更新屏蔽词失败，请重试`, {type: 'error'})
    } finally {
      pendingPresetRef.current = null
      setPendingPreset(null)
    }
  }

  return (
    <Layout.Screen testID="contentFiltersSettingsScreen">
      <Layout.Header.Outer>
        <Layout.Header.BackButton />
        <Layout.Header.Content>
          <Layout.Header.TitleText>
            <Trans>信息屏蔽</Trans>
          </Layout.Header.TitleText>
        </Layout.Header.Content>
        <Layout.Header.Slot />
      </Layout.Header.Outer>
      <Layout.Content>
        <SettingsList.Container>
          <Toggle.Item
            type="checkbox"
            name="hide_unfollowed_synced"
            label={l`隐藏未关注账号的同步内容`}
            value={hideUnfollowedSynced}
            disabled={isContentFilterLoading || isSavingContentFilter}
            onChange={value => void onToggleHideUnfollowedSynced(value)}>
            <SettingsList.Item>
              <SettingsList.ItemIcon icon={EyeSlashIcon} />
              <SettingsList.ItemText>
                <Trans>隐藏未关注账号的同步内容</Trans>
              </SettingsList.ItemText>
              <Toggle.Platform />
            </SettingsList.Item>
          </Toggle.Item>
          <SettingsList.Item>
            <Admonition type="info" style={[a.flex_1]}>
              <Trans>
                只隐藏未关注账号的同步内容；已关注的搬运号仍会显示。
              </Trans>
            </Admonition>
          </SettingsList.Item>

          <SettingsList.Divider />

          <SettingsList.PressableItem
            testID="contentFiltersMutedWordsBtn"
            label={l`屏蔽词与标签`}
            onPress={() => mutedWordsDialogControl.open()}>
            <SettingsList.ItemIcon icon={FilterIcon} />
            <SettingsList.ItemText>
              <Trans>屏蔽词与标签</Trans>
            </SettingsList.ItemText>
            {preferences && (
              <SettingsList.BadgeText>
                {i18n.number(mutedWords.length)}
              </SettingsList.BadgeText>
            )}
            <SettingsList.Chevron />
          </SettingsList.PressableItem>

          <SettingsList.Divider />

          <View style={[a.px_xl, a.py_md, a.gap_md]}>
            <View style={[a.gap_xs]}>
              <Text style={[a.text_md, a.font_semi_bold, t.atoms.text]}>
                <Trans>推荐屏蔽词</Trans>
              </Text>
              <Text
                style={[
                  a.text_sm,
                  a.leading_snug,
                  t.atoms.text_contrast_medium,
                ]}>
                <Trans>默认不启用，点选后加入屏蔽词。</Trans>
              </Text>
            </View>
            <View style={[a.flex_row, a.flex_wrap, a.gap_sm]}>
              {PRESET_MUTED_WORDS.map(preset => {
                const isActive = mutedWords.some(
                  word =>
                    word.value === preset && word.targets.includes('content'),
                )
                const isPending = pendingPreset === preset
                const isDisabled =
                  isPreferencesLoading || pendingPreset !== null

                return (
                  <Button
                    key={preset}
                    testID={`presetMutedWord-${preset}`}
                    variant="solid"
                    color={isActive ? 'primary' : 'secondary'}
                    size="small"
                    disabled={isDisabled}
                    accessibilityState={{selected: isActive}}
                    label={
                      isActive
                        ? l`移除屏蔽词 ${preset}`
                        : l`添加屏蔽词 ${preset}`
                    }
                    onPress={() => void onTogglePresetWord(preset)}>
                    <ButtonIcon
                      icon={
                        isPending ? Loader : isActive ? CheckIcon : PlusIcon
                      }
                      position="left"
                    />
                    <ButtonText>{preset}</ButtonText>
                  </Button>
                )
              })}
            </View>
          </View>
        </SettingsList.Container>
      </Layout.Content>
    </Layout.Screen>
  )
}
