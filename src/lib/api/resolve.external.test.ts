import {afterEach, beforeEach, expect, jest, test} from '@jest/globals'

import {type LinkResolvers, resolveLink} from '#/lib/api/resolve'

const mockCreateComposerImage = jest.fn()
const mockDownloadAndResize = jest.fn()
jest.mock('#/logger/sentry/lib', () => ({
  Sentry: {
    startInactiveSpan: jest.fn(),
    withActiveSpan: jest.fn(),
  },
}))
jest.mock('#/lib/media/manip', () => ({
  downloadAndResize: (...args: unknown[]) => mockDownloadAndResize(...args),
}))
jest.mock('#/state/gallery', () => ({
  createComposerImage: (...args: unknown[]) => mockCreateComposerImage(...args),
}))

const targetUrl = 'https://docs.example/article'

beforeEach(() => {
  jest.clearAllMocks()
  jest.spyOn(globalThis, 'fetch')
})

afterEach(() => {
  jest.restoreAllMocks()
})

test('external links are stored without fetching previews in closed mode', async () => {
  const result = await resolveLink({} as LinkResolvers, targetUrl)

  expect(fetch).not.toHaveBeenCalled()
  expect(mockDownloadAndResize).not.toHaveBeenCalled()
  expect(mockCreateComposerImage).not.toHaveBeenCalled()
  expect(result).toEqual({
    type: 'external',
    uri: targetUrl,
    title: '',
    description: '',
    thumb: undefined,
    authorDid: undefined,
    associatedRefs: undefined,
    view: undefined,
  })
})

test('direct image links are kept without thumbnail work', async () => {
  const imageUrl = 'https://images.example/photo.jpg'

  const result = await resolveLink({} as LinkResolvers, imageUrl)

  expect(fetch).not.toHaveBeenCalled()
  expect(mockDownloadAndResize).not.toHaveBeenCalled()
  expect(result).toMatchObject({
    type: 'external',
    uri: imageUrl,
    thumb: undefined,
  })
})
