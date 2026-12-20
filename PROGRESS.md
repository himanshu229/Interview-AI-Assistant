# Phase 1 progress

## Completed

- Implemented the standalone Electron application, sandboxed preload bridge and React desktop screens.
- Added local preferences, OS-protected key handling, OpenAI model discovery, streamed answers and highlighted code.
- Added independent microphone and system-audio capture controls with OpenAI transcripts shown as one inline paragraph.
- Added persisted audio-device and transcription-model settings, plus explicit transcript review before adding text to a question.
- Moved the microphone and system-audio icons into the header before the end-session button, which displays elapsed `MM:SS` from `00:00`.
- Made the macOS window float above normal applications across desktop Spaces without activating it on launch or adding new settings.
- Made the Windows window stay above other applications too (topmost re-applied on show, restore and blur). Not yet verified on a Windows machine.
- Simplified the response panel and question controls while preserving the existing OpenAI answer request flow.
- Added configurable global workspace shortcuts, including clearing the transcript or response and scrolling answers. New answers start at the top. Enter submits only in the question field. Both audio sources request English transcription.
- Simplified setup to one column with Start Session below the interview form. OpenAI configuration is available only in Settings.
- Set the fixed window size to 520 × 480 and retained the dark-purple visual style.
- Replaced the native key dialog and manual connection test with inline key entry, validation before saving, and automatic reconnection on launch. macOS now stores the key using Secure Enclave without accessing the old Keychain credential.
- Added Short/Balanced/Detailed answer lengths, job-description context, default STAR formatting for scenarios, and adjustable window opacity.
- Grouped response style, length and natural-language choices in Setup. Simplified Settings to three ordered sections and retired the local token budget and temperature slider.
- Configured Electron Builder for macOS and Windows. Added the setup, architecture and implementation guides.
- Added screenshot analysis: Cmd/Ctrl+Shift+S for the full display and Ctrl+Shift+A for a dragged area, answered by the selected vision model in the existing response panel. Defaults are now Cmd/Ctrl+/ and Cmd/Ctrl+Shift+/, configurable in **Settings → Keyboard shortcuts**.

## Local verification

An isolated macOS launch of the rebuilt app confirmed the floating and all-Spaces flags, the unchanged 620 × 580 size, and an unfocused startup. App activation left the window's bounds and manually minimized state unchanged. Closing exited normally.

The build host was Apple Silicon macOS with Node 24.24.0 and Electron 45.8.1. Strict TypeScript checking and production bundling completed. The development command launched Electron and served its local renderer. The built desktop UI loaded from disk without Vite.

The setup, settings and active workspace were inspected in Electron with an isolated profile. The session configuration persisted, and the setup content fit the 840 x 640 minimum window. The native secure input control was constructed without entering a key.

Earlier Electron previews verified an unlimited session without a countdown. The current implementation now shows elapsed time and still ends only when End Session is clicked.

An Electron launch with older size preferences opened at exactly 620 × 580, with resizing, maximization and fullscreen disabled. The setup form and Start Session fit without scrolling. The title bar exposes only Settings and Close, and saving settings dropped the retired size fields.

On Apple silicon, the Swift helper encrypted and decrypted a non-secret fixture and rejected tampered ciphertext. Electron checks against an in-process model-list fixture verified rejection without saving, successful model selection, encrypted persistence, automatic reconnect after relaunch and preservation of the old macOS key file. A separate isolated profile verified failed startup, retry, and cancellation or confirmation of deletion. No live OpenAI credentials were used.

Both installers were generated in `release/`. The macOS arm64 DMG passed `hdiutil verify`; macOS reported the packaged app finished launching. The Windows installer was identified as NSIS with an x64 application payload. Both application archives include the compiled main, preload, renderer and runtime dependencies.

No test files, suites or mock AI answers were added to the app.

Prior isolated Electron runs verified the 620 × 580 window, preference migration, and the 80% default opacity and its saved override. Live quota and actual sharing-app capture behavior were not tested.

The simplified Setup and Settings passed the Node 24 build and an isolated Electron check. Start Session remained visible at 620 × 580. Offline OpenAI fixtures verified connection, saved response choices, removal of old budget fields, and temperature handling for supported and unsupported models.

## Known limitations and pending work

- Screenshot analysis passed type-checking and the production build. An isolated macOS run (one Retina display, Screen Recording granted) verified shortcut registration, the full-screen capture and token flow, the overlay covering the display with a crosshair, a dragged 400 × 280 selection, the assistant hiding during capture and returning afterwards, and the "Close Settings" guard. The OpenAI image request was not sent with a live key. Windows, multiple monitors, Escape through the global shortcut, and the macOS focus handback after selection were not verified.
- macOS requires **Screen Recording** permission for screenshots; when it is missing the app shows an error, and the app may need to be restarted after granting it. Protected content (DRM video, some secure windows) may capture as black.
- The area overlay must take focus for the crosshair and Escape to work, which briefly activates the app on macOS. Cmd/Ctrl+/ is registered system-wide, so it replaces Toggle Comment in editors such as VS Code while the assistant runs (except while Settings is open). On macOS, Cmd+Shift+/ is the system Help-menu search; if the OS refuses it, Settings marks it unavailable.
- With **Short** length, an over-limit answer is retried once, which uploads the image again.
- Preferences now include `screenshotShortcuts`; an older build will not read a preferences file saved by this version.

- The current source changes passed TypeScript checking, but live microphone capture, device switching, macOS system-audio capture, Windows WASAPI loopback, and transcription require verification on target hardware and an authorized OpenAI project.
- The transcript is a single line that follows the newest words. Clips now end at a 0.6-second pause instead of every 8 seconds, silent clips are not uploaded, and a phrase heard by both the microphone and system audio is shown once. During continuous speech a dimmed preview of the words so far is refreshed every 1.5 seconds; it is not true word-by-word streaming, and its real-world delay depends on OpenAI response time. The loudness threshold has not been tuned on Windows or with quiet microphones.
- Microphone and System Audio turn on automatically once the session starts; either can be turned off or on again from its header icon. Access is checked at Start Session, and the OS prompts only the first time.
- Windows loopback uses a primary display source to obtain the system-audio track. The video track is stopped immediately and no frames are stored or sent to OpenAI, but this implementation still uses Electron's display-capture path.
- macOS system-audio capture requires macOS 14.2 or later and the one-time System Audio Recording permission (CoreAudio Tap, no picker). Verified on macOS 27.2 with Electron 45 that loopback returns a live `System audio` track without a picker, and that Start Session runs the access check and probe before creating the session. By design, sessions are refused on macOS older than 14.2 (no system audio), and the microphone is opened once before the session so a blocked Windows privacy setting is caught (not yet tested on Windows). Not yet verified: Windows, the first-time macOS prompts on a fresh install, and auto-enabled transcription with a live OpenAI key. macOS may require an app restart after granting Screen Recording.
- No live OpenAI credentials were used. Account-specific model access, actual streamed answers, encrypted key round trips and transcription have not been verified with a real account.
- Windows was cross-packaged on macOS, not installed or run on Windows. The local builds are not publisher-signed or notarized.
- A nonfatal macOS Electron helper resource warning appeared during local launches; sandboxing remains enabled. Model availability changes over time. The models endpoint does not advertise complete parameter support. Window capture exclusion is not universal.

## Answer latency

- Short answers stream immediately instead of appearing only after completion, and the over-75-word rewrite request is gone.
- Configurable reasoning effort (Auto by default) for GPT-5 and o-series models, with a one-time fallback to the model default.
- Session instructions are built once and sent with a session `prompt_cache_key`; the OpenAI client is reused and requests use Electron `net.fetch` for long-lived connections.
- The Markdown renderer is preloaded, unlabelled code is auto-highlighted only after streaming, and a Generating indicator shows while text arrives.
- Transcript answers send one minute and about 2,000 characters of context instead of two minutes and up to 12,000; questions starting with fillers such as "Actually," are recognized.
- Screenshots above 1.5 MB as PNG are sent as quality-90 JPEG.
- Verified with a scripted transport (streaming, usage capture, effort fallback) and a local launch. Live latency was not measured because this development network blocks the OpenAI API; `scripts/benchmark-answers.mts` measures it with a real key.

## Prepared answers

- Setup accepts a PDF of the user's own answers (Upload, Delete; delete and upload again to change it). Text is extracted locally with `unpdf` (PDF.js), validated (20 MB, 300 pages, 60,000 characters, text required) and saved to `answers.json`.
- Covered questions reuse the user's wording; an example is added only when requested and missing; other answers are labeled *Not from your answers*.
- Verified PDF extraction, empty-text and invalid-PDF handling inside Electron, prompt construction, and that `unpdf` is packaged in `app.asar`. Live answers were not tested because this network blocks the OpenAI API.

## Next steps

Configure an authorized API project in Settings and confirm the live service and audio flows on the intended devices. Validate system audio on Windows and macOS, including permission denial, source cancellation and device removal. Before distribution, validate the installed app on both platforms, review the Mac helper warning on a signed build, sign the release artifacts and notarize the macOS build.
- Move-window shortcuts (Ctrl/Cmd+Arrow) are now system-wide via `globalShortcut` in [index.ts](./src/main/index.ts), like hide/show, so they work while another app is focused; they override text navigation in other apps while the assistant runs. Refused variants fall back to in-app handling. Screenshot shortcuts using `mod` now register both Cmd and Ctrl on macOS (`toAccelerators` in [screenshot.ts](./src/main/screenshot.ts)). Settings lists Keyboard shortcuts before Audio capture.
