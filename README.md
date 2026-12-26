# Gentle Break Nudge

A desktop wellbeing helper that watches your **breathing rate** through your webcam while you work. It learns what is normal for you, and when your breathing runs faster than your own usual for a while, it offers a short guided break and then shows whether the break helped.

Built for the Presage SmartSpectra SDK Challenge: Round Two (DEV). It uses the live breathing rate signal from the SmartSpectra SDK (Node.js and Electron). It is a wellbeing helper only. It does not diagnose, treat or monitor any health condition.

## What makes it different from a break timer

A timer tells you when time has passed. Gentle Break Nudge checks your own body, then checks whether the break worked:

1. **Consent first.** A plain-language consent screen appears before the camera can start. A “Camera on” badge with a Stop button stays visible during every session.
2. **Learns your baseline.** After Start, it spends one minute learning your usual breathing rate (the median of the readings).
3. **Tension nudge.** If your recent breathing (average of the last five readings) stays above your baseline for one minute, a full-screen dim appears with a breathing circle.
4. **Adaptive pacer.** The circle starts near your own breathing pace and slowly eases toward a calm 10-second breath.
5. **Live feedback.** A small line chart shows your breathing falling toward a dashed “your usual” line, and the app tells you when you have settled back near it (within about 1 breath per minute for 15 seconds).
6. **Backup timer.** After 45 minutes with no break, you get the same screen with a stretch-and-rest message.
7. **Session summary.** After Stop, you see nudges, breaks taken, snoozes, and the average seconds it took you to settle. Nothing is saved.
8. **You stay in control.** Dismiss, Snooze 5 minutes, Pause monitoring, and Low/Medium/High sensitivity (25%, 15% or 10% above baseline, and at least 2 breaths per minute).

## Accessibility options

- Keyboard use throughout: Tab stays inside open dialogs, Esc dismisses, buttons work with Enter and Space
- Screen-reader labels and polite live announcements (updated at most every 5 seconds)
- High contrast, larger text option
- Optional soft chime and optional spoken guidance (both off or on in the settings panel)
- The breathing animation slows to a fixed pace when your system requests reduced motion

## Requirements

- Windows x64 (developed and tested on Windows), or another platform supported by the SmartSpectra Node.js SDK
- Node.js 22.12 or newer (Node 24 LTS recommended)
- Git
- A webcam, and a SmartSpectra API key from https://physiology.presagetech.com/ (not needed for simulation mode)

## Setup

```bash
git clone https://github.com/oyewolephilip/gentle-break-nudge/tree/main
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

Open `config.local.js`, replace `YOUR_API_KEY_HERE` with your API key and keep the quotes. `config.local.js` is in `.gitignore`, so it is never committed.

## Run

Use a normal terminal, not the VS Code integrated terminal. VS Code sets `ELECTRON_RUN_AS_NODE=1`, which makes the app exit immediately.

```bash
npm start
```

Press **Start**, accept the consent screen, and keep your head, shoulders and upper chest in view. The breathing number appears after about 30 seconds. The window title shows the frame rate the camera is delivering.

## Lighting and frame rate (important)

The SDK needs at least about 20 frames per second, and warns below 25. Webcams often halve their frame rate in dim rooms, which stops a session with `FrameRateTooLow`. This app handles that automatically:

- It measures the camera for 2 seconds. If it delivers fewer than 26 fps, and the camera supports manual exposure, the app sets a short exposure so the camera holds about 30 fps, and restores automatic exposure when you press Stop.
- A short exposure makes the picture darker. If the SDK says **TooDark**, add light on your face (a lamp, a phone torch, or a window in front of you). Keep bright windows out of the frame.
- If the camera is slower than 25 fps, an orange banner tells you to add light.

## Try it without a camera or API key (for reviewers)

1. Copy `config.example.js` to `config.local.js` and leave the placeholder (the app needs the file to exist).
2. Run `npm start`.
3. Press **Ctrl+Shift+S**, accept the consent screen, and wait one minute while it learns the baseline.
4. Press **Ctrl+Shift+T** to switch the fake breathing to “tense”. After about a minute the nudge appears.
5. In simulation, the fake tension fades after about 20 seconds so you can see the live chart and the “settled” message.
6. Press Ctrl+Shift+S again, or Stop, to end the simulation and see the summary.

Simulation never touches the camera or the SDK. The demo video shows the live signal.

## How it works

| File | Role |
| --- | --- |
| `nudge.js` | New for this project: consent, baseline, nudge rules, timer, adaptive pacer, live chart, accessibility options, summary, simulation |
| `renderer.js` | From the SmartSpectra Electron quickstart, with hooks into `nudge.js`, a 640x480 camera request, adaptive exposure, a low-frame-rate banner, a frame-rate readout in the title, and the sample’s live charts switched off to save CPU |
| `main.js`, `index.html`, `styles.css` | From the quickstart |
| `config.example.js` | Template for your private API key file |

The SDK’s `metrics` event delivers breathing values. `handleMetrics` in `renderer.js` passes each value to `Nudge.onBreathing()`, and `tick()` in `nudge.js` decides when a nudge is due and tracks whether you have settled.

This project builds on the SmartSpectra Electron quickstart from Presage Technologies (https://smartspectra.presagetech.com/docs/nodejs). File headers from the quickstart are kept.

## Consent and Data Handling

**Camera consent.** The camera never starts until you accept the consent screen and press Start. The screen explains what the camera is for, that video and readings are not saved, and that you can stop at any time. A “Camera on” badge with a Stop button is visible for as long as a session runs. You can withdraw consent from the settings panel, and you will be asked again before the next start.

**What the app stores.** Only small settings on your own computer, in the app’s local storage: whether you accepted consent, your sensitivity choice, and your voice, chime and contrast preferences. The app does not save video, images, readings or session history. The session summary is shown on screen and discarded.

**What the app shares.** The app has no server, account or database of its own and does not upload your video or readings. The SmartSpectra SDK it embeds sends telemetry to Presage by default, described below.

**Retention and deletion.** There is no retained data beyond the settings above. “Withdraw camera consent” clears the consent setting, and clearing the app’s local storage removes the rest.

**SmartSpectra SDK and telemetry.** Camera frames are passed to the SmartSpectra SDK, which calculates the breathing readings. According to Presage’s Telemetry and Privacy page in the SmartSpectra docs, the SDK sends aggregate session summaries to Presage by default: SDK version, platform, OS version, device model, CPU architecture, session outcome, frame-rate and startup performance statistics, counts of lighting or motion warnings, a coarse error code if a session fails, and a timestamp. Presage states that this telemetry does not include raw video or image frames or measured physiological values. Requests are authenticated, so Presage can associate them with the SDK account and they are not anonymous. Retention is governed by Presage’s policies. This app does not run the SDK’s device readiness checks, so no readiness reports are sent. Telemetry can be turned off with the SDK’s enableTelemetry setting; this app currently leaves the default on.

**Optional AI services.** None. The app does not use LLM or other AI services.

**Not medical.** Gentle Break Nudge is not a medical device. It makes no diagnosis, treatment or health-monitoring claims, and its suggestions are everyday break reminders.

## Troubleshooting

| Message or symptom | Likely cause and fix |
| --- | --- |
| `FrameRateTooLow` (error 14) | The camera delivers too few frames per second, usually because of dim light. Add front light, plug in the laptop, close other apps. |
| `TooDark` | Not enough light reaches the face. Add a lamp or phone torch in front of you. |
| `ChestNotVisible` | Move back so your head, shoulders and upper chest are in view. |
| `Authentication failed` | Missing or mistyped key in `config.local.js`. |
| Network error (code 5) | Check your connection, VPN or antivirus web scanning, and the system clock. Press Reset, then Start. |
| App exits immediately | You launched it from the VS Code terminal. Use a normal terminal. |
| Build error about `config.local.js` | Create it from `config.example.js` (see Setup). |
| `LoadLibrary failed` (Windows) | Run `npm install` again so the Windows runtime package is present. |

## Limits

- Breathing rate from video needs a steady face, decent light and a camera that holds at least 25 fps.
- The baseline is a one-minute estimate, so it is rough. Use Pause or the sensitivity setting if nudges feel too frequent or rare.
- Adaptive exposure needs a camera and driver that allow manual exposure. Others may need extra light.
- Developed and tested on Windows with a built-in webcam.
