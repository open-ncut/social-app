import {type PollDraft} from '#/view/com/composer/state/composer'

const MIN_OPTIONS = 2
const MAX_OPTIONS = 4
const MAX_OPTION_CHARS = 25
const MIN_DURATION_SECONDS = 60 * 60
const MAX_DURATION_SECONDS = 7 * 24 * 60 * 60

export function isPollValid(poll: PollDraft): boolean {
  const options = poll.options.map(option => option.text.trim())
  if (options.length < MIN_OPTIONS || options.length > MAX_OPTIONS) {
    return false
  }
  if (
    poll.durationSeconds < MIN_DURATION_SECONDS ||
    poll.durationSeconds > MAX_DURATION_SECONDS
  ) {
    return false
  }
  if (
    options.some(
      option =>
        option.length === 0 ||
        option.includes('\n') ||
        option.includes('\r') ||
        Array.from(option).length > MAX_OPTION_CHARS,
    )
  ) {
    return false
  }
  return (
    new Set(options.map(option => option.toLowerCase())).size === options.length
  )
}
