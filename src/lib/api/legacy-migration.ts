import {OPEN_CAMPUS_SERVICE} from '#/lib/constants'
import {type com} from '#/lexicons'

export type LegacyPlatform = 'dlxy' | 'xym'
export type MigrationAction =
  'claim_upgrade' | 'claim_merge' | 'claim_separate' | 'opt_out'
export type SyncMode = 'mirror_to_owner' | 'paused' | 'opt_out'

export interface SuggestedPost {
  postId: string
  preview: string
  authorName: string
  createdAt: string
  isOwnPost: boolean
}

export interface ShadowCandidate {
  platform: LegacyPlatform
  externalUid: string
  shadowDid: string
  handle: string
  displayName: string
  avatar?: string
  postsCount: number
  followersCount: number
  samplePostIds: string[]
  samplePosts?: SuggestedPost[]
}

export interface LegacyBinding {
  platform: LegacyPlatform
  externalUid: string
  shadowDid: string
  claimStatus: string
  syncMode: SyncMode
  showHeritageBadge: boolean
  lastExternalNickname?: string | null
  avatar?: string | null
  claimedAt?: string | null
}

export interface ChallengeResponse {
  challengeId: string
  challengeCode: string
  platform: LegacyPlatform
  externalUid: string
  action: MigrationAction
  suggestedPostIds: string[]
  suggestedPosts?: SuggestedPost[]
  expiresAt: string
  instructions: string
}

export interface VerifyAndApplyResult {
  ok: boolean
  action: MigrationAction
  did?: string
  handle?: string
  primaryDid?: string
  mergedShadowDid?: string
  postsMoved?: number
  removedPosts?: number
  inherited?: {
    postsCount: number
    followersCount: number
    unreadNotifications: number
  }
  totals?: {
    postsCount: number
    followersCount: number
    unreadNotifications: number
  }
}

export interface ShadowProfileHint {
  platform: LegacyPlatform
  externalUid: string
  shadowDid: string
  displayName: string
}

export function platformLabel(platform: LegacyPlatform): string {
  return platform === 'dlxy' ? '哆啦校圈' : '校园喵'
}

export function syncModeLabel(mode: SyncMode): string {
  switch (mode) {
    case 'mirror_to_owner':
      return '同步中'
    case 'paused':
      return '已暂停'
    case 'opt_out':
      return '已停用'
  }
}

function formatShortPostTime(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  if (d.getFullYear() !== now.getFullYear()) {
    return `${d.getFullYear()}-${md}`
  }
  return `${md} ${hm}`
}

export function formatSuggestedPostLabel(post: SuggestedPost): string {
  const parts = [post.preview]
  if (!post.isOwnPost && post.authorName) {
    parts.push(post.authorName)
  }
  const timeLabel = formatShortPostTime(post.createdAt)
  if (timeLabel) {
    parts.push(timeLabel)
  }
  return parts.join(' · ')
}

/**
 * Detect whether a profile view represents an unclaimed `dlxy` or `xym` shadow
 * account so we can offer a 1-tap claim/link/opt-out banner on its profile.
 */
export function extractShadowHintFromProfile(
  profile?: {
    did: string
    handle?: string
    displayName?: string
    labels?: com.atproto.label.defs.Label[]
  } | null,
): ShadowProfileHint | null {
  if (!profile) return null
  const labels = profile.labels ?? []
  const hasMirrorDlxy = labels.some(l => l.val === 'mirror-dlxy')
  const hasMirrorXym = labels.some(l => l.val === 'mirror-xym')
  const hasMigrated = labels.some(
    l => l.val === 'migrated-dlxy' || l.val === 'migrated-xym',
  )
  if (hasMigrated) return null

  const match = /^u(\d+)\.(dlxy|xym)\./i.exec(profile.handle || '')
  if (!match && !hasMirrorDlxy && !hasMirrorXym) {
    return null
  }
  if (!match) return null

  const externalUid = match[1]
  const platform = match[2].toLowerCase() as LegacyPlatform
  return {
    platform,
    externalUid,
    shadowDid: profile.did,
    displayName: profile.displayName || profile.handle || '',
  }
}

function normalizeBaseUrl(serviceUrl?: string): string {
  const raw = serviceUrl || String(OPEN_CAMPUS_SERVICE)
  return raw.replace(/\/+$/, '')
}

/**
 * Error raised by the legacy migration XRPC calls. `code` mirrors the ATProto
 * error name from the response envelope when the server provides one.
 */
export class LegacyMigrationError extends Error {
  code?: string

  constructor(message: string, code?: string) {
    super(message)
    this.name = 'LegacyMigrationError'
    this.code = code
  }
}

/**
 * campus-sync records the challenge comment asynchronously, so a verification
 * attempt can legitimately arrive before the proof does. Callers should poll
 * again instead of surfacing this as a failure.
 */
export function isVerificationPendingError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as {code?: unknown}).code === 'VerificationPending'
  )
}

async function xrpcFetch<T>(
  baseUrl: string,
  path: string,
  options: {
    method?: 'GET' | 'POST'
    accessJwt?: string
    body?: Record<string, unknown>
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {}
  if (options.accessJwt) {
    headers.Authorization = `Bearer ${options.accessJwt}`
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  const res = await fetch(`${normalizeBaseUrl(baseUrl)}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
  const text = await res.text()
  let parsed: Record<string, unknown> = {}
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>
    } catch {
      parsed = {message: text}
    }
  }
  if (!res.ok) {
    const msg =
      typeof parsed.message === 'string' && parsed.message.trim()
        ? parsed.message
        : `请求失败 (${res.status})`
    const code =
      typeof parsed.error === 'string' && parsed.error.trim()
        ? parsed.error
        : undefined
    throw new LegacyMigrationError(msg, code)
  }
  return parsed as unknown as T
}

export async function searchShadows(
  serviceUrl: string | undefined,
  params: {q?: string; platform?: LegacyPlatform; limit?: number} = {},
): Promise<ShadowCandidate[]> {
  const qs = new URLSearchParams()
  const trimmed = params.q?.trim()
  if (trimmed) qs.set('q', trimmed)
  if (params.platform) qs.set('platform', params.platform)
  if (params.limit) qs.set('limit', String(params.limit))
  const suffix = qs.toString()
  const data = await xrpcFetch<{shadows: ShadowCandidate[]}>(
    serviceUrl || OPEN_CAMPUS_SERVICE,
    `/xrpc/org.openncut.migration.searchShadow${suffix ? `?${suffix}` : ''}`,
  )
  return data.shadows ?? []
}

export async function createMigrationChallenge(
  serviceUrl: string | undefined,
  accessJwt: string | undefined,
  input: {
    platform: LegacyPlatform
    externalUid: string
    action: MigrationAction
    targetPostId?: string
  },
): Promise<ChallengeResponse> {
  return xrpcFetch<ChallengeResponse>(
    serviceUrl || OPEN_CAMPUS_SERVICE,
    '/xrpc/org.openncut.migration.createChallenge',
    {
      method: 'POST',
      accessJwt,
      body: input,
    },
  )
}

export async function verifyAndApplyMigration(
  serviceUrl: string | undefined,
  accessJwt: string | undefined,
  input: {
    challengeId: string
    postId: string
    handle?: string
    password?: string
    email?: string
    displayName?: string
  },
): Promise<VerifyAndApplyResult> {
  return xrpcFetch<VerifyAndApplyResult>(
    serviceUrl || OPEN_CAMPUS_SERVICE,
    '/xrpc/org.openncut.migration.verifyAndApply',
    {
      method: 'POST',
      accessJwt,
      body: input,
    },
  )
}

export async function listLegacyBindings(
  serviceUrl: string | undefined,
  accessJwt: string,
): Promise<LegacyBinding[]> {
  const data = await xrpcFetch<{bindings: LegacyBinding[]}>(
    serviceUrl || OPEN_CAMPUS_SERVICE,
    '/xrpc/org.openncut.migration.listBindings',
    {accessJwt},
  )
  return data.bindings ?? []
}

export async function updateLegacySyncMode(
  serviceUrl: string | undefined,
  accessJwt: string,
  input: {
    platform: LegacyPlatform
    externalUid: string
    syncMode?: SyncMode
    showHeritageBadge?: boolean
  },
): Promise<{ok: boolean}> {
  return xrpcFetch<{ok: boolean}>(
    serviceUrl || OPEN_CAMPUS_SERVICE,
    '/xrpc/org.openncut.migration.updateSyncMode',
    {
      method: 'POST',
      accessJwt,
      body: input,
    },
  )
}
