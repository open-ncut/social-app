# Share card

Client-side Bilibili-style post share card for the independent image sharing
MVP.

## Open it

When `SHARE_CARD_ENABLED` is true, each public post overflow menu has a
`生成分享图` item:

- full post controls menu (`PostMenuItems`), or
- compact menu rows that use `PostMenuControlItems`.

The item opens `ShareCardDialog` with a preview and platform actions.

## Card

- Fixed 600 logical px width, dynamic height.
- 0 images: text card.
- 1 image: large cover.
- 2-4 images: 2x2 grid, with 3 images shown as one wide image plus two tiles.
- 5-9 images: 3x3 grid. More than 9 shows `+N` on the last tile.
- Handles `app.bsky.embed.images#view`, `app.bsky.embed.gallery#view`, and the
  media half of `app.bsky.embed.recordWithMedia#view`.
- Images are resolved through `resolveLocalAssetUrl`, so the card uses local
  blobs instead of arbitrary remote hosts.
- The dialog calls `app.openncut.share.createCard` on open and passes the
  returned `sharePath` to the card. `ShareCard` falls back to the demo URL only
  when `shareUrl` is undefined, for tests and Storybook.
- No view counts are shown or fabricated.

## Saving and sharing

- The dialog calls `createShareCard` once per open, showing a QR loader while
  the card is created and an inline retry if it fails. Logged-out callers are
  sent to sign-in from the menu and still see a login-required state if the
  dialog is reached without a session.
- Native: `view-shot` captures a 2x PNG to a temp file. Save requests write-only
  photo permission and uses `expo-media-library`; Share opens `expo-sharing`.
- Web: `view-shot` captures to a data URI and the dialog downloads it as a PNG.
  Web capture relies on html2canvas and can fail for cross-origin images or
  unsupported SVG paint. On failure the dialog copies the public post link and
  shows a warning toast.

Images are prefetched when the dialog opens. The card also waits for `onLoadEnd`
(or a short timeout if an image fails), and the action buttons stay disabled
until the card reports that media has settled.

## Attribution

- A post thread opened with `?share=sc_...` stores the card ID locally for 30
  days on native (MMKV) or web (`localStorage`).
- The landing page makes best-effort, once-per-UTC-day client calls to
  `trackScan` and `trackView`; the server also dedupes by card/post, day, and
  salted IP hash. Tracking failures are ignored.
- Signup reads the stored card ID, sends it as `shareCardId`, and clears it only
  after account creation succeeds. Failed signups keep it for a retry.

## Rollout

- Web is on by default. Set `EXPO_PUBLIC_SHARE_CARD=false` to disable it.
- Android/native is off by default. Enable it with
  `EXPO_PUBLIC_SHARE_CARD=true`.
- Review the 2-4 week pilot with
  `GET /admin/share/stats?days=28`.
- Success thresholds: detail-to-generate >= 5%, generate-to-scan >= 10%, and
  scan-to-signup >= 5%.
- The stats rates are ratios: compare `cardPerView`, `scanPerCard`, and
  `signupPerScan` against `0.05`, `0.10`, and `0.05` respectively.
- If a threshold is below target, iterate the card design/content before
  enabling native.
- There is no author opt-out or in-card complaint entry; the existing Notice &
  Takedown process is the backstop.

## Daily cap

- The server enforces a per-viewer daily `createCard` cap.
  `OPEN_CAMPUS_SHARE_DAILY_LIMIT` defaults to 20 and clamps to `0..=1000`;
  `0` disables the cap.
- The limiter is process-local: it resets on restart and assumes the closed
  deployment's single server instance. It is a guardrail, not a cross-instance
  quota.
