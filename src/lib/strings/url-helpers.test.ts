import {createProxiedUrl} from './url-helpers'

jest.mock('#/env', () => ({
  OPEN_CAMPUS_CLOSED: false,
}))

const env = jest.requireMock<{OPEN_CAMPUS_CLOSED: boolean}>('#/env')

describe('createProxiedUrl', () => {
  afterEach(() => {
    env.OPEN_CAMPUS_CLOSED = false
  })

  it('wraps external URLs in the redirect service in public mode', () => {
    expect(createProxiedUrl('https://example.com/x?y=1')).toBe(
      'https://go.bsky.app/redirect?u=https%3A%2F%2Fexample.com%2Fx%3Fy%3D1',
    )
  })

  it('returns external URLs directly in closed mode', () => {
    env.OPEN_CAMPUS_CLOSED = true
    expect(createProxiedUrl('https://example.com/x?y=1')).toBe(
      'https://example.com/x?y=1',
    )
  })

  it('leaves non-http URLs alone', () => {
    expect(createProxiedUrl('mailto:hi@example.com')).toBe(
      'mailto:hi@example.com',
    )
  })
})
