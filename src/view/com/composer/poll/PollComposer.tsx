import {useState} from 'react'
import {
  ActionSheetIOS,
  Keyboard,
  Pressable,
  TextInput,
  View,
} from 'react-native'
import {Image} from 'expo-image'
import {msg} from '@lingui/core/macro'
import {useLingui} from '@lingui/react'
import {Trans} from '@lingui/react/macro'
import {Picker} from '@react-native-picker/picker'

import {useNonReactiveCallback} from '#/lib/hooks/useNonReactiveCallback'
import {usePhotoLibraryPermission} from '#/lib/hooks/usePermissions'
import {openPicker} from '#/lib/media/picker'
import {isCancelledError} from '#/lib/strings/errors'
import {logger} from '#/logger'
import {type ComposerImage, createComposerImage} from '#/state/gallery'
import {isPollValid} from '#/view/com/composer/poll/validation'
import {
  type PollDraft,
  type PollOptionDraft,
} from '#/view/com/composer/state/composer'
import {
  applyFonts,
  atoms as a,
  type MutableTextStyle,
  useAlf,
  useTheme,
} from '#/alf'
import {Button, ButtonIcon} from '#/components/Button'
import {useSheetWrapper} from '#/components/Dialog/sheet-wrapper'
import {ChevronBottom_Stroke2_Corner0_Rounded as ChevronIcon} from '#/components/icons/Chevron'
import {CirclePlus_Stroke2_Corner0_Rounded as PlusIcon} from '#/components/icons/CirclePlus'
import {Image_Stroke2_Corner2_Rounded as ImageIcon} from '#/components/icons/Image'
import {TimesLarge_Stroke2_Corner0_Rounded as XIcon} from '#/components/icons/Times'
import * as Menu from '#/components/Menu'
import * as Toast from '#/components/Toast'
import {Text} from '#/components/Typography'
import {IS_ANDROID, IS_IOS, IS_NATIVE, IS_WEB} from '#/env'

const MIN_OPTIONS = 2
const MAX_OPTIONS = 4
const MAX_OPTION_CHARS = 25
const MIN_DURATION_SECONDS = 60 * 60
const MAX_DURATION_SECONDS = 7 * 24 * 60 * 60
const FIELD_HEIGHT = 56
const IMAGE_SIZE = 48
const DAY_OPTIONS = Array.from({length: 8}, (_, index) => index)
const HOUR_OPTIONS = Array.from({length: 24}, (_, index) => index)
const MINUTE_OPTIONS = Array.from({length: 12}, (_, index) => index * 5)

export function PollComposer({
  poll,
  onChange,
  onRemove,
}: {
  poll: PollDraft
  onChange: (poll: PollDraft) => void
  onRemove: () => void
}) {
  const t = useTheme()
  const {_} = useLingui()
  const {requestPhotoAccessIfNeeded} = usePhotoLibraryPermission()
  const sheetWrapper = useSheetWrapper()
  const valid = isPollValid(poll)
  const hasContent = poll.options.some(
    option => option.text.trim().length > 0 || Boolean(option.image),
  )

  const updateOptionText = (index: number, text: string) => {
    onChange({
      ...poll,
      options: poll.options.map((option, i) =>
        i === index ? {...option, text} : option,
      ),
    })
  }

  const setOptionImage = useNonReactiveCallback(
    (index: number, image: ComposerImage | undefined) => {
      if (index < 0 || index >= poll.options.length) return
      onChange({
        ...poll,
        options: poll.options.map((option, i) => {
          if (i !== index) return option
          return image ? {...option, image} : {text: option.text}
        }),
      })
    },
  )

  const pickOptionImage = async (index: number) => {
    try {
      if (!(await requestPhotoAccessIfNeeded())) {
        return
      }
      if (IS_NATIVE && Keyboard.isVisible()) {
        Keyboard.dismiss()
      }
      const items = await sheetWrapper(
        openPicker({
          selectionLimit: 1,
          allowsMultipleSelection: false,
        }),
      )
      const item = items[0]
      if (!item) {
        return
      }
      const image = await createComposerImage({
        path: item.path,
        width: item.width,
        height: item.height,
        mime: item.mime,
      })
      setOptionImage(index, image)
    } catch (e) {
      if (!isCancelledError(e)) {
        logger.error('Failed to select poll option image', {safeMessage: e})
        Toast.show(_(msg`Could not add image. Please try again.`), {
          type: 'error',
        })
      }
    }
  }

  const addOption = () => {
    if (poll.options.length >= MAX_OPTIONS) return
    onChange({...poll, options: [...poll.options, {text: ''}]})
  }

  const removeOption = (index: number) => {
    if (poll.options.length <= MIN_OPTIONS) return
    onChange({
      ...poll,
      options: poll.options.filter((_, i) => i !== index),
    })
  }

  const days = Math.floor(poll.durationSeconds / 86400)
  const hours = Math.floor((poll.durationSeconds % 86400) / 3600)
  const minutes = Math.floor((poll.durationSeconds % 3600) / 60)

  const setDuration = ({
    nextDays = days,
    nextHours = hours,
    nextMinutes = minutes,
  }: {
    nextDays?: number
    nextHours?: number
    nextMinutes?: number
  }) => {
    const total = clampDuration(
      nextDays * 86400 + nextHours * 3600 + nextMinutes * 60,
    )
    onChange({...poll, durationSeconds: total})
  }

  return (
    <View style={[a.mt_lg, a.gap_md, a.mb_sm]}>
      <View
        style={[
          a.border,
          t.atoms.border_contrast_low,
          a.rounded_md,
          a.overflow_hidden,
        ]}>
        <View style={[a.p_md, {gap: 12}]}>
          {poll.options.map((option, index) => (
            <PollOptionField
              key={index}
              index={index}
              option={option}
              canRemove={poll.options.length > MIN_OPTIONS}
              canAdd={index === poll.options.length - 1}
              canAddMore={poll.options.length < MAX_OPTIONS}
              onChangeText={value => updateOptionText(index, value)}
              onPickImage={() => void pickOptionImage(index)}
              onRemoveImage={() => setOptionImage(index, undefined)}
              onAdd={addOption}
              onRemove={() => removeOption(index)}
            />
          ))}
        </View>

        <View
          style={[
            a.border_t,
            t.atoms.border_contrast_low,
            a.px_md,
            a.py_md,
            a.gap_md,
          ]}>
          <Text style={[a.text_md, a.font_medium]}>
            <Trans>Poll length</Trans>
          </Text>
          <View style={[a.flex_row, a.gap_sm]}>
            <DurationField
              label={_(msg`Days`)}
              value={days}
              options={DAY_OPTIONS}
              onChange={nextDays => setDuration({nextDays})}
            />
            <DurationField
              label={_(msg`Hours`)}
              value={hours}
              options={HOUR_OPTIONS}
              onChange={nextHours => setDuration({nextHours})}
            />
            <DurationField
              label={_(msg`Minutes`)}
              value={minutes}
              options={MINUTE_OPTIONS}
              onChange={nextMinutes => setDuration({nextMinutes})}
            />
          </View>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={_(msg`Remove poll`)}
          accessibilityHint={_(msg`Removes the poll from this post`)}
          onPress={onRemove}
          style={[
            a.border_t,
            t.atoms.border_contrast_low,
            a.py_md,
            a.align_center,
          ]}>
          <Text style={[a.text_md, {color: t.palette.negative_500}]}>
            <Trans>Remove poll</Trans>
          </Text>
        </Pressable>
      </View>

      {!valid && hasContent ? (
        <Text style={[a.text_sm, {color: t.palette.negative_500}]}>
          <Trans>Add 2–4 unique options, each up to 25 characters.</Trans>
        </Text>
      ) : null}
    </View>
  )
}

function PollOptionField({
  index,
  option,
  canRemove,
  canAdd,
  canAddMore,
  onChangeText,
  onPickImage,
  onRemoveImage,
  onAdd,
  onRemove,
}: {
  index: number
  option: PollOptionDraft
  canRemove: boolean
  canAdd: boolean
  canAddMore: boolean
  onChangeText: (value: string) => void
  onPickImage: () => void
  onRemoveImage: () => void
  onAdd: () => void
  onRemove: () => void
}) {
  const t = useTheme()
  const {_} = useLingui()
  const {fonts} = useAlf()
  const [focused, setFocused] = useState(false)
  const label = _(msg`Poll option ${index + 1}`)
  const placeholder = _(msg`Option ${index + 1}`)
  const imageUri = option.image
    ? (option.image.transformed?.path ?? option.image.source.path)
    : undefined

  const inputStyle: MutableTextStyle = {
    flex: 1,
    minWidth: 0,
    height: '100%',
    paddingHorizontal: 12,
    paddingVertical: 0,
    fontSize: a.text_md.fontSize,
    lineHeight: 20,
    color: t.atoms.text.color,
    backgroundColor: 'transparent',
    textAlignVertical: 'center',
  }
  applyFonts(inputStyle, fonts.family)
  if (inputStyle.fontSize) {
    inputStyle.fontSize = Math.round(
      inputStyle.fontSize * fonts.scaleMultiplier,
    )
  }

  return (
    <View style={[a.flex_row, a.align_center, a.gap_md]}>
      <View
        style={[
          a.relative,
          {
            width: IMAGE_SIZE,
            height: IMAGE_SIZE,
          },
        ]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            imageUri
              ? _(msg`Change image for option ${index + 1}`)
              : _(msg`Add image to option ${index + 1}`)
          }
          accessibilityHint={
            imageUri
              ? _(msg`Opens photo library to replace this option image`)
              : _(msg`Opens photo library to add an image to this option`)
          }
          onPress={onPickImage}
          style={[
            a.w_full,
            a.h_full,
            a.align_center,
            a.justify_center,
            a.rounded_sm,
            a.overflow_hidden,
            {
              backgroundColor: t.palette.contrast_50,
            },
          ]}>
          {imageUri ? (
            <Image
              source={{uri: imageUri}}
              style={[a.w_full, a.h_full]}
              contentFit="cover"
              accessible={false}
              accessibilityIgnoresInvertColors
              cachePolicy="none"
              autoplay={false}
            />
          ) : (
            <ImageIcon width={20} height={20} fill={t.palette.contrast_400} />
          )}
        </Pressable>
        {imageUri ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={_(msg`Remove image from option ${index + 1}`)}
            accessibilityHint={_(msg`Removes the image from this option`)}
            hitSlop={4}
            onPress={onRemoveImage}
            style={[
              a.absolute,
              a.align_center,
              a.justify_center,
              a.rounded_full,
              {
                top: 2,
                right: 2,
                width: 20,
                height: 20,
                zIndex: 1,
                backgroundColor: 'rgba(0, 0, 0, 0.75)',
              },
            ]}>
            <XIcon width={12} height={12} fill={t.palette.white} />
          </Pressable>
        ) : null}
      </View>

      <View
        style={[
          a.flex_1,
          a.flex_row,
          a.align_center,
          a.border,
          t.atoms.border_contrast_low,
          a.rounded_sm,
          {
            height: FIELD_HEIGHT,
            paddingLeft: 16,
            paddingRight: 4,
            borderColor: focused
              ? t.palette.primary_500
              : t.atoms.border_contrast_low.borderColor,
          },
        ]}>
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={_(msg`Up to 25 characters`)}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardAppearance={t.name === 'light' ? 'light' : 'dark'}
          maxLength={MAX_OPTION_CHARS}
          onBlur={() => setFocused(false)}
          onChangeText={onChangeText}
          onFocus={() => setFocused(true)}
          placeholder={placeholder}
          placeholderTextColor={t.palette.contrast_500}
          spellCheck={false}
          style={inputStyle}
          value={option.text}
        />
        {canRemove ? (
          <Button
            label={_(msg`Remove option ${index + 1}`)}
            color="secondary"
            variant="ghost"
            shape="round"
            size="tiny"
            onPress={onRemove}>
            <ButtonIcon icon={XIcon} />
          </Button>
        ) : null}
      </View>

      {canAdd && canAddMore ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={_(msg`Add option`)}
          accessibilityHint={_(msg`Adds another poll option`)}
          hitSlop={8}
          onPress={onAdd}
          style={[a.align_center, a.justify_center, {width: 32, height: 32}]}>
          <PlusIcon width={24} height={24} fill={t.palette.primary_500} />
        </Pressable>
      ) : (
        <View style={{width: 32, height: 32}} />
      )}
    </View>
  )
}

function DurationField({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: number
  options: number[]
  onChange: (value: number) => void
}) {
  const t = useTheme()
  const {_} = useLingui()
  const useNativePopup = IS_WEB || IS_ANDROID
  const triggerStyle = [
    a.flex_1,
    a.border,
    t.atoms.border_contrast_low,
    a.rounded_sm,
    a.px_sm,
    a.py_sm,
    a.justify_center,
  ]
  const content = (
    <>
      <Text style={[a.text_sm, t.atoms.text_contrast_medium, {lineHeight: 14}]}>
        {label}
      </Text>
      <View style={[a.flex_row, a.align_center, a.justify_between]}>
        <Text style={[a.text_lg, {lineHeight: 20}]}>{value}</Text>
        <ChevronIcon width={14} height={14} fill={t.palette.contrast_500} />
      </View>
    </>
  )

  if (IS_IOS) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label} ${value}`}
        accessibilityHint={_(msg`Select a poll length`)}
        onPress={() =>
          ActionSheetIOS.showActionSheetWithOptions(
            {
              title: label,
              options: ['Cancel', ...options.map(String)],
              cancelButtonIndex: 0,
            },
            index => {
              if (index > 0) onChange(options[index - 1])
            },
          )
        }
        style={triggerStyle}>
        {content}
      </Pressable>
    )
  }

  if (useNativePopup) {
    return (
      <View style={[triggerStyle, a.relative]}>
        <View pointerEvents="none">{content}</View>
        <Picker
          accessibilityLabel={label}
          accessibilityHint={_(msg`Select a poll length`)}
          selectedValue={value}
          onValueChange={next => onChange(Number(next))}
          mode="dropdown"
          style={[a.absolute, a.inset_0, {opacity: 0, zIndex: 1}]}>
          {options.map(option => (
            <Picker.Item key={option} label={String(option)} value={option} />
          ))}
        </Picker>
      </View>
    )
  }

  return (
    <Menu.Root>
      <Menu.Trigger label={`${label} ${value}`}>
        {({props}) => (
          <Pressable {...props} style={triggerStyle}>
            {content}
          </Pressable>
        )}
      </Menu.Trigger>
      <Menu.Outer>
        <Menu.Group>
          {options.map(option => (
            <Menu.Item
              key={option}
              label={`${label} ${option}`}
              onPress={() => onChange(option)}>
              <Menu.ItemText>{option}</Menu.ItemText>
            </Menu.Item>
          ))}
        </Menu.Group>
      </Menu.Outer>
    </Menu.Root>
  )
}

function clampDuration(seconds: number) {
  return Math.min(MAX_DURATION_SECONDS, Math.max(MIN_DURATION_SECONDS, seconds))
}
