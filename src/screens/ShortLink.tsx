import {useEffect} from 'react'
import {View} from 'react-native'
import {
  type NavigationProp,
  StackActions,
  useNavigation,
} from '@react-navigation/native'

import {resolveShareCard} from '#/lib/api/share-card'
import {OPEN_CAMPUS_SERVICE} from '#/lib/constants'
import {
  type CommonNavigatorParams,
  type NativeStackScreenProps,
} from '#/lib/routes/types'
import {toShareUrl} from '#/lib/strings/url-helpers'
import {logger} from '#/logger'
import {atoms as a, useTheme} from '#/alf'
import {Loader} from '#/components/Loader'
import {IS_WEB} from '#/env'
import {router} from '#/routes'

type Props = NativeStackScreenProps<CommonNavigatorParams, 'ShortLink'>

/**
 * Expands `/s/{cardId}` to the canonical post URL. Keeping the resolution in
 * the web app means the same short link works in local development, where the
 * Expo dev server does not proxy `/s/` to the Rust API.
 */
export function ShortLinkScreen({route}: Props) {
  const t = useTheme()
  const navigation = useNavigation<NavigationProp<CommonNavigatorParams>>()
  const cardId = route.params.cardId

  useEffect(() => {
    let cancelled = false

    void resolveShareCard(OPEN_CAMPUS_SERVICE, cardId).then(
      result => {
        if (cancelled) return

        if (IS_WEB) {
          window.location.replace(toShareUrl(result.sharePath))
          return
        }

        const [screen, params] = router.matchPath(result.sharePath)
        if (screen !== 'PostThread' || !params.name || !params.rkey) {
          navigation.dispatch(StackActions.replace('NotFound'))
          return
        }
        navigation.dispatch(
          StackActions.replace('PostThread', {
            name: params.name,
            rkey: params.rkey,
            share: params.share,
          }),
        )
      },
      err => {
        if (cancelled) return
        logger.error('ShortLinkScreen: resolve failed', {safeMessage: err})
        navigation.dispatch(StackActions.replace('NotFound'))
      },
    )

    return () => {
      cancelled = true
    }
  }, [cardId, navigation])

  return (
    <View style={[a.flex_1, a.align_center, a.justify_center, t.atoms.bg]}>
      <Loader size="lg" />
    </View>
  )
}
