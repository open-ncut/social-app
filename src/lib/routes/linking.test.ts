import {buildStateObject} from '#/lib/routes/helpers'
import {LINKING} from '#/lib/routes/linking'
import {getAppOrigin} from '#/lib/strings/url-helpers'

jest.mock('#/env', () => ({
  ...jest.requireActual('#/env'),
  IS_NATIVE: true,
  OPEN_CAMPUS_CLOSED: true,
}))

it('accepts the campus origin and restores native search parameters', () => {
  const filters = {q: '图书馆', author: 'alice.campus.local', lang: 'zh'}
  const url = new URL('/search', getAppOrigin())
  url.search = new URLSearchParams(filters).toString()

  expect(LINKING.prefixes).toContain(url.origin)
  expect(LINKING.getStateFromPath(url.pathname + url.search)).toEqual(
    buildStateObject('SearchTab', 'Search', filters),
  )
})
