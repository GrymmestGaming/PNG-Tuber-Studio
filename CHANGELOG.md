# Change log

One short section for each version. The newest is at the top.
This file lives in git, so every version keeps its own copy.

## 1.20.20
- A blink picture that is an animated GIF or WebP now plays its whole
  animation once for each blink. Before, the app cut it at the Eyes shut
  time (125 ms by default, 400 ms at most), often before the eyes close
  inside the animation, so the avatar looked like it never blinked. A
  still blink picture works as before and stays for the Eyes shut time.
  The Animation hint, the person card hint and the guide say this.

## 1.20.19
- The card and the tab "Link (Spout2)" are now called "Spout2 (OBS)". The
  word "Link" now only means the Discord Link. The guide, hints and README
  use the new name.
- Picture boxes now take JPEG files. The file picker shows .jpg and .jpeg
  files, and the box note says "PNG, WebP, JPEG or GIF". A JPEG has no
  clear background. A picture above 1400 pixels on the long side, or above
  400 KB, is made smaller and saved as WebP, as before. The background
  picture box already took JPEG.

## 1.20.18
- The Spout2 steps are short and clear now. Part 8 of the guide says
  that Spout2 is a free add-on for OBS and does not come with OBS. The
  Link (Spout2) card has a one-click link that downloads the small
  plugin setup file (406 KB). The steps: close OBS, run the file, click
  Next to the end, open OBS again, add a Spout2 Capture source and pick
  the avatar name. Set Composite mode to Default (not Opaque);
  Converted Premultiplied Alpha (legacy) also works. The card's i button
  has the same short note. Part 12 has two new fault lines: no Spout2
  Capture in OBS, and an empty sender list.

## 1.20.17
- The limits are higher. You can now keep 100 models (was 24), 20 poses in
  each model (was 12), and 20 saved people from Discord calls (was 8). The
  saved people card scrolls when the list is long. 8 models still hold the
  key slots, and up to 4 avatars still show at once.

## 1.20.16
- Each level row now folds with a small arrow on the right. A folded row
  shows only the tick, the name, the percentage or "Off", and the arrow.
  A level that is off starts folded. Ticking a level opens its row; unticking
  it folds it. Any row can be folded or opened by hand, and the app remembers
  the choice. This works in the Mic levels card and the Voice 2 to 4 cards.

## 1.20.15
- The maker logo is now at the far right of the top bar, with "Made by
  Grymmest Gaming" and the version before it.
- The noise gate line on the volume meter can be dragged with the mouse. A
  teal triangle with "Gate" shows while you drag, and the Gate level slider
  moves with it. The same line works in the Voice 2, 3 and 4 card meters.
- The mic pill now has four states: red for mic off in the app, green for
  on and able to hear, solid amber for closed by the app mic key, and
  blinking amber for an external mute or a missing mic (Windows mute, headset
  mute or no power, headset gone, mic not found, permission blocked). The
  pill text says which one.

## 1.20.14
- The maker logo, "Made by Grymmest Gaming" and the version now sit at the
  top right of the top bar. The bottom footer and its hide tab are gone.
- The mic pill and the Link pill now sit in the middle of the top bar.
- The handles were changed after his look at 1.20.13: the meter is thin
  again, with no square brackets. The ends of a band have invisible grab
  areas. Click an end and drag: a small triangle appears above it, with the
  first letter of the level above. The triangle at the other end of the same
  band lights up in green. The triangles go away when you let go. The From
  and To sliders stay.

## 1.20.13
- The volume meters are taller and show a grab handle at each end of each
  band. The start handle shows [T and the end handle shows T], with the
  first letter of the level name. Drag a handle to move the band; the From
  and To sliders move with it and keep the numbers. The Voice 2 to 4 card
  meters have the same handles.
- New top bar that stays in view: brand, mic pill, Link pill and one tab
  for each card. Click a tab to open and jump to its card.
- New footer that stays at the bottom: logo, "Made by Grymmest Gaming" and
  version. The small arrow on it drops it down, and a small tab at the
  bottom edge brings it back.
- The mic pill is red for mic off, green for mic on, and amber for mic
  closed.
- New Link pill next to the mic pill: it shows what the Discord Link does
  and turns red on a fault (no word from the Link for 15 s, a call with no
  streamer, or a call the Link cannot see).
- The Spout2 card and tab are now called "Link (Spout2)".

## 1.20.12
- The information button is now a small letter i in a circle, in place of the
  eye. Click it to show or hide the text that explains the control.
- The Mic levels note now sits right under the Mic levels title, above the
  level boxes, so it is in view in a small window.

## 1.20.11
- Many long hints now sit behind a small eye button in a circle next to the
  name of the control: Mic levels, Mic gain, Gate level, the mic key,
  Brightness, Pixel art, Picture size, Key slot, Background, Blink speed,
  Dark at rest, Frames a second, the Spout2 plugin note, and the gate, level
  and animation notes in the voice cards. Click the eye to show or hide the
  text below the line.
- The Models card has the avatar-on-top switch at the top in a yellow box.
  Window size and Show avatar window moved under the model list. The Avatar
  window card is gone.

## 1.20.10
- Background now belongs to each model. The Background card is gone; its
  controls sit in the Pictures card, under Background. Each character keeps
  its own background. An older setup gives its one background to every model.
- Moved "Keep avatar windows above other windows" from the Avatar window
  card to the Models card.
- Moved Test and reset to right after Mic levels.
- Combined Setup file and Backup into one card: Setup and backup.

## 1.20.9
- Voices 2 to 4 now default to the Discord Link. With no mic input picked, the
  avatar waits for the Link and opens no mic. The input box says
  "Discord call (from the Link)". A picked input still works as a second mic.
- Mint and Nova are drawings that come with the app. Their picture boxes in
  the card were empty, which looked broken. The card now shows the drawing and
  says it needs no pictures. A dropped picture still replaces the drawing.

## 1.20.8
- Fixed: an extra voice (2, 3 or 4) with no input picked was listening to the
  system default mic. That is often the streamer's own mic (voice 1), so the
  second avatar moved when the streamer talked.
- An extra voice now opens a mic only when it has its own input picked. With
  no pick, that avatar stays still and the card says so.
- The input list of voices 2 to 4 now reads "Pick an input" in place of
  "System default". Calibrate voice N asks for an input first.

## 1.20.7
- Moved the model helpers out of `app.js` into `avatars.js` (203 lines): model
  slots, the active model, pictures, poses, the sample picture upgrade, and
  removing a model or a pose.
- `app.js` is 231 lines now. It holds only the shared core: `$`, `state`, `live`,
  `replaceState`, `saveNow`, `toast`, the Discord Link and the save code.
- `app.js` still offers the old names to the other files, so they did not change.
- This was the last split pass.
- Test: 3 rounds on the built folder and 2 rounds on the installed app. 42 of 42
  checks each, 5 of 5 reload checks.

## 1.20.6
- Moved the level bands out of `app.js` into `levels.js` (245 lines): the band
  sliders, the gate mark, the warnings and the test buttons.
- `app.js` is 423 lines now.
- `levels.js` imports `$` from `app.js`. A scan had skipped that one-letter name.
- Test: 3 rounds on the built folder and 2 rounds on the installed app. 42 of 42
  checks each, 5 of 5 reload checks.

## 1.20.5
- Moved the start code out of `app.js` into `start.js` (167 lines). It is one
  function, `startApp()`, called at the end of `app.js`.
- `app.js` is 659 lines now.
- Added `setLinkSlot()` in `app.js`, because `start.js` cannot assign to the
  imported `linkOwned` and `linkSpeaking`.
- Test: 2 rounds on the built folder and 2 rounds on the installed app. 42 of 42
  checks each, 5 of 5 reload checks.

## 1.20.4
- Moved the controls out of `app.js` into `controls.js` (543 lines).
- `app.js` is 801 lines now.
- Fixed the reset code: it asked `replaceState()` to swap the setup, because a
  file cannot change a name it imports.
- Test: 2 rounds on the built folder and 2 rounds on the installed app. 42 of 42
  checks each, 5 of 5 reload checks.

## 1.20.3
- Moved the voice cards into `voicecards.js` and the update line into `updates.js`.
- `app.js` 1,724 to 1,326 lines.
- Test: 2 rounds on the built folder and 2 rounds on the installed app. 42 of 42
  checks each, 5 of 5 reload checks.

## 1.20.2
- Moved saved people into `people.js` and the folding cards into `cards.js`.
- `app.js` 1,888 to 1,724 lines.
- Test: 2 rounds on the built folder and 2 rounds on the installed app. 42 of 42
  checks each, 5 of 5 reload checks.

## 1.20.1
- Fixed "Assignment to constant variable": live values shared by more than one
  file now sit in `live` in `app.js`, and `replaceState()` swaps the setup.
- Test: 3 rounds of 62 checks on the installed app, all passed.

## 1.20.0
- Moved calibration, extra voices, audio, hotkeys, rendering and the loop into
  six modules. `app.js` 3,033 to 1,888 lines.

## 1.19.0
- Moved the egg, background, meters, voices, setup file and backups into six
  modules. `app.js` 3,534 to 3,033 lines.
