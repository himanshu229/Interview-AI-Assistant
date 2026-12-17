# Application architecture

## Process boundaries

```text
React renderer (local UI, media controls, Zustand)
       | typed commands                 ^ session and answer events
       v                                |
Sandboxed preload (contextBridge: window.desktop)
       | ipcRenderer.invoke             ^ validated replies, scoped listeners
       v                                |
Electron main (windows, desktop shortcut, IPC validation, session state)
       |-- Key validation -> Secure Enclave (macOS) or DPAPI (Windows)
       |-- Local preferences, media permissions and display capture
       `-- OpenAI SDK -> Models, Responses and Audio Transcriptions
```

[Main entry](./src/main/index.ts) owns a single desktop instance. It loads built HTML from disk in production. Development alone can use a loopback Vite URL. The browser window has sandboxing, context isolation and web security enabled, with Node integration disabled. Navigation, new windows and webviews are blocked. The production content security policy disallows renderer network connections. The development configuration permits local hot reload.

The main process creates a fixed-size 520 × 480 window in logical pixels and disables resizing, maximization and fullscreen. Older saved width and height fields are ignored.

The main window is omitted from the macOS Dock and Windows taskbar. Ctrl/Cmd+Shift+H swaps it with a small, draggable restore window on the current display. That window's only authorized command restores the main window; it does not have access to session data or media permissions.

## IPC contract

[Shared types](./src/shared/contract.ts) define command payloads, return types and events. [Preload](./src/preload/index.ts) exposes named methods, not a generic channel, filesystem, `ipcRenderer` or event object. Subscriptions return cleanup functions.

[IPC handlers](./src/main/ipc.ts) verify the sender, top-level frame and loaded URL. Each command accepts one validated payload (including `undefined` for no-argument calls). [Schemas](./src/main/validation.ts) enforce strict objects, bounds, enums, unique formats, identifiers and bounded WebM data. A second simultaneous invocation of the same command is rejected.

| Commands | Main-process responsibility |
| --- | --- |
| `snapshot`, `saveSettings` | Return non-key application state; validate and persist preferences |
| `setSettingsOpen` | Use full opacity for Settings and restore saved opacity for Setup and Session |
| `openAIStatus`, `manageOpenAI` | Return startup status; validate and save a new key, retry a failed reconnect, or confirm deletion |
| `startSession`, `endSession` | Persist interview context and answer preferences on start; end the current session and abort pending work |
| `ask` | Combine trusted session state with one question and stream text tagged with its request ID |
| `microphone`, `systemAudio` | Authorize one capture source for an active session and stop it independently |
| `transcribe` | Validate a bounded WebM clip and transcribe it with the configured speech model |
| `closeWindow` | Close the window, confirming first if a session is open |

The main process returns a success value or a safe error description. Preload converts failed replies to rejected promises. Raw provider and OS exceptions are not sent to the UI; OpenAI messages are redacted before display. Session changes and answer fragments use `sessionChanged` and `answerDelta`. Capture permission is limited to the trusted top-level frame, an active session, the enabled source and, for display capture, a user-initiated request.

## Session lifecycle

[SessionManager](./src/main/session.ts) owns the active session ID, configuration and start timestamp. Sessions have no time limit; the header's end-session button displays elapsed `MM:SS` starting at `00:00`. Sessions and enabled capture continue while hidden or minimized. Ending a session aborts pending requests and disables capture. Closing an active session prompts before quitting. Shutdown destroys the restore window, unregisters shortcuts, and aborts pending operations.

## Renderer

- [Application shell](./src/renderer/src/main.tsx) renders the draggable title bar, window controls and active screen. [Zustand](./src/renderer/src/store.ts) holds the desktop snapshot, settings visibility and application errors.
- [Setup](./src/renderer/src/Setup.tsx) edits the session draft in a single column. [Settings](./src/renderer/src/Settings.tsx) configures OpenAI and window preferences and shows the Submit question shortcut. Opening settings preserves the underlying workspace or setup draft.
- [Workspace](./src/renderer/src/Workspace.tsx) owns the question, streamed response and the session transcript in capture order. Enter submits typed text, Shift+Enter inserts a newline, and Ctrl/Cmd+Enter explicitly submits recent transcript context without modifying the question field.
- Workspace shortcuts are app-scoped. Ctrl/Cmd+C focuses the question field only when no text is selected. Clearing a response removes it from the renderer and ignores subsequent deltas from that request without aborting it.
- [Audio controls](./src/renderer/src/audio/AudioControls.tsx) operate microphone and system-audio capture independently. [Audio capture](./src/renderer/src/audio/AudioCapture.tsx) creates separate 20-second WebM clips, transcribes each source serially, and releases streams and recorders when disabled.
- [Settings](./src/renderer/src/Settings.tsx) persists the microphone device, default system-output source and transcription model. Missing saved microphones remain visible as unavailable so another device can be selected.
- [Answer](./src/renderer/src/Answer.tsx) loads on demand. Markdown skips raw HTML and disables links and images. Only Highlight.js output is inserted as highlighted markup. Code is copied as plain text, never executed.

## OpenAI and credentials

[Settings](./src/renderer/src/Settings.tsx) submits a newly entered password-field value once through typed IPC and clears it on submission. A compromised renderer could observe that entry; the saved key is never sent to or retrievable by the renderer. Main retains the verified key and model catalog in memory for the active app process and clears them on deletion.

[Storage](./src/main/storage.ts) sends key material to the macOS [vault helper](./src/main/native/key-vault.swift) over process pipes, never arguments or the environment. The helper uses Secure Enclave P-256 key agreement, HKDF-SHA256 and AES-GCM; only an opaque hardware-wrapped private key, the ephemeral public key and authenticated ciphertext are saved. It does not save to Keychain. Windows uses Electron `safeStorage` with DPAPI. There is no plaintext fallback; these measures protect stored files, not against malicious software running with the same account privileges on an unlocked device. Non-secret preferences are stored separately.

[OpenAI integration](./src/main/openai.ts) constructs the client in main with an explicit OpenAI endpoint and bounded timeouts. SDK retries and logging are off; the app logs only credential-redacted error metadata and backs off only for explicit temporary rate limits before any answer text is shown. Model discovery uses the account's model list. Family filters exclude known non-text or incompatible variants; text and transcription model choices must come from the retrieved list. The list does not fully describe endpoint capabilities. Temperature is sent only for recognized sampling-capable families.

Each submission uses the Responses API with streaming and `store: false`. Instructions specify answer length and style, company and job description context, natural language, technical defaults, code on request, and STAR for scenario or behavioral questions. No previous questions are included. Completed, incomplete, refused, interrupted and failed streams are handled. `store: false` is not a promise about OpenAI's broader data retention policies.

## Audio

The microphone uses `getUserMedia` with the saved input device. At session start the app asks for permission, then captures continuously while enabled. The system-audio button represents computer output, not playback: Windows uses Electron's `desktopCapturer` loopback path; macOS uses the native display-media picker and Electron's system-audio capture path on macOS 14.2 or later. Electron 45 uses CoreAudio Tap on macOS 14.2 and later and requires `NSAudioCaptureUsageDescription`. Unsupported platforms and denied permissions are reported instead of falling back to simulated audio.

System audio starts off. Electron's display-media API requires a user gesture, so capture starts only when the user chooses the System Audio waveform icon in the header. On Windows, Electron's loopback API requires a screen source; its video track is stopped immediately and never stored or sent to OpenAI. On macOS, the OS picker controls source and permissions. These capture paths require runtime verification on target hardware; a successful TypeScript build alone does not establish OS support.

Each source is recorded into independent 20-second WebM/Opus segments and sent to the selected transcription model. Transcript entries include source labels and timestamps and are kept in memory until the session ends. The transcript shortcut sends the latest two minutes of completed entries, bounded by the existing question length limit, through the same answer IPC as typed questions. Nothing is submitted for an answer automatically. Stopping either source aborts only that source's pending transcription; ending the session stops both. There is no text-to-speech or output playback pipeline.
