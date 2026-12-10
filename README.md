# Gentle Break Nudge

A desktop wellbeing helper that watches your breathing rate through your webcam while you work and suggests a short break when it runs faster than your own usual for a while, or when it has been a long time since your last break.

Built for the Presage SmartSpectra SDK Challenge: Round Two (DEV). It uses the live **breathing rate** signal from the SmartSpectra SDK. It is a wellbeing helper only. It does not diagnose, treat or monitor any health condition.

## What it does

1. **Consent first.** Before the camera can start, you see a plain-language consent screen. A “Camera on” badge with a Stop button stays visible while the camera is in use.
2. **Learns your baseline.** After you press Start, it spends one minute learning your usual breathing rate (the median of the readings).
3. **Tension nudge.** If your recent breathing (average of the last five readings) stays above your baseline for one minute, a full-screen dim appears with a slow breathing circle (4 seconds in, 6 seconds out).
4. **Backup timer.** If 45 minutes pass without a break, you get the same screen with a stretch-and-rest message.
5. **You stay in control.** Dismiss (“I’m taking a break”), Snooze 5 minutes, Pause monitoring, and a Low/Medium/High sensitivity setting.

Sensitivity sets how far above your baseline counts as elevated: Low is 25%, Medium 15%, High 10%. A reading must also be at least 2 breaths per minute above baseline.

## Requirements

- Windows, macOS or Linux supported by the SmartSpectra Node.js SDK (developed and tested on Windows x64)
- Node.js 22.12 or newer (Node 24 LTS recommended)
- Git
- A webcam that delivers at least 25 frames per second, plus good front lighting
- A SmartSpectra API key from https://physiology.presagetech.com/ (not needed for simulation mode)

## Setup

```bash
git clone https://github.com/https://github.com/oyewolephilip/gentle-break-nudge
cd gentle-break-nudge
npm install
```

The first `npm install` is large, because the SDK downloads its native runtime for every platform.

Create your private key file from the example:

```bash
# Windows PowerShell
Copy-Item config.example.js config.local.js
# macOS / Linux
cp config.example.js config.local.js
```

Open `config.local.js` and replace `YOUR_API_KEY_HERE` with your API key, keeping the quotes. `config.local.js` is listed in `.gitignore`, so it is never committed.

## Run

Use a normal terminal, not the VS Code integrated terminal. VS Code sets `ELECTRON_RUN_AS_NODE=1`, which makes the app exit immediately.

```bash
npm start
```

Press **Start** to begin a live session. Sit about an arm’s length from the camera, facing a light source, and stay fairly still. The breathing number appears after roughly 30 seconds.

## Try it without a camera or API key (for reviewers)

The app also has a simulation mode with fake breathing readings, so the nudge flow can be tried on any machine.

1. Copy `config.example.js` to `config.local.js` and leave the placeholder in place (the app needs the file to exist).
2. Run `npm start`.
3. Press **Ctrl+Shift+S**, accept the consent screen, and wait one minute while it learns the baseline.
4. Press **Ctrl+Shift+T** to switch the fake breathing to “tense”. After about a minute the nudge screen appears.
5. Press Ctrl+Shift+T again to return to calm, or Ctrl+Shift+S to end the simulation.

Simulation never touches the camera or the SDK. The live demo video shows the real signal.

## How it works

| File | Role |
| --- | --- |
| `nudge.js` | New code for this project: consent, baseline, nudge rules, timer, snooze/pause, sensitivity, and the on-screen UI |
| `renderer.js` | From the SmartSpectra Electron quickstart, with small hooks into `nudge.js`, a lower-resolution camera request (640x480), and the live charts switched off to save CPU |
| `main.js`, `index.html`, `styles.css` | From the quickstart |
| `config.example.js` | Template for your private API key file |

The SDK’s `metrics` event delivers breathing rate values. `renderer.js` passes each value to `Nudge.onBreathing()`, and `nudge.js` decides when a nudge is due. The core rule is in `tick()` in `nudge.js`.

This project builds on the SmartSpectra Electron quickstart from Presage Technologies (https://smartspectra.presagetech.com/docs/nodejs). File headers from the quickstart are kept.

## Consent and Data Handling

**Camera consent.** The camera is never started until you accept the consent screen and press Start. The screen explains what the camera is for, that nothing is secretly recorded, and that you can stop at any time. A “Camera on” badge with a Stop button is shown for as long as a session runs. You can withdraw consent at any time from the “Withdraw camera consent” link in the settings panel, and you will be asked again before the next start.

**What the app stores.** Only two small settings, on your own computer, in the app’s local storage: whether you accepted the consent screen, and your sensitivity choice. The app does not save video, images, breathing readings, or session history. When you press Stop or close the app, readings are gone.

**What the app shares.** The app has no server, account or database of its own and does not upload your video or readings. The SmartSpectra SDK it embeds sends telemetry to Presage by default, described below.

**Retention and deletion.** There is no retained data beyond the two settings above. “Withdraw camera consent” clears the consent setting. Removing the app’s local storage removes the sensitivity setting.

**SmartSpectra SDK and telemetry.** Camera frames are passed to the SmartSpectra SDK, which calculates the breathing readings. According to Presage’s Telemetry and Privacy page in the SmartSpectra docs, the SDK sends aggregate session summaries to Presage by default: SDK version, platform, OS version, device model, CPU architecture, session outcome, frame-rate and startup performance statistics, counts of lighting or motion warnings, a coarse error code if a session fails, and a timestamp. Presage states that this telemetry does not include raw video or image frames or measured physiological values. Requests are authenticated, so Presage can associate them with the SDK account and they are not anonymous. Retention is governed by Presage’s policies. This app does not run the SDK’s device readiness checks, so no readiness reports are sent. Telemetry can be turned off with the SDK’s enableTelemetry setting; this app currently leaves the default on.

**Optional AI services.** None. The app does not use LLM or other AI services, and does not use the SDK’s optional insights features.

**Not medical.** Gentle Break Nudge is not a medical device. It makes no diagnosis, treatment or health-monitoring claims, and its suggestions are everyday break reminders.

## Troubleshooting

| Message or symptom | Likely cause and fix |
| --- | --- |
| `FrameRateTooLow` | The camera is giving fewer than 25 fps. Add front lighting, plug in the laptop, close other apps, and try a faster computer or an external webcam. |
| `Authentication failed` | Missing or mistyped key in `config.local.js`. |
| App exits immediately | You launched it from the VS Code terminal. Use a normal terminal. |
| Build error about `config.local.js` | Create it from `config.example.js` (see Setup). |
| `LoadLibrary failed` (Windows) | Run `npm install` again so the Windows runtime package is present. |

## Limits

- Breathing rate from video needs a steady face and decent light. Strong movement or dim rooms can stop readings.
- The baseline is a one-minute estimate, so it is rough. Use Pause or the sensitivity setting if nudges feel too frequent or too rare.
- Developed and tested on Windows.
