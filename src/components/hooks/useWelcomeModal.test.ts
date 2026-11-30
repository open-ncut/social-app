import {act, renderHook} from '@testing-library/react-native'

const {useWelcomeModal} = jest.requireActual<
  typeof import('./useWelcomeModal')
>('./useWelcomeModal.ts')

let mockShowLoggedOut = false
jest.mock('#/env', () => ({IS_WEB: true}))
jest.mock('#/state/session', () => ({useSession: () => ({hasSession: false})}))
jest.mock('#/state/shell/logged-out', () => ({
  useLoggedOutView: () => ({showLoggedOut: mockShowLoggedOut}),
}))

afterEach(() => {
  jest.useRealTimers()
})

it('cancels the pending welcome dialog when signup opens', () => {
  jest.useFakeTimers()
  const storage = new Map<string, string>()
  Object.defineProperties(window, {
    location: {configurable: true, value: new URL('http://localhost/')},
    localStorage: {
      configurable: true,
      value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
      },
    },
  })
  const {result, rerender} = renderHook(useWelcomeModal)
  mockShowLoggedOut = true
  rerender({})
  act(() => jest.advanceTimersByTime(1000))
  expect(result.current.isOpen).toBe(false)
  expect(localStorage.getItem('welcomeModalShown')).toBeNull()

  mockShowLoggedOut = false
  rerender({})
  act(() => jest.advanceTimersByTime(1000))
  expect(result.current.isOpen).toBe(true)
  expect(localStorage.getItem('welcomeModalShown')).toBe('true')
})
