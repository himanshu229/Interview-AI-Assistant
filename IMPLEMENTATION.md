# Phase 1 implementation

## Delivered behavior

| Area | Implementation |
| --- | --- |
| Setup | Interview context, Bullet points/Script + bullets/Full script style, Short/Balanced/Detailed length, and conversational language On or Off |
| Workspace | Header with Microphone and System Audio icons followed by the `MM:SS` end-session button, editable question, streamed answer and transcript review. Sessions remain unlimited. |
| Questions and answers | Enter submits typed text; Shift+Enter inserts a line. The always-visible transcript shows both audio sources, and Ctrl/Cmd+Enter requests an answer from recent conversation. The response panel contains only answer content, loading feedback or errors. |
| Settings | Screen opacity, capture protection, microphone device, default system-audio source, OpenAI connection, answer model, transcription model and configurable workspace shortcuts. |
| Audio | Independent microphone and system-audio capture, separate WebM transcription segments, source-specific status, session cleanup and device persistence. Text-to-speech and playback controls are removed. |
| Desktop | Single instance, fixed 520 × 480 window, compact title bar controls, safe close, hide/show shortcut and floating restore icon in place of Dock/taskbar/tray entries, DMG and NSIS packaging |
| Failures | Input validation, missing or invalid key, unavailable model, access, quota, rate limits, connection and timeout errors, audio permissions, device failures and interrupted responses |

## Source and build files

| Location | Files and purpose |
| --- | --- |
| Root | [package.json](./package.json), [package-lock.json](./package-lock.json), [.nvmrc](./.nvmrc), [.gitignore](./.gitignore), [tsconfig.json](./tsconfig.json) |
| Build | [electron.vite.config.ts](./electron.vite.config.ts), [electron-builder.yml](./electron-builder.yml), [build/](./build/) (`icon.svg`, `icon.png`, `entitlements.mac.plist`) |
| [src/main/](./src/main/) | `index.ts` window lifecycle and hide/show shortcut, `ipc.ts` handlers and capture permissions, `validation.ts` schemas, `session.ts` lifecycle, `storage.ts` preferences and encryption, `openai.ts` requests |
| [src/main/native/](./src/main/native/) | `key-vault.swift` compiled into the macOS Secure Enclave helper |
| [src/shared/](./src/shared/) and [src/preload/](./src/preload/) | `contract.ts` and `index.ts` for the typed desktop API |
| [src/renderer/](./src/renderer/) | `index.html` entry and production security policy |
| [src/renderer/src/](./src/renderer/src/) | `main.tsx`, `store.ts`, `ui.tsx`, `styles.css`, `Setup.tsx`, `Workspace.tsx`, `Settings.tsx`, `Answer.tsx` |
| [Audio components](./src/renderer/src/audio/) | `AudioControls.tsx`, `AudioCapture.tsx`, `DeviceSelect.tsx` |
| Documentation | [README](./README.md), [Setup](./SETUP.md), [Architecture](./ARCHITECTURE.md), this implementation guide and [Progress](./PROGRESS.md) |

## Technical decisions and limits

- The app uses Electron's built-in Node runtime, not a local web service. Node 24 and npm are development/build prerequisites only.
- A new key lives briefly in the inline password field and reaches main through a single validated command. The field clears on submission; a stored key is never sent back to the renderer. Key changes take effect immediately after verification, and valid preference edits save automatically. Rapid edits are serialized; a failed write restores the last saved values and displays an error. Local settings are written via a temporary file and rename.
- Previously saved dimensions no longer determine the window size. Other settings are preserved, and content scrolls vertically when needed.
- Setup accepts 120 characters each for company and role, 4,000 for instructions, and 8,000 for the job description. Older preferences migrate to a single response length and retain the natural-language choice. Saved Direct, Structured and Example-led styles become Bullet points, Script + bullets and Full script. Questions are limited to 12,000 characters. Short, Balanced and Detailed guide answer length without setting an app-level output-token cap. Provider limits still apply. Legacy output-token and focus/pause shortcut settings are dropped on the next save.
- Supported GPT-4o and GPT-4.1 model families use a fixed temperature of 0.6. For other models the app omits the parameter. The old local token budget and counter have been removed: a standard OpenAI API key does not expose a remaining-token balance. Older budget, count and temperature values are dropped when preferences are next written.
- Responses use the current configuration and question only. There is no session history or automatic session recovery. The saved setup does not include questions, answers or recordings.
- OpenAI HTTP and streamed errors are captured in the main process. The original SDK error or provider payload is retained as the error cause, not dumped to logs or sent over IPC. Logs include the HTTP status, provider error code, error type and `x-request-id` when available. The UI shows the provider's message with API keys redacted and adds guidance where appropriate.
- Only a reported `rate_limit_exceeded` is retried: up to three retries with 1-, 2- and 4-second minimum delays, respecting longer `Retry-After` or `retry-after-ms` values within the overall request deadline. Backoff stops on cancellation and never replays text already shown. `insufficient_quota` surfaces billing guidance immediately and is never retried. A bare HTTP 429 does not trigger a retry.
- Highlight.js common grammars cover JavaScript, TypeScript, React/JSX/TSX, Java, Python, SQL and other languages. Short unlabeled blocks use automatic detection; unknown grammars remain readable, copyable plain text.
- Sessions remain unlimited and the header timer counts elapsed time from the main-process start timestamp. End Session clears the session and lets renderer cleanup release media tracks.
- On macOS, the main window uses Electron's `floating` level and stays visible across normal desktop Spaces by default. Launching or showing it does not explicitly activate it; click the assistant to give it keyboard focus. Manual hide, minimize, and close are respected. Windows behavior, window dimensions, and opacity are unchanged. This does not cover exclusive fullscreen apps or change screen-sharing behavior.
- Ctrl/Cmd plus an arrow moves the focused assistant one step on a 3 × 3 grid within the current display's work area. The shortcut is not registered globally and does not change window size or opacity.
- **Ctrl/Cmd+C** focuses the question field when nothing is selected; copying selected text still works. **Ctrl/Cmd+D** clears the question. **Ctrl/Cmd+Delete** clears only the response and discards any later text from that request without cancelling it.
- Microphone capture uses the saved `getUserMedia` device and starts after the active-session permission flow. System audio uses Electron desktop capture: Windows loopback requires a display source, whose video track is stopped immediately; macOS uses the native display picker and requires macOS 14.2+. The System Audio waveform icon starts off and requires a click to start capture.
- Audio is divided into independent 20-second WebM clips. OpenAI transcription model availability is checked against the connected account; model selection is persisted. Source-labeled transcripts stay in the workspace until the session ends. **Add to question** copies a clip into the editable field; **Ctrl/Cmd+Enter** requests an answer using recent completed transcripts. Transcripts are never submitted for an answer automatically.
- Microphone access and system-audio permissions vary by machine and OS. The current build was type-checked on macOS, but the live microphone and system-audio paths require validation on target hardware and a connected OpenAI project. The code does not claim unsupported or unverified OS capture as working.
- Capture protection uses Electron's platform API. It defaults off for new profiles; saved settings are respected. It cannot guarantee exclusion on macOS ScreenCaptureKit or all Windows sharing tools. Opacity is separate: Settings is always fully opaque; Setup and Session use the saved value (default 90%). Hiding the window is separate from capture protection and does not hide the running process.

See [Progress](./PROGRESS.md) for the distinction between implementation, local verification and outstanding release work.
