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

it('routes short share links to the resolver screen', () => {
  expect(LINKING.getStateFromPath('/s/Ab12Cd34')).toEqual(
    buildStateObject('HomeTab', 'ShortLink', {cardId: 'Ab12Cd34'}, [
      {name: 'Home', params: {}},
    ]),
  )
})

it('repairs pre-fix share links that encoded the query into the rkey', () => {
  expect(
    LINKING.getStateFromPath(
      '/profile/y.open.oak.md/post/3n3u7ser2ds25%3Fshare=sc_7c699ffd8411474dbf7227a8c01047c8',
    ),
  ).toEqual(
    buildStateObject(
      'HomeTab',
      'PostThread',
      {
        name: 'y.open.oak.md',
        rkey: '3n3u7ser2ds25',
        share: 'sc_7c699ffd8411474dbf7227a8c01047c8',
      },
      [{name: 'Home', params: {}}],
    ),
  )
})
