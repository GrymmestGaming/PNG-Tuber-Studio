# PNG Tuber Animator

A PNGTuber app for Windows. Your pictures move with your voice. OBS takes
the avatar with Spout2, so the avatar window can sit behind your game.
The **Avatar window** card sets the window size, from 120 to 1000 pixels.

Made by Grymmest Gaming. Free to use and share. Do not sell it. Do not
change it. You do not have to say who made it.

## Download

Open **[Releases](../../releases)** and download the newest
`PNGTuberAnimator-Setup-....exe`. Run it. No administrator password is needed.

## The first five minutes

1. Open the app. The sample model **Dire Sheep** shows on the stage.
2. Open **Pictures for ...** and click the Rest box. Pick your own picture.
3. Click **Enable microphone** and speak. The mouth follows your voice.
4. In OBS, install the free Spout2 plugin first (OBS does not have it
   by itself; the **Spout2 (OBS)** card has a one-click download for
   the small setup file), then add a **Spout2 Capture** source and pick
   `PNGTuber avatar 1`. Set its Composite mode to *Default* (not
   *Opaque*).
5. Open **Backup** and press **Save a backup now**.

The full guide is `READ-ME-FIRST.txt`, inside the app and in this
repository. The button **How to use the app** in the studio opens it.
It starts with a map of every card, then the common jobs: change your
own avatar, make a second character, add another person's avatar for a
Discord call, and make the window smaller.

## Updates

The app asks GitHub for the newest version at start and every six hours.
When a newer one is ready, the **Test and reset** card opens by itself, a
message says so, and the card head wears a red **update** mark. The **Get
the new version** button opens the Releases page. The check works while
this repository is public.

## Sample model

Dire Sheep is a demo that ships with the app, and the art belongs to its
owner. A red **SAMPLE ONLY** mark is painted into those pictures, so it
travels with them. Do not stream it.

The mark lives in the picture, not in a layer over it. When you put your own
pictures into a model, they show as they are, with nothing on top. Mint,
Nova, Astrid and Leon are the app's own art and carry no mark.

## Discord calls

A free helper app, PNG Tuber Animator Link, moves the guest avatars
(Voices 2, 3 and 4) when people talk in your Discord call. It is in a
private test, so you cannot download it here yet.

To ask for it:

1. Sign in to GitHub. A free account is enough.
2. Click **[Ask for the Link app](../../issues/new?template=link_app_request.yml)**.
3. Type your Discord name and press **Submit new issue**.
4. When you get access, download the Link Setup file from its Releases
   page and run it.

## Feedback

In the studio, open **Test and reset** and press **Report a problem**. Your
browser opens this page. Or use **Issues** at the top of this page:

- **Bug report** - something does not work.
- **Feature request** - something you would like to have.
- **Link app request** - ask for the free app for Discord calls.

The app writes a log file. In the studio, open **Test and reset** and press
**Save log file**. The app puts a text file on your Desktop. Drag it into
your report. It says what the app did. Your pictures are not in it.

## Build from source

You need Node.js 22 on Windows.

```
npm install
npm run build:win
npm run build:installer
```

The Spout2 sender needs the Spout2 SDK in `vendor/Spout2` and
`npm run build:spout`. The SDK is not in this repository; get it from
https://github.com/leadedge/Spout2

## Licence

`LICENSE-APP.txt` in this repository.
