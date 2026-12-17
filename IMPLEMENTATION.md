# Phase 1 implementation

## Delivered behavior

| Area | Implementation |
| --- | --- |
| Setup | Company and position, side-by-side job description and custom instructions, and one response length: Short, Balanced, or Detailed |
| Workspace | Company and position in the header; editable question, streamed answer, progress feedback, audio toolbar, pause/resume and end confirmation. No session time limit. |
| Answers | Enter submits, Shift+Enter inserts a line. The current answer is replaced on a new submission. Code blocks support copy and expand/collapse. |
| Settings | Connect and select a model, track a local token budget, and adjust language preferences, shortcuts, opacity and capture protection |
| Audio | Explicit microphone permission and recording, input meter, device selection, editable transcription, local read-aloud, stop and volume |
| Desktop | Single instance, fixed 620 × 580 window, icon-only title bar controls, safe close, tray/menu bar, normal process visibility, DMG and NSIS packaging |
| Failures | Input validation, missing or invalid key, unavailable model, access, quota, rate limits, connection and timeout errors, audio permissions, device failures and interrupted responses |

## Source and build files

| Location | Files and purpose |
| --- | --- |
| Root | [package.json](./package.json), [package-lock.json](./package-lock.json), [.nvmrc](./.nvmrc), [.gitignore](./.gitignore), [tsconfig.json](./tsconfig.json) |
| Build | [electron.vite.config.ts](./electron.vite.config.ts), [electron-builder.yml](./electron-builder.yml), [build/](./build/) (`icon.svg`, `icon.png`, `entitlements.mac.plist`) |
| [src/main/](./src/main/) | `index.ts` window and tray, `ipc.ts` handlers, `validation.ts` schemas, `session.ts` lifecycle, `storage.ts` preferences and encryption, `openai.ts` requests, `native.ts` OS actions |
| [src/main/native/](./src/main/native/) | `key-vault.swift` compiled into the macOS Secure Enclave helper; `speech-win.ps1` bundled for local Windows speech |
| [src/shared/](./src/shared/) and [src/preload/](./src/preload/) | `contract.ts` and `index.ts` for the typed desktop API |
| [src/renderer/](./src/renderer/) | `index.html` entry and production security policy |
| [src/renderer/src/](./src/renderer/src/) | `main.tsx`, `store.ts`, `ui.tsx`, `styles.css`, `Setup.tsx`, `Workspace.tsx`, `Settings.tsx`, `Answer.tsx` |
| [Audio components](./src/renderer/src/audio/) | `AudioControls.tsx`, `DeviceSelect.tsx`, `Microphone.tsx`, `Speaker.tsx` |
| Documentation | [README](./README.md), [Setup](./SETUP.md), [Architecture](./ARCHITECTURE.md), this implementation guide and [Progress](./PROGRESS.md) |

## Technical decisions and limits

- The app uses Electron's built-in Node runtime, not a local web service. Node 24 and npm are development/build prerequisites only.
- A new key lives briefly in the inline password field and reaches main through a single validated command. The field clears on submission; a stored key is never sent back to the renderer. Key changes take effect immediately after verification, and valid preference edits save automatically. Rapid edits are serialized; a failed write restores the last saved values and displays an error. Local settings are written via a temporary file and rename.
- Previously saved dimensions no longer determine the window size. Other settings are preserved, and content scrolls vertically when needed.
- Setup accepts 120 characters each for company and role, 4,000 for instructions, and 8,000 for the job description. Older preferences migrate to a single response length and move the natural-language preference to Settings. Questions are limited to 12,000 characters. The response limit is 64-16,384 output tokens, default 2,048; provider limits still apply.
- Main records the provider's `total_tokens` from terminal Responses events and token-based transcriptions. It persists the cumulative count locally and publishes updates to Settings. Remaining tokens are the configured local budget minus those counted tokens, floored at zero. It is not a billing or rate-limit balance, does not enforce a cap, and excludes requests without reported token totals.
- Responses use the current configuration and question only. There is no session history or automatic session recovery. The saved setup does not include questions, answers or recordings.
- OpenAI HTTP and streamed errors are captured in the main process. The original SDK error or provider payload is retained as the error cause, not dumped to logs or sent over IPC. Logs include the HTTP status, provider error code, error type and `x-request-id` when available. The UI shows the provider's message with API keys redacted and adds guidance where appropriate.
- Only a reported `rate_limit_exceeded` is retried: up to three retries with 1-, 2- and 4-second minimum delays, respecting longer `Retry-After` or `retry-after-ms` values within the overall request deadline. Backoff stops on cancellation and never replays text already shown. `insufficient_quota` surfaces billing guidance immediately and is never retried. A bare HTTP 429 does not trigger a retry.
- Highlight.js common grammars cover JavaScript, TypeScript, React/JSX/TSX, Java, Python, SQL and other languages. Short unlabeled blocks use automatic detection; unknown grammars remain readable, copyable plain text.
- The microphone and speaker are mutually exclusive. Device and volume choices belong to the active audio controls. Recording is capped at three minutes per clip; IPC rejects audio above 20 MiB. Disabling input, opening settings or leaving the active session discards unsubmitted audio.
- Local speech depends on the system voice, OS tools and device support. Permission and output availability vary by machine. The app neither records the system mix nor automatically submits transcripts.
- Capture protection uses Electron's platform API. It defaults on for new profiles; saved settings are respected. It cannot guarantee exclusion on macOS ScreenCaptureKit or all Windows sharing tools. Opacity is separate: Settings is always fully opaque; Setup and Session use the saved value (default 80%). The process and tray remain visible.

See [Progress](./PROGRESS.md) for the distinction between implementation, local verification and outstanding release work.
