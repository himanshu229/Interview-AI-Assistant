# Application architecture

## Process boundaries

```text
React renderer (local UI, media controls, Zustand)
       | typed commands                 ^ session and answer events
       v                                |
Sandboxed preload (contextBridge: window.desktop)
       | ipcRenderer.invoke             ^ validated replies, scoped listeners
       v                                |
Electron main (window, tray, IPC validation, session state)
       |-- Key validation -> Secure Enclave (macOS) or DPAPI (Windows)
       |-- Local preferences and speech synthesis
       `-- OpenAI SDK -> Models, Responses and Audio Transcriptions
```

[Main entry](./src/main/index.ts) owns a single desktop instance. It loads built HTML from disk in production. Development alone can use a loopback Vite URL. The browser window has sandboxing, context isolation and web security enabled, with Node integration disabled. Navigation, new windows and webviews are blocked. The production content security policy disallows renderer network connections. The development configuration permits local hot reload.

The main process creates a fixed-size 620 × 580 window in logical pixels and disables resizing, maximization and fullscreen. Older saved width and height fields are ignored.

## IPC contract

[Shared types](./src/shared/contract.ts) define command payloads, return types and events. [Preload](./src/preload/index.ts) exposes named methods, not a generic channel, filesystem, `ipcRenderer` or event object. Subscriptions return cleanup functions.

[IPC handlers](./src/main/ipc.ts) verify the sender, top-level frame and loaded URL. Each command accepts one validated payload (including `undefined` for no-argument calls). [Schemas](./src/main/validation.ts) enforce strict objects, bounds, enums, unique formats, identifiers and bounded WebM data. A second simultaneous invocation of the same command is rejected.

| Commands | Main-process responsibility |
| --- | --- |
| `snapshot`, `saveSettings` | Return non-key application state; validate and persist preferences |
| `setSettingsOpen` | Use full opacity for Settings and restore saved opacity for Setup and Session |
| `openAIStatus`, `manageOpenAI` | Return startup status; validate and save a new key, retry a failed reconnect, or confirm deletion |
| `startSession`, `controlSession` | Persist setup; start, pause, resume or end the current session |
| `ask` | Combine trusted session state with one question and stream text tagged with its request ID |
| `microphone`, `transcribe` | Request explicit consent and OS access; process an explicitly approved audio clip |
| `speak`, `stopSpeech` | Generate local speech or abort pending synthesis |
| `closeWindow` | Close the window, confirming first if a session is open |

The main process returns a success value or a safe error description. Preload converts failed replies to rejected promises. Raw provider and OS exceptions are not sent to the UI; OpenAI messages are redacted before display. Session changes and answer fragments use `sessionChanged` and `answerDelta`. `tokenUsageChanged` updates the local cumulative count in Settings.

## Session lifecycle

[SessionManager](./src/main/session.ts) owns the session ID, configuration and running or paused state. Sessions have no time limit and remain open when minimized. Pause and end abort pending session operations; resume keeps the same session and lets the user ask again. Closing an active session prompts before quitting. Shutdown disposes the tray and aborts pending operations.

## Renderer

- [Application shell](./src/renderer/src/main.tsx) renders the draggable title bar, window controls and active screen. [Zustand](./src/renderer/src/store.ts) holds the desktop snapshot, settings visibility and application errors.
- [Setup](./src/renderer/src/Setup.tsx) edits the session draft in a single column. [Settings](./src/renderer/src/Settings.tsx) is the only place to configure OpenAI and also manages shortcuts and privacy. Opening settings preserves the underlying workspace or setup draft.
- [Workspace](./src/renderer/src/Workspace.tsx) owns the question, current response and microphone/speaker controls. It matches stream IDs and batches rendering using animation frames.
- [Answer](./src/renderer/src/Answer.tsx) loads on demand. Markdown skips raw HTML and disables links and images. Only Highlight.js output is inserted as highlighted markup. Code is copied as plain text, never executed.

## OpenAI and credentials

[Settings](./src/renderer/src/Settings.tsx) submits a newly entered password-field value once through typed IPC and clears it on submission. A compromised renderer could observe that entry; the saved key is never sent to or retrievable by the renderer. Main retains the verified key and model catalog in memory for the active app process and clears them on deletion.

[Storage](./src/main/storage.ts) sends key material to the macOS [vault helper](./src/main/native/key-vault.swift) over process pipes, never arguments or the environment. The helper uses Secure Enclave P-256 key agreement, HKDF-SHA256 and AES-GCM; only an opaque hardware-wrapped private key, the ephemeral public key and authenticated ciphertext are saved. It does not save to Keychain. Windows uses Electron `safeStorage` with DPAPI. There is no plaintext fallback; these measures protect stored files, not against malicious software running with the same account privileges on an unlocked device. Non-secret preferences are stored separately.

[OpenAI integration](./src/main/openai.ts) constructs the client in main with an explicit OpenAI endpoint and bounded timeouts. SDK retries and logging are off; the app logs only credential-redacted error metadata and backs off only for explicit temporary rate limits before any answer text is shown. Model discovery uses the account's model list. Family filters exclude known non-text or incompatible variants; a changed selection must come from the retrieved list. The list does not fully describe endpoint capabilities. Temperature is sent only for recognized sampling-capable families.

Each submission uses the Responses API with streaming and `store: false`. Instructions specify answer length and style, company and job description context, natural language, technical defaults, code on request, and STAR for scenario or behavioral questions. No previous questions are included. Completed, incomplete, refused, interrupted and failed streams are handled. `store: false` is not a promise about OpenAI's broader data retention policies.

## Audio

Only the trusted desktop frame can request audio input, and only after explicit authorization. The [microphone](./src/renderer/src/audio/Microphone.tsx) requests an audio-only stream when Record is pressed. A Web Audio analyser drives the level meter. MediaRecorder produces WebM/Opus in memory. Hiding the window or reaching three minutes stops recording and holds the clip without transmitting it. Transcription uses an available OpenAI speech recognition model. The result is appended to the editable question, not submitted.

The [speaker](./src/renderer/src/audio/Speaker.tsx) requests bounded chunks from the OS voice, not OpenAI. Main passes text via standard input, reads the synthesized WAV and removes its temporary directory. The renderer uses an audio element, optional `setSinkId`, volume control and short-lived blob URLs. Switching audio modes releases the previous mode's resources.
