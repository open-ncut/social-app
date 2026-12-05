import {OPEN_CAMPUS_SERVICE} from '#/lib/constants'
import {logger} from '#/logger'

export type CreateShareCardResponse = {
  cardId: string
  postUri: string
  sharePath: string
  /** Compact `/s/{cardId}` link used by the QR code and copy action. */
  shortPath?: string
}

export type ResolveShareCardResponse = {
  cardId: string
  sharePath: string
  shortPath?: string
}

/**
 * Error raised by share-card XRPC calls. `code` mirrors the ATProto error name
 * when the server provides one.
 */
export class ShareCardApiError extends Error {
  code?: string
  status?: number

  constructor(message: string, code?: string, status?: number) {
    super(message)
    this.name = 'ShareCardApiError'
    this.code = code
    this.status = status
  }
}

function normalizeBaseUrl(serviceUrl?: string): string {
  const raw = serviceUrl || String(OPEN_CAMPUS_SERVICE)
  return raw.replace(/\/+$/, '')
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
  let res: Response
  try {
    res = await fetch(`${normalizeBaseUrl(baseUrl)}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body:
        options.body !== undefined ? JSON.stringify(options.body) : undefined,
    })
  } catch {
    throw new ShareCardApiError('Network request failed', 'NetworkError')
  }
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
    throw new ShareCardApiError(msg, code, res.status)
  }
  return parsed as unknown as T
}

export async function createShareCard(
  serviceUrl: string | undefined,
  accessJwt: string | undefined,
  postUri: string,
): Promise<CreateShareCardResponse> {
  if (!accessJwt) {
    throw new ShareCardApiError('Missing access token', 'MissingAccessToken')
  }
  return xrpcFetch<CreateShareCardResponse>(
    serviceUrl || OPEN_CAMPUS_SERVICE,
    '/xrpc/app.openncut.share.createCard',
    {
      method: 'POST',
      accessJwt,
      body: {postUri},
    },
  )
}

/**
 * Expands `/s/{cardId}` back to the canonical post share path. This is public:
 * the short link is opened by scanners who are not logged in.
 */
export function resolveShareCard(
  serviceUrl: string | undefined,
  cardId: string,
): Promise<ResolveShareCardResponse> {
  return xrpcFetch<ResolveShareCardResponse>(
    serviceUrl || OPEN_CAMPUS_SERVICE,
    `/xrpc/app.openncut.share.resolveCard?cardId=${encodeURIComponent(cardId)}`,
  )
}

/**
 * Tracking is best-effort: the landing page must never block or toast because
 * an analytics call failed.
 */
async function track(
  serviceUrl: string | undefined,
  path: string,
  body: Record<string, unknown>,
) {
  try {
    await xrpcFetch<{ok?: boolean}>(serviceUrl || OPEN_CAMPUS_SERVICE, path, {
      method: 'POST',
      body,
    })
  } catch (err) {
    logger.info('share-card tracking failed', {safeMessage: err, path})
  }
}

export function trackScan(
  serviceUrl: string | undefined,
  cardId: string,
): Promise<void> {
  return track(serviceUrl, '/xrpc/app.openncut.share.trackScan', {cardId})
}

export function trackPostView(
  serviceUrl: string | undefined,
  postUri: string,
): Promise<void> {
  return track(serviceUrl, '/xrpc/app.openncut.share.trackView', {postUri})
}
