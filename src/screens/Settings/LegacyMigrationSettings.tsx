import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {ScrollView, View} from 'react-native'
import {type NativeStackScreenProps} from '@react-navigation/native-stack'
import {useQueryClient} from '@tanstack/react-query'

import {
  type ChallengeResponse,
  createMigrationChallenge,
  formatSuggestedPostLabel,
  isVerificationPendingError,
  type LegacyBinding,
  type LegacyPlatform,
  listLegacyBindings,
  type MigrationAction,
  platformLabel,
  searchShadows,
  type ShadowCandidate,
  type SuggestedPost,
  type SyncMode,
  syncModeLabel,
  updateLegacySyncMode,
  verifyAndApplyMigration,
  type VerifyAndApplyResult,
} from '#/lib/api/legacy-migration'
import {OPEN_CAMPUS_SERVICE} from '#/lib/constants'
import {type CommonNavigatorParams} from '#/lib/routes/types'
import {cleanError} from '#/lib/strings/errors'
import {useSession, useSessionApi} from '#/state/session'
import {ErrorMessage} from '#/view/com/util/error/ErrorMessage'
import {UserAvatar} from '#/view/com/util/UserAvatar'
import * as SettingsList from '#/screens/Settings/components/SettingsList'
import {atoms as a, useTheme, web} from '#/alf'
import {Admonition} from '#/components/Admonition'
import {Button, ButtonIcon, ButtonText} from '#/components/Button'
import {PasswordField} from '#/components/forms/PasswordField'
import {SearchInput} from '#/components/forms/SearchInput'
import * as SegmentedControl from '#/components/forms/SegmentedControl'
import * as TextField from '#/components/forms/TextField'
import {BaseRadio} from '#/components/forms/Toggle'
import {SquareBehindSquare4_Stroke2_Corner0_Rounded as CopyIcon} from '#/components/icons/SquareBehindSquare4'
import * as Layout from '#/components/Layout'
import {Loader} from '#/components/Loader'
import * as Select from '#/components/Select'
import * as Toast from '#/components/Toast'
import {Text} from '#/components/Typography'
import {IS_WEB} from '#/env'
import {CopyButton} from './components/CopyButton'
import * as StepAccordion from './components/StepAccordion'

type Props = NativeStackScreenProps<
  CommonNavigatorParams,
  'LegacyMigrationSettings'
>

type PlatformFilter = 'all' | LegacyPlatform
type MigrationStep = 'account' | 'action' | 'verify'

const STEP_INDEX: Record<MigrationStep, number> = {
  account: 0,
  action: 1,
  verify: 2,
}

/**
 * campus-sync confirms the challenge comment asynchronously. Keep retrying for
 * this long before surfacing the "not synced yet" response as a real error.
 */
const VERIFICATION_POLL_TIMEOUT_MS = 30_000
const VERIFICATION_POLL_INTERVAL_MS = 2_000

function sleep(ms: number) {
  return new Promise<void>(resolve => {
    setTimeout(resolve, ms)
  })
}

const VERIFY_DRAFT_PREFIX = 'legacy-migration:verify:'

type VerifyDraft = {
  challenge: ChallengeResponse
  selectedPostId: string
  selectedShadow: ShadowCandidate | null
  action: MigrationAction
}

function verifyDraftKey(did: string) {
  return `${VERIFY_DRAFT_PREFIX}${did}`
}

function readVerifyDraft(did?: string): VerifyDraft | null {
  if (!IS_WEB || !did) return null
  try {
    const raw = sessionStorage.getItem(verifyDraftKey(did))
    if (!raw) return null
    const draft = JSON.parse(raw) as VerifyDraft
    if (!draft.challenge?.challengeId || !draft.challenge.expiresAt) {
      sessionStorage.removeItem(verifyDraftKey(did))
      return null
    }
    if (new Date(draft.challenge.expiresAt).getTime() <= Date.now()) {
      sessionStorage.removeItem(verifyDraftKey(did))
      return null
    }
    return draft
  } catch {
    return null
  }
}

function writeVerifyDraft(did: string | undefined, draft: VerifyDraft | null) {
  if (!IS_WEB || !did) return
  try {
    if (draft) {
      sessionStorage.setItem(verifyDraftKey(did), JSON.stringify(draft))
    } else {
      sessionStorage.removeItem(verifyDraftKey(did))
    }
  } catch {}
}

function actionLabel(action: MigrationAction): string {
  switch (action) {
    case 'claim_merge':
      return '合并到当前账号'
    case 'claim_separate':
      return '设为独立账号'
    case 'claim_upgrade':
      return '认领并登录'
    case 'opt_out':
      return '下架内容'
  }
}

export function LegacyMigrationSettingsScreen({route, navigation}: Props) {
  const t = useTheme()
  const queryClient = useQueryClient()
  const {currentAccount, hasSession} = useSession()
  const {login} = useSessionApi()

  const serviceUrl = currentAccount?.service || OPEN_CAMPUS_SERVICE
  const accessJwt = currentAccount?.accessJwt

  // Bound accounts (logged-in users)
  const [bindings, setBindings] = useState<LegacyBinding[]>([])
  const [loadingBindings, setLoadingBindings] = useState(false)
  const [updatingBindingKey, setUpdatingBindingKey] = useState<string | null>(
    null,
  )

  // Account selector (scrollable list + filter)
  const initialPlatform = route.params?.platform
  const initialUid = route.params?.externalUid
  const initialDisplayName = route.params?.displayName
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>(
    initialPlatform ?? 'all',
  )
  const [query, setQuery] = useState(initialDisplayName ?? '')
  const [searching, setSearching] = useState(false)
  const [shadows, setShadows] = useState<ShadowCandidate[]>([])
  const [hasLoadedShadows, setHasLoadedShadows] = useState(false)
  const [shadowLoadError, setShadowLoadError] = useState<string | null>(null)
  const searchSeqRef = useRef(0)
  const handledInitialRouteRef = useRef(false)
  const draftHydratedRef = useRef(false)
  const draftSaveReadyRef = useRef(false)
  const restoredDraftRef = useRef<VerifyDraft | null>(null)

  // 3-step sequential flow
  const [activeStep, setActiveStep] = useState<MigrationStep>('account')

  // Selected account & action
  const [selectedShadow, setSelectedShadow] = useState<ShadowCandidate | null>(
    null,
  )
  const [action, setAction] = useState<MigrationAction>(
    hasSession ? 'claim_merge' : 'claim_upgrade',
  )
  const [creatingChallenge, setCreatingChallenge] = useState(false)

  // Verification & credentials
  const [challenge, setChallenge] = useState<ChallengeResponse | null>(null)
  const [selectedPostId, setSelectedPostId] = useState('')
  const [newHandle, setNewHandle] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [newDisplayName, setNewDisplayName] = useState('')
  const [verifying, setVerifying] = useState(false)
  const [waitingForSync, setWaitingForSync] = useState(false)
  const [verifyError, setVerifyError] = useState<string | null>(null)
  const [errorField, setErrorField] = useState<'none' | 'handle' | 'password'>(
    'none',
  )

  const refreshBindings = useCallback(async () => {
    if (!hasSession || !accessJwt) {
      setBindings([])
      return
    }
    setLoadingBindings(true)
    try {
      const list = await listLegacyBindings(serviceUrl, accessJwt)
      setBindings(list)
    } catch (err) {
      Toast.show(cleanError(err) || '加载已关联账号失败', {
        type: 'error',
      })
    } finally {
      setLoadingBindings(false)
    }
  }, [hasSession, accessJwt, serviceUrl])

  useEffect(() => {
    void refreshBindings()
  }, [refreshBindings])

  useEffect(() => {
    if (restoredDraftRef.current) return
    setAction(hasSession ? 'claim_merge' : 'claim_upgrade')
  }, [hasSession])

  const fetchShadowList = useCallback(
    async (qText: string, filter: PlatformFilter, autoSelectUid?: string) => {
      const seq = ++searchSeqRef.current
      setSearching(true)
      setShadowLoadError(null)
      try {
        const res = await searchShadows(serviceUrl, {
          q: qText.trim() || undefined,
          platform: filter === 'all' ? undefined : filter,
          limit: 50,
        })
        if (seq !== searchSeqRef.current) return
        setShadows(res)
        setHasLoadedShadows(true)
        if (autoSelectUid) {
          const exact = res.find(
            s =>
              s.externalUid === autoSelectUid &&
              (filter === 'all' || s.platform === filter),
          )
          if (exact) {
            setSelectedShadow(exact)
            const firstPost = exact.samplePosts?.[0]?.postId ?? ''
            setSelectedPostId(firstPost)
            setActiveStep('action')
          }
        }
      } catch (err) {
        if (seq !== searchSeqRef.current) return
        setShadowLoadError(cleanError(err) || '加载账号列表失败')
      } finally {
        if (seq === searchSeqRef.current) {
          setSearching(false)
        }
      }
    },
    [serviceUrl],
  )

  // Initial load & debounced search/filter updates
  useEffect(() => {
    if (initialUid && !handledInitialRouteRef.current) {
      handledInitialRouteRef.current = true
      void fetchShadowList(initialUid, initialPlatform ?? 'all', initialUid)
      return
    }

    const timer = setTimeout(() => {
      void fetchShadowList(query, platformFilter)
    }, 200)
    return () => clearTimeout(timer)
  }, [query, platformFilter, initialUid, initialPlatform, fetchShadowList])

  const selectablePosts: SuggestedPost[] = useMemo(() => {
    if (challenge?.suggestedPosts && challenge.suggestedPosts.length > 0) {
      return challenge.suggestedPosts
    }
    if (selectedShadow?.samplePosts && selectedShadow.samplePosts.length > 0) {
      return selectedShadow.samplePosts
    }
    return []
  }, [challenge, selectedShadow])

  const postOptions = useMemo(
    () =>
      selectablePosts.map(post => ({
        value: post.postId,
        label: formatSuggestedPostLabel(post),
      })),
    [selectablePosts],
  )

  const effectivePostId = useMemo(() => {
    if (postOptions.some(o => o.value === selectedPostId)) {
      return selectedPostId
    }
    return postOptions[0]?.value ?? ''
  }, [postOptions, selectedPostId])

  // A browser tab may reload while the user switches to the campus app to post
  // the verification comment. Restore the pending challenge so they do not have
  // to generate a new code and comment again.
  useEffect(() => {
    if (draftHydratedRef.current) return
    if (!currentAccount?.did) return
    draftHydratedRef.current = true
    const draft = readVerifyDraft(currentAccount.did)
    if (!draft) return
    restoredDraftRef.current = draft
    setChallenge(draft.challenge)
    setSelectedShadow(draft.selectedShadow)
    setSelectedPostId(draft.selectedPostId)
    setAction(draft.action)
    setActiveStep('verify')
    Toast.show('已恢复上次的验证口令', {type: 'info'})
  }, [currentAccount?.did])

  useEffect(() => {
    // Skip the first run so the restore effect above can read the draft before
    // an empty challenge clears it.
    if (!draftSaveReadyRef.current) {
      draftSaveReadyRef.current = true
      return
    }
    const did = currentAccount?.did
    if (!did) return
    if (!challenge || activeStep !== 'verify') {
      writeVerifyDraft(did, null)
      return
    }
    writeVerifyDraft(did, {
      challenge,
      selectedPostId: effectivePostId,
      selectedShadow,
      action,
    })
  }, [
    currentAccount?.did,
    challenge,
    activeStep,
    effectivePostId,
    selectedShadow,
    action,
  ])

  const clearVerifyStepState = useCallback(
    (shadow?: ShadowCandidate | null) => {
      setChallenge(null)
      setSelectedPostId(shadow?.samplePosts?.[0]?.postId ?? '')
      setNewHandle('')
      setNewPassword('')
      setNewEmail('')
      setNewDisplayName('')
      setVerifyError(null)
      setWaitingForSync(false)
      setErrorField('none')
    },
    [],
  )

  const handleStepRollback = (next: string) => {
    if (next !== 'account' && next !== 'action' && next !== 'verify') return
    // Clicking a step header may only roll back to an earlier step and discards all subsequent state.
    if (STEP_INDEX[next] >= STEP_INDEX[activeStep]) return

    if (next === 'account') {
      setAction(hasSession ? 'claim_merge' : 'claim_upgrade')
      clearVerifyStepState(selectedShadow)
      setActiveStep('account')
    } else if (next === 'action') {
      clearVerifyStepState(selectedShadow)
      setActiveStep('action')
    }
  }

  const handleSelectAction = (next: MigrationAction) => {
    setAction(next)
    clearVerifyStepState(selectedShadow)
  }

  const handleSelectShadow = (item: ShadowCandidate) => {
    const isSame =
      selectedShadow?.platform === item.platform &&
      selectedShadow?.externalUid === item.externalUid
    setSelectedShadow(item)
    if (!isSame) {
      setAction(hasSession ? 'claim_merge' : 'claim_upgrade')
      clearVerifyStepState(item)
    }
  }

  const handleCreateChallenge = async () => {
    if (!selectedShadow) return
    setCreatingChallenge(true)
    setVerifyError(null)
    setErrorField('none')
    try {
      const ch = await createMigrationChallenge(serviceUrl, accessJwt, {
        platform: selectedShadow.platform,
        externalUid: selectedShadow.externalUid,
        action,
        targetPostId: effectivePostId || undefined,
      })
      setChallenge(ch)
      const nextPosts = ch.suggestedPosts ?? selectedShadow.samplePosts ?? []
      if (
        !nextPosts.some(p => p.postId === selectedPostId) &&
        nextPosts.length > 0
      ) {
        setSelectedPostId(nextPosts[0].postId)
      }
      setActiveStep('verify')
      Toast.show('验证口令已生成', {type: 'success'})
    } catch (err) {
      Toast.show(cleanError(err) || '获取验证口令失败', {type: 'error'})
    } finally {
      setCreatingChallenge(false)
    }
  }

  const handleVerifyAndApply = async () => {
    if (!challenge) return
    if (!effectivePostId) {
      setVerifyError('请先选择一篇验证帖文')
      return
    }
    const needsCredentials =
      challenge.action === 'claim_upgrade' ||
      challenge.action === 'claim_separate'
    if (needsCredentials) {
      if (!newHandle.trim()) {
        setErrorField('handle')
        setVerifyError('请输入用户名')
        return
      }
      if (newPassword.length < 8) {
        setErrorField('password')
        setVerifyError('密码至少需要 8 位')
        return
      }
    }

    setVerifying(true)
    setVerifyError(null)
    setWaitingForSync(false)
    setErrorField('none')
    try {
      const startedAt = Date.now()
      let res: VerifyAndApplyResult
      for (;;) {
        try {
          res = await verifyAndApplyMigration(serviceUrl, accessJwt, {
            challengeId: challenge.challengeId,
            postId: effectivePostId,
            handle: needsCredentials ? newHandle.trim() : undefined,
            password: needsCredentials ? newPassword : undefined,
            email:
              needsCredentials && newEmail.trim() ? newEmail.trim() : undefined,
            displayName:
              needsCredentials && newDisplayName.trim()
                ? newDisplayName.trim()
                : undefined,
          })
          break
        } catch (err) {
          if (!isVerificationPendingError(err)) throw err
          const elapsed = Date.now() - startedAt
          if (elapsed >= VERIFICATION_POLL_TIMEOUT_MS) throw err
          setWaitingForSync(true)
          await sleep(
            Math.min(
              VERIFICATION_POLL_INTERVAL_MS,
              VERIFICATION_POLL_TIMEOUT_MS - elapsed,
            ),
          )
        }
      }
      setWaitingForSync(false)

      if (res.action === 'claim_merge') {
        const moved = res.postsMoved ?? 0
        Toast.show(`已将 ${moved} 篇帖文合并到当前账号`, {type: 'success'})
        clearVerifyStepState(null)
        setAction(hasSession ? 'claim_merge' : 'claim_upgrade')
        setSelectedShadow(null)
        setActiveStep('account')
        setShadows(prev =>
          prev.filter(
            s =>
              !(
                s.platform === challenge.platform &&
                s.externalUid === challenge.externalUid
              ),
          ),
        )
        await Promise.all([refreshBindings(), queryClient.invalidateQueries()])
      } else if (
        res.action === 'claim_upgrade' ||
        res.action === 'claim_separate'
      ) {
        const claimedHandle = res.handle || newHandle.trim()
        try {
          await login(
            {
              service: serviceUrl,
              identifier: claimedHandle,
              password: newPassword,
            },
            'LoginForm',
          )
          Toast.show(
            res.action === 'claim_upgrade' ? '认领成功' : '独立账号已创建',
            {type: 'success'},
          )
          navigation.navigate('Profile', {name: claimedHandle})
          return
        } catch {
          Toast.show(`认领成功，请使用 @${claimedHandle} 登录`, {
            type: 'success',
          })
        }
        clearVerifyStepState(null)
        setAction(hasSession ? 'claim_merge' : 'claim_upgrade')
        setSelectedShadow(null)
        setActiveStep('account')
      } else if (res.action === 'opt_out') {
        const removed = res.removedPosts ?? 0
        Toast.show(`已下架 ${removed} 篇内容并停止同步`, {type: 'success'})
        clearVerifyStepState(null)
        setAction(hasSession ? 'claim_merge' : 'claim_upgrade')
        setSelectedShadow(null)
        setActiveStep('account')
        setShadows(prev =>
          prev.filter(
            s =>
              !(
                s.platform === challenge.platform &&
                s.externalUid === challenge.externalUid
              ),
          ),
        )
      }
    } catch (err) {
      setVerifyError(cleanError(err) || '验证失败，请重试')
    } finally {
      setWaitingForSync(false)
      setVerifying(false)
    }
  }

  const handleUpdateBinding = async (
    binding: LegacyBinding,
    patch: {syncMode?: SyncMode; showHeritageBadge?: boolean},
  ) => {
    if (!accessJwt) return
    const key = `${binding.platform}:${binding.externalUid}`
    setUpdatingBindingKey(key)
    try {
      await updateLegacySyncMode(serviceUrl, accessJwt, {
        platform: binding.platform,
        externalUid: binding.externalUid,
        ...patch,
      })
      Toast.show('设置已保存', {type: 'success'})
      await Promise.all([refreshBindings(), queryClient.invalidateQueries()])
    } catch (err) {
      Toast.show(cleanError(err) || '更新失败', {
        type: 'error',
      })
    } finally {
      setUpdatingBindingKey(null)
    }
  }

  const needsCredentials =
    action === 'claim_upgrade' || action === 'claim_separate'

  const verifyButtonLabel = waitingForSync
    ? '等待同步确认…'
    : action === 'opt_out'
      ? '验证并下架'
      : '验证并完成'

  return (
    <Layout.Screen>
      <Layout.Header.Outer>
        <Layout.Header.BackButton />
        <Layout.Header.Content>
          <Layout.Header.TitleText>关联账号</Layout.Header.TitleText>
        </Layout.Header.Content>
        <Layout.Header.Slot />
      </Layout.Header.Outer>

      <Layout.Content>
        <SettingsList.Container>
          <View style={[a.px_xl, a.pb_md]}>
            <Text
              style={[a.text_md, a.leading_snug, t.atoms.text_contrast_medium]}>
              {hasSession
                ? '关联你在哆啦校圈或校园喵的账号，合并历史帖文或管理同步设置。'
                : '认领你在哆啦校圈或校园喵的账号，或申请下架已同步的内容。'}
            </Text>
          </View>

          {/* Connected accounts */}
          {hasSession && (
            <>
              <SettingsList.Group iconInset={false}>
                <SettingsList.ItemText style={[a.font_semi_bold]}>
                  已关联账号
                </SettingsList.ItemText>
                <View style={[a.w_full, a.gap_sm]}>
                  {loadingBindings ? (
                    <View style={[a.py_md, a.align_center]}>
                      <Loader size="sm" />
                    </View>
                  ) : bindings.length === 0 ? (
                    <Text style={[a.text_sm, t.atoms.text_contrast_medium]}>
                      暂未关联其他平台账号。
                    </Text>
                  ) : (
                    <View
                      style={[
                        a.w_full,
                        a.rounded_md,
                        a.border,
                        t.atoms.border_contrast_low,
                        a.overflow_hidden,
                      ]}>
                      {bindings.map((b, idx) => {
                        const key = `${b.platform}:${b.externalUid}`
                        const busy = updatingBindingKey === key
                        const title =
                          b.lastExternalNickname || platformLabel(b.platform)
                        return (
                          <View
                            key={key}
                            style={[
                              a.p_md,
                              a.gap_sm,
                              t.atoms.bg,
                              idx > 0 && [
                                a.border_t,
                                t.atoms.border_contrast_low,
                              ],
                            ]}>
                            <View
                              style={[
                                a.flex_row,
                                a.align_center,
                                a.justify_between,
                                a.gap_sm,
                              ]}>
                              <View
                                style={[
                                  a.flex_row,
                                  a.align_center,
                                  a.gap_sm,
                                  a.flex_1,
                                ]}>
                                <UserAvatar
                                  size={36}
                                  avatar={b.avatar}
                                  type="user"
                                />
                                <View style={[a.flex_1]}>
                                  <Text
                                    style={[a.font_semi_bold, a.text_md]}
                                    numberOfLines={1}>
                                    {title}
                                  </Text>
                                  <Text
                                    style={[
                                      a.text_xs,
                                      t.atoms.text_contrast_medium,
                                    ]}
                                    numberOfLines={1}>
                                    {platformLabel(b.platform)} ·{' '}
                                    {syncModeLabel(b.syncMode)}
                                  </Text>
                                </View>
                              </View>
                            </View>

                            <View style={[a.flex_row, a.flex_wrap, a.gap_xs]}>
                              {(
                                [
                                  ['mirror_to_owner', '同步'],
                                  ['paused', '暂停'],
                                  ['opt_out', '停用'],
                                ] as const
                              ).map(([mode, label]) => (
                                <Button
                                  key={mode}
                                  label={label}
                                  size="tiny"
                                  color={
                                    b.syncMode === mode
                                      ? 'primary'
                                      : 'secondary'
                                  }
                                  disabled={busy}
                                  onPress={() =>
                                    void handleUpdateBinding(b, {
                                      syncMode: mode,
                                    })
                                  }>
                                  <ButtonText>{label}</ButtonText>
                                </Button>
                              ))}
                              <Button
                                label={
                                  b.showHeritageBadge ? '隐藏徽章' : '显示徽章'
                                }
                                size="tiny"
                                color={
                                  b.showHeritageBadge
                                    ? 'primary_subtle'
                                    : 'secondary'
                                }
                                disabled={busy}
                                onPress={() =>
                                  void handleUpdateBinding(b, {
                                    showHeritageBadge: !b.showHeritageBadge,
                                  })
                                }>
                                <ButtonText>
                                  {b.showHeritageBadge
                                    ? '徽章：显示'
                                    : '徽章：隐藏'}
                                </ButtonText>
                              </Button>
                            </View>
                          </View>
                        )
                      })}
                    </View>
                  )}
                </View>
              </SettingsList.Group>
              <SettingsList.Divider />
            </>
          )}

          {/* 3-step sequential flow */}
          <SettingsList.Group iconInset={false}>
            <SettingsList.ItemText style={[a.font_semi_bold]}>
              {hasSession ? '关联新账号' : '认领账号'}
            </SettingsList.ItemText>
            <View style={[a.w_full]}>
              <StepAccordion.Root
                value={activeStep}
                onValueChange={handleStepRollback}>
                {/* Step 1: Select account */}
                <StepAccordion.Item
                  value="account"
                  stepNumber={1}
                  title="选择账号"
                  summary={
                    activeStep !== 'account' && selectedShadow
                      ? `${selectedShadow.displayName} · ${platformLabel(selectedShadow.platform)}`
                      : undefined
                  }
                  completed={activeStep !== 'account'}
                  showDivider={false}>
                  <View style={[a.w_full, a.gap_sm]}>
                    <SegmentedControl.Root
                      label="筛选平台"
                      type="tabs"
                      size="small"
                      value={platformFilter}
                      onChange={val => setPlatformFilter(val)}>
                      <SegmentedControl.Item value="all" label="全部">
                        <SegmentedControl.ItemText>
                          全部
                        </SegmentedControl.ItemText>
                      </SegmentedControl.Item>
                      <SegmentedControl.Item value="dlxy" label="哆啦校圈">
                        <SegmentedControl.ItemText>
                          哆啦校圈
                        </SegmentedControl.ItemText>
                      </SegmentedControl.Item>
                      <SegmentedControl.Item value="xym" label="校园喵">
                        <SegmentedControl.ItemText>
                          校园喵
                        </SegmentedControl.ItemText>
                      </SegmentedControl.Item>
                    </SegmentedControl.Root>

                    <SearchInput
                      label="搜索昵称或帖文内容"
                      placeholder="搜索昵称或帖文内容"
                      value={query}
                      onChangeText={setQuery}
                      onClearText={() => setQuery('')}
                      onSubmitEditing={() =>
                        void fetchShadowList(query, platformFilter)
                      }
                    />

                    <View
                      style={[
                        a.w_full,
                        a.rounded_md,
                        a.border,
                        t.atoms.border_contrast_low,
                        t.atoms.bg,
                        a.overflow_hidden,
                      ]}>
                      {shadowLoadError ? (
                        <ErrorMessage
                          message={shadowLoadError}
                          onPressTryAgain={() =>
                            void fetchShadowList(query, platformFilter)
                          }
                        />
                      ) : searching && shadows.length === 0 ? (
                        <View
                          style={[a.py_2xl, a.align_center, a.justify_center]}>
                          <Loader size="md" />
                        </View>
                      ) : shadows.length === 0 && hasLoadedShadows ? (
                        <View style={[a.py_2xl, a.px_lg, a.align_center]}>
                          <Text
                            style={[
                              a.text_sm,
                              t.atoms.text_contrast_medium,
                              a.text_center,
                            ]}>
                            未找到可关联的账号
                          </Text>
                        </View>
                      ) : (
                        <ScrollView
                          style={[{maxHeight: 240}]}
                          nestedScrollEnabled
                          showsVerticalScrollIndicator
                          keyboardShouldPersistTaps="handled">
                          {shadows.map((item, idx) => {
                            const isSelected =
                              selectedShadow?.platform === item.platform &&
                              selectedShadow?.externalUid === item.externalUid
                            const statsText =
                              item.followersCount > 0
                                ? `${platformLabel(item.platform)} · ${item.postsCount} 篇帖文 · ${item.followersCount} 位粉丝`
                                : `${platformLabel(item.platform)} · ${item.postsCount} 篇帖文`
                            return (
                              <AccountListRow
                                key={`${item.platform}:${item.externalUid}`}
                                item={item}
                                statsText={statsText}
                                selected={isSelected}
                                showDivider={idx > 0}
                                onPress={() => handleSelectShadow(item)}
                              />
                            )
                          })}
                        </ScrollView>
                      )}
                    </View>

                    <Button
                      label="下一步"
                      color="primary"
                      size="large"
                      disabled={!selectedShadow}
                      onPress={() => setActiveStep('action')}>
                      <ButtonText>下一步</ButtonText>
                    </Button>
                  </View>
                </StepAccordion.Item>

                {/* Step 2: Choose action */}
                <StepAccordion.Item
                  value="action"
                  stepNumber={2}
                  title="处理方式"
                  summary={
                    activeStep === 'verify' ? actionLabel(action) : undefined
                  }
                  completed={activeStep === 'verify'}
                  disabled={STEP_INDEX[activeStep] < STEP_INDEX.action}
                  showDivider>
                  <View style={[a.w_full, a.gap_md]}>
                    <View
                      style={[
                        a.w_full,
                        a.rounded_md,
                        a.border,
                        t.atoms.border_contrast_low,
                        a.overflow_hidden,
                      ]}>
                      {hasSession ? (
                        <>
                          <ActionRadioRow
                            selected={action === 'claim_merge'}
                            title="合并到当前账号"
                            desc={`将帖文和粉丝合并到 @${currentAccount?.handle}`}
                            showDivider={false}
                            onPress={() => handleSelectAction('claim_merge')}
                          />
                          <ActionRadioRow
                            selected={action === 'claim_separate'}
                            title="设为独立账号"
                            desc="创建独立账号，保留原有内容"
                            showDivider
                            onPress={() => handleSelectAction('claim_separate')}
                          />
                        </>
                      ) : (
                        <ActionRadioRow
                          selected={action === 'claim_upgrade'}
                          title="认领并登录"
                          desc="设置用户名和密码，继承原有内容"
                          showDivider={false}
                          onPress={() => handleSelectAction('claim_upgrade')}
                        />
                      )}
                      <ActionRadioRow
                        selected={action === 'opt_out'}
                        title="下架内容"
                        desc="删除已同步帖文并停止同步"
                        showDivider
                        onPress={() => handleSelectAction('opt_out')}
                      />
                    </View>

                    <Button
                      label="获取验证口令"
                      color="primary"
                      size="large"
                      disabled={creatingChallenge}
                      onPress={() => void handleCreateChallenge()}>
                      {creatingChallenge && <ButtonIcon icon={Loader} />}
                      <ButtonText>获取验证口令</ButtonText>
                    </Button>
                  </View>
                </StepAccordion.Item>

                {/* Step 3: Verify identity */}
                <StepAccordion.Item
                  value="verify"
                  stepNumber={3}
                  title="验证身份"
                  disabled={STEP_INDEX[activeStep] < STEP_INDEX.verify}
                  showDivider>
                  {challenge && (
                    <View style={[a.w_full, a.gap_md]}>
                      {/* Challenge code */}
                      <View style={[a.gap_xs]}>
                        <View
                          style={[
                            a.flex_row,
                            a.align_center,
                            a.justify_between,
                            a.gap_sm,
                          ]}>
                          <Text
                            style={[
                              a.text_sm,
                              a.font_medium,
                              t.atoms.text_contrast_medium,
                            ]}>
                            验证口令（15 分钟内有效）
                          </Text>
                          <Button
                            label="重新获取口令"
                            size="tiny"
                            variant="ghost"
                            color="primary"
                            disabled={creatingChallenge}
                            onPress={() => void handleCreateChallenge()}>
                            <ButtonText>重新获取</ButtonText>
                          </Button>
                        </View>
                        <CopyButton
                          value={challenge.challengeCode}
                          label="复制验证口令"
                          size="large"
                          shape="rectangular"
                          color="secondary"
                          style={[
                            a.px_md,
                            a.border,
                            t.atoms.border_contrast_low,
                            t.atoms.bg_contrast_25,
                          ]}>
                          <Text
                            style={[a.text_lg, a.font_bold, a.flex_1]}
                            selectable>
                            {challenge.challengeCode}
                          </Text>
                          <ButtonIcon icon={CopyIcon} />
                        </CopyButton>
                      </View>

                      {/* Post dropdown selector (no custom input, no IDs) */}
                      <View style={[a.gap_xs]}>
                        <TextField.LabelText>验证帖文</TextField.LabelText>
                        {postOptions.length > 0 ? (
                          <Select.Root
                            value={effectivePostId}
                            onValueChange={val => {
                              setSelectedPostId(val)
                              setVerifyError(null)
                            }}>
                            <Select.Trigger label="选择验证帖文">
                              {({props}) => (
                                <Button
                                  {...props}
                                  label={props.accessibilityLabel}
                                  color="secondary"
                                  variant="solid"
                                  size="large"
                                  shape="rectangular"
                                  style={[
                                    a.w_full,
                                    a.justify_between,
                                    a.px_md,
                                    a.border,
                                    t.atoms.border_contrast_low,
                                  ]}>
                                  <View style={[a.flex_1, a.pr_sm]}>
                                    <Select.ValueText
                                      placeholder="请选择一篇帖文"
                                      style={[
                                        t.atoms.text,
                                        a.text_sm,
                                        a.text_left,
                                      ]}
                                    />
                                  </View>
                                  <Select.Icon />
                                </Button>
                              )}
                            </Select.Trigger>
                            <Select.Content
                              label="选择验证帖文"
                              items={postOptions}
                              renderItem={({label, value}) => (
                                <Select.Item
                                  value={value}
                                  label={label}
                                  style={web([a.pointer])}>
                                  <Select.ItemIndicator />
                                  <Select.ItemText>{label}</Select.ItemText>
                                </Select.Item>
                              )}
                            />
                          </Select.Root>
                        ) : (
                          <Text
                            style={[a.text_sm, t.atoms.text_contrast_medium]}>
                            暂无可用于验证的帖文，请稍后再试。
                          </Text>
                        )}
                        <Text
                          style={[
                            a.text_xs,
                            a.leading_snug,
                            t.atoms.text_contrast_medium,
                          ]}>
                          在「{platformLabel(challenge.platform)}
                          」打开所选帖文，用本人账号评论上方口令（勿匿名），完成后点击验证。
                        </Text>
                      </View>

                      {/* Credentials when upgrading or creating separate account */}
                      {needsCredentials && (
                        <View style={[a.gap_sm, a.pt_xs]}>
                          <View>
                            <TextField.LabelText>用户名</TextField.LabelText>
                            <TextField.Root isInvalid={errorField === 'handle'}>
                              <TextField.Input
                                label="用户名"
                                placeholder="例如：alice"
                                value={newHandle}
                                onChangeText={val => {
                                  setNewHandle(val)
                                  if (errorField === 'handle')
                                    setErrorField('none')
                                  setVerifyError(null)
                                }}
                                autoCapitalize="none"
                                autoCorrect={false}
                              />
                            </TextField.Root>
                          </View>

                          <View>
                            <TextField.LabelText>密码</TextField.LabelText>
                            <PasswordField
                              label="密码"
                              isInvalid={errorField === 'password'}
                              value={newPassword}
                              onChangeText={val => {
                                setNewPassword(val)
                                if (errorField === 'password')
                                  setErrorField('none')
                                setVerifyError(null)
                              }}
                              placeholder="至少 8 位"
                            />
                          </View>

                          <View>
                            <TextField.LabelText>
                              昵称（选填）
                            </TextField.LabelText>
                            <TextField.Root>
                              <TextField.Input
                                label="昵称"
                                placeholder={
                                  selectedShadow?.displayName ||
                                  '留空则保留原昵称'
                                }
                                value={newDisplayName}
                                onChangeText={setNewDisplayName}
                              />
                            </TextField.Root>
                          </View>

                          <View>
                            <TextField.LabelText>
                              邮箱（选填）
                            </TextField.LabelText>
                            <TextField.Root>
                              <TextField.Input
                                label="邮箱"
                                placeholder="用于找回账号"
                                value={newEmail}
                                onChangeText={setNewEmail}
                                autoCapitalize="none"
                                keyboardType="email-address"
                              />
                            </TextField.Root>
                          </View>
                        </View>
                      )}

                      {waitingForSync && !verifyError && (
                        <Admonition type="info">
                          {
                            '请求已提交，正在等待 campus-sync 同步确认（最多 30 秒）…'
                          }
                        </Admonition>
                      )}

                      {verifyError && (
                        <Admonition type="error">{verifyError}</Admonition>
                      )}

                      <Button
                        label={verifyButtonLabel}
                        color={action === 'opt_out' ? 'negative' : 'primary'}
                        size="large"
                        disabled={verifying || !effectivePostId}
                        onPress={() => void handleVerifyAndApply()}>
                        {verifying && <ButtonIcon icon={Loader} />}
                        <ButtonText>{verifyButtonLabel}</ButtonText>
                      </Button>
                    </View>
                  )}
                </StepAccordion.Item>
              </StepAccordion.Root>
            </View>
          </SettingsList.Group>
        </SettingsList.Container>
      </Layout.Content>
    </Layout.Screen>
  )
}

function AccountListRow({
  item,
  statsText,
  selected,
  showDivider,
  onPress,
}: {
  item: ShadowCandidate
  statsText: string
  selected: boolean
  showDivider: boolean
  onPress: () => void
}) {
  const t = useTheme()
  return (
    <Button
      label={`${item.displayName}，${statsText}`}
      role="radio"
      accessibilityState={{checked: selected}}
      onPress={onPress}
      style={[a.w_full]}>
      {({hovered, pressed, focused}) => (
        <View
          style={[
            a.w_full,
            a.flex_row,
            a.align_center,
            a.justify_between,
            a.px_md,
            a.py_sm,
            a.gap_sm,
            {minHeight: 56},
            showDivider && [a.border_t, t.atoms.border_contrast_low],
            selected || hovered || pressed
              ? t.atoms.bg_contrast_25
              : t.atoms.bg,
          ]}>
          <View style={[a.flex_row, a.align_center, a.gap_sm, a.flex_1]}>
            <UserAvatar size={36} avatar={item.avatar} type="user" />
            <View style={[a.flex_1]}>
              <Text
                style={[a.text_md, selected ? a.font_semi_bold : a.font_medium]}
                numberOfLines={1}>
                {item.displayName}
              </Text>
              <Text
                style={[a.text_xs, t.atoms.text_contrast_medium]}
                numberOfLines={1}>
                {statsText}
              </Text>
            </View>
          </View>
          <BaseRadio
            selected={selected}
            hovered={hovered}
            focused={focused}
            disabled={false}
            isInvalid={false}
          />
        </View>
      )}
    </Button>
  )
}

function ActionRadioRow({
  selected,
  title,
  desc,
  showDivider,
  onPress,
}: {
  selected: boolean
  title: string
  desc: string
  showDivider: boolean
  onPress: () => void
}) {
  const t = useTheme()
  return (
    <Button
      label={title}
      role="radio"
      accessibilityState={{checked: selected}}
      onPress={onPress}
      style={[a.w_full]}>
      {({hovered, pressed, focused}) => (
        <View
          style={[
            a.w_full,
            a.flex_row,
            a.align_center,
            a.px_md,
            a.py_md,
            a.gap_md,
            showDivider && [a.border_t, t.atoms.border_contrast_low],
            selected || hovered || pressed
              ? t.atoms.bg_contrast_25
              : t.atoms.bg,
          ]}>
          <BaseRadio
            selected={selected}
            hovered={hovered}
            focused={focused}
            disabled={false}
            isInvalid={false}
          />
          <View style={[a.flex_1, a.gap_2xs]}>
            <Text
              style={[a.text_md, selected ? a.font_semi_bold : a.font_medium]}>
              {title}
            </Text>
            <Text style={[a.text_xs, t.atoms.text_contrast_medium]}>
              {desc}
            </Text>
          </View>
        </View>
      )}
    </Button>
  )
}
