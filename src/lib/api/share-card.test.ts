import {
  createShareCard,
  resolveShareCard,
  trackPostView,
  trackScan,
} from '#/lib/api/share-card'

const SERVICE = 'https://campus.example/'
const POST_URI = 'at://did:plc:alice/app.bsky.feed.post/3kabc'
const PATH = '/xrpc/app.openncut.share.createCard'

describe('createShareCard', () => {
  const fetchMock = jest.spyOn(globalThis, 'fetch')

  afterEach(() => {
    jest.clearAllMocks()
  })

  afterAll(() => {
    fetchMock.mockRestore()
  })

  it('posts the post URI with a bearer token', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        cardId: 'sc_1',
        postUri: POST_URI,
        sharePath: '/profile/alice.test/post/3kabc?share=sc_1',
        shortPath: '/s/sc_1',
      }),
    )

    const result = await createShareCard(SERVICE, 'jwt-token', POST_URI)

    expect(result).toEqual({
      cardId: 'sc_1',
      postUri: POST_URI,
      sharePath: '/profile/alice.test/post/3kabc?share=sc_1',
      shortPath: '/s/sc_1',
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith(
      `https://campus.example${PATH}`,
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer jwt-token',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({postUri: POST_URI}),
      }),
    )
  })

  it('throws the server error message and code', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json(
        {error: 'Forbidden', message: 'You cannot share this post'},
        {status: 403},
      ),
    )

    await expect(
      createShareCard(SERVICE, 'jwt-token', POST_URI),
    ).rejects.toMatchObject({
      name: 'ShareCardApiError',
      message: 'You cannot share this post',
      code: 'Forbidden',
      status: 403,
    })
  })

  it('does not call the server without an access token', async () => {
    await expect(createShareCard(SERVICE, undefined, POST_URI)).rejects.toThrow(
      'Missing access token',
    )

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('wraps network failures in the typed error', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))

    await expect(
      createShareCard(SERVICE, 'jwt-token', POST_URI),
    ).rejects.toMatchObject({
      name: 'ShareCardApiError',
      code: 'NetworkError',
    })
  })

  it('resolves a short card link without auth', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        cardId: 'sc_1',
        sharePath: '/profile/alice.test/post/3kabc?share=sc_1',
        shortPath: '/s/sc_1',
      }),
    )

    await expect(resolveShareCard(SERVICE, 'sc_1')).resolves.toEqual({
      cardId: 'sc_1',
      sharePath: '/profile/alice.test/post/3kabc?share=sc_1',
      shortPath: '/s/sc_1',
    })

    expect(fetchMock).toHaveBeenCalledWith(
      'https://campus.example/xrpc/app.openncut.share.resolveCard?cardId=sc_1',
      expect.objectContaining({
        method: 'GET',
        headers: {},
      }),
    )
  })

  it('tracks a scan without auth', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ok: true}))

    await expect(trackScan(SERVICE, 'sc_123')).resolves.toBeUndefined()

    expect(fetchMock).toHaveBeenCalledWith(
      'https://campus.example/xrpc/app.openncut.share.trackScan',
      expect.objectContaining({
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({cardId: 'sc_123'}),
      }),
    )
  })

  it('tracks a post view without auth', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ok: true}))

    await expect(trackPostView(SERVICE, POST_URI)).resolves.toBeUndefined()

    expect(fetchMock).toHaveBeenCalledWith(
      'https://campus.example/xrpc/app.openncut.share.trackView',
      expect.objectContaining({
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({postUri: POST_URI}),
      }),
    )
  })

  it('swallows tracking failures', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({error: 'InternalError'}, {status: 500}),
    )

    await expect(trackScan(SERVICE, 'sc_123')).resolves.toBeUndefined()
  })
})
