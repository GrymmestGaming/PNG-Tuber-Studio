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
4. In OBS, install the free Spout2 plugin, then add a **Spout2 Capture**
   source and pick `PNGTuber avatar 1`. Set its alpha to
   *Converted Premultiplied Alpha (legacy)*.
5. Open **Backup** and press **Save a backup now**.

The full guide is `READ-ME-FIRST.txt`, inside the app and in this
repository. The button **How to use the app** in the studio opens it.

## Updates

The app asks GitHub for the newest version at start and every six hours.
When a newer one is ready, the **Test and reset** card opens by itself, a
message says so, and the card head wears a red **update** mark. The **Get
the new version** button opens the Releases page. The check works while
this repository is public.

## Sample models

Mochi, Mint and Nova are the three starter models. Dire Sheep is the sample
in the first start. They wear a red **SAMPLE ONLY** stamp while they still
draw the app's own art. They are a demo: do not stream them. The stamp goes
as soon as one of your own pictures is in that model. The app looks at the
pictures, so a model with your art never gets a stamp.

## Feedback

In the studio, open **Test and reset** and press **Report a problem**. Your
browser opens this page. Or use **Issues** at the top of this page:

- **Bug report** - something does not work.
- **Feature request** - something you would like to have.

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
