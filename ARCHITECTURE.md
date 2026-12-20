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
| `managePreparedAnswers` | Outside a session, pick a PDF with the native open dialog and import its text, or remove the saved answers; returns name and page/character counts only |
| `startSession`, `endSession` | Persist interview context and answer preferences on start; end the current session and abort pending work |
| `ask` | Combine trusted session state with one question and stream text tagged with its request ID |
| `analyzeScreenshot` | Redeem a one-time capture token and stream a vision answer through `answerDelta` |
| `dragWindow` | Main window only: start or stop following the cursor while the user drags an empty area |
| `finishSelection` | Selection overlay only: return the dragged rectangle or `null` to cancel |
| `microphone`, `systemAudio` | Authorize one capture source for an active session and stop it independently |
| `transcribe` | Validate a bounded WebM clip and transcribe it with the configured speech model |
| `closeWindow` | Close the window, confirming first if a session is open |

The main process returns a success value or a safe error description. Preload converts failed replies to rejected promises. Raw provider and OS exceptions are not sent to the UI; OpenAI messages are redacted before display. Session changes and answer fragments use `sessionChanged` and `answerDelta`; screenshot progress uses `screenshotEvent`. Capture permission is limited to the trusted top-level frame, an active session, the enabled source and, for display capture, a user-initiated request.

## Session lifecycle

[SessionManager](./src/main/session.ts) owns the active session ID, configuration and start timestamp. Sessions have no time limit; the header's end-session button displays elapsed `MM:SS` starting at `00:00`. Sessions and enabled capture continue while hidden or minimized. Ending a session aborts pending requests and disables capture. Closing an active session prompts before quitting. Shutdown destroys the restore window, unregisters shortcuts, and aborts pending operations.

## Renderer

- [Application shell](./src/renderer/src/main.tsx) renders the title bar, window controls and active screen. [Window drag](./src/renderer/src/windowDrag.ts) starts a drag from any non-interactive, non-text area after a 4 px threshold and sends `dragWindow` `start`/`end`; the main process moves the window to follow `screen.getCursorScreenPoint()` until `end`, blur, hide, or 60 seconds. CSS `-webkit-app-region` is not used for the main window, so dragging does not depend on OS drag regions. [Zustand](./src/renderer/src/store.ts) holds the desktop snapshot, settings visibility and application errors.
- [Setup](./src/renderer/src/Setup.tsx) edits the session draft in a single column. [Settings](./src/renderer/src/Settings.tsx) configures OpenAI and window preferences and shows the Submit question shortcut. Opening settings preserves the underlying workspace or setup draft.
- [Workspace](./src/renderer/src/Workspace.tsx) owns the question, streamed response and the session transcript in capture order. Enter submits typed text, Shift+Enter inserts a newline, and Ctrl/Cmd+Enter explicitly submits recent transcript context without modifying the question field.
- Workspace shortcuts are system-wide (`globalShortcut`) and must include Shift or Alt, except Ctrl/Cmd+Delete for Clear transcript and Ctrl/Cmd+Enter for Answer from transcript. A saved `delete` key registers Backspace on Windows, and both Backspace and fn+delete on macOS. Main focuses the window and sends `shortcutEvent`; the renderer runs the same handler for in-window key presses. Shortcut preferences version 3 migrates previous default clear bindings when they don't conflict and adds response scrolling. Clearing a response removes it from the renderer and ignores subsequent deltas from that request without aborting it.
- [Audio controls](./src/renderer/src/audio/AudioControls.tsx) operate microphone and system-audio capture independently. [Audio capture](./src/renderer/src/audio/AudioCapture.tsx) measures input loudness with a Web Audio analyser, creates separate WebM clips that end at a 0.6-second pause (at most 6 seconds; silent clips are discarded), sends a preview of the clip so far every 1.5 seconds while speech continues and the source's queue is idle, transcribes each source serially, and releases streams and recorders when disabled.
- [Settings](./src/renderer/src/Settings.tsx) persists the microphone device, default system-output source and transcription model. Missing saved microphones remain visible as unavailable so another device can be selected.
- [Answer](./src/renderer/src/Answer.tsx) loads on demand. Markdown skips raw HTML and disables links and images. Only Highlight.js output is inserted as highlighted markup. Code is copied as plain text, never executed.

## OpenAI and credentials

[Settings](./src/renderer/src/Settings.tsx) submits a newly entered password-field value once through typed IPC and clears it on submission. A compromised renderer could observe that entry; the saved key is never sent to or retrievable by the renderer. Main retains the verified key and model catalog in memory for the active app process and clears them on deletion.

[Storage](./src/main/storage.ts) sends key material to the macOS [vault helper](./src/main/native/key-vault.swift) over process pipes, never arguments or the environment. The helper uses Secure Enclave P-256 key agreement, HKDF-SHA256 and AES-GCM; only an opaque hardware-wrapped private key, the ephemeral public key and authenticated ciphertext are saved. It does not save to Keychain. Windows uses Electron `safeStorage` with DPAPI. There is no plaintext fallback; these measures protect stored files, not against malicious software running with the same account privileges on an unlocked device. Non-secret preferences are stored separately.

[OpenAI integration](./src/main/openai.ts) constructs the client in main with an explicit OpenAI endpoint and bounded timeouts. SDK retries and logging are off; the app logs only credential-redacted error metadata and backs off only for explicit temporary rate limits before any answer text is shown. Model discovery uses the account's model list. Family filters exclude known non-text or incompatible variants; text and transcription model choices must come from the retrieved list. The list does not fully describe endpoint capabilities. Temperature is sent only for recognized sampling-capable families.

Each submission uses the Responses API with streaming and `store: false`. Instructions always require simple, basic English (about CEFR B1, short sentences, technical terms explained plainly), an answer-scope rule (answer only what was asked; no unrequested definition, example, advantages, or closing summary; steps only for how-it-works or process questions), and bold highlighting of key terms and the main sentence (styled as highlighted text in the response panel), and specify answer length and style, company and job description context, natural language, technical defaults, code on request, and STAR for scenario or behavioral questions. They are built once per session (`sessionInstructions`) and sent byte-identical with `prompt_cache_key` set to the session, so OpenAI prompt caching can reuse them once they reach its minimum length; screenshot instructions are appended after that shared prefix. When prepared answers exist, their text ([answers.ts](./src/main/answers.ts), extracted with `unpdf` and stored in `answers.json`) is appended to the session instructions between markers, with rules to reuse the user's wording for covered questions, add an example only when asked, and label other answers *Not from your answers*. The text never crosses IPC; the renderer receives only the file name and counts. No previous questions are included. Every response length streams its deltas directly; Short relies on its 75-word instruction rather than a second rewrite request. `reasoning.effort` is chosen per request from the Reasoning effort setting and the model family (`chooseReasoningEffort`); a 400 rejecting it before any text streams is retried once without it. One OpenAI client is reused per key, and the main process supplies Electron's `net.fetch` so requests share Chromium's connection pool, proxy, and certificate settings instead of reconnecting after Node's 4-second idle timeout. The renderer preloads the Markdown chunk when the workspace opens and defers automatic code-language detection until streaming ends. Completed, incomplete, refused, interrupted and failed streams are handled. A connection error (not a timeout) before any text arrives is retried once after 500 ms. `store: false` is not a promise about OpenAI's broader data retention policies.

## Screenshot analysis

```text
global shortcut -> main: guards (session, Settings closed, no answer pending, vision model)
  -> hide assistant -> [area: overlay windows -> finishSelection(rect)]
  -> desktopCapturer thumbnail -> crop/scale/encode in memory -> one-time token
  -> reveal assistant (inactive) -> screenshotEvent { ready, token }
renderer Workspace -> analyzeScreenshot(token) -> OpenAI Responses (input_image) -> answerDelta
```

[Screenshot module](./src/main/screenshot.ts) owns capture, Retina-aware cropping, size limits and the selection overlay. Overlays load the same renderer bundle with `?view=selection`, use the same sandboxed preload, and can call only `finishSelection`; main checks the sender, top frame and overlay URL. The image data stays in the main process and expires after 30 seconds if unclaimed. Ending the session or closing the window aborts capture and analysis. Screenshot shortcuts are global (`globalShortcut`), validated to require Ctrl/Cmd with `/` (optionally Shift) or with Shift or Alt plus a letter, and must not overlap the hide shortcut or workspace shortcuts. Registration failures (screenshot or workspace) are reported back as `unavailableShortcuts`. They are stored in `preferences.json` as `screenshotShortcuts`.

## Audio

The microphone uses `getUserMedia` with the saved input device. Before a session is created, `checkAccess` first requires OpenAI to be ready (connected, retrying a failed startup connection once; the selected answer model listed; a transcription model available; and a live `models.retrieve` for the answer model succeeding within 15 seconds), then rejects platforms without system-audio support and requests microphone and (macOS) Screen Recording access; the renderer then opens the microphone and system audio once each; the session starts only if all succeed, and both sources then capture continuously while enabled. The system-audio button represents computer output, not playback: on Windows and macOS 14.2 or later the main process answers `getDisplayMedia` with a `desktopCapturer` screen source and `audio: 'loopback'`, so no picker is shown. Electron 45 uses CoreAudio Tap on macOS 14.2 and later and requires `NSAudioCaptureUsageDescription`. Unsupported platforms and denied permissions are reported instead of falling back to simulated audio.

System audio turns on automatically with the session. The display-media handler no longer requires a user gesture; instead main allows it only during an active session after `systemAudio(true)`, or for the single Setup probe armed by `checkAccess`. The same probe window lets the media permission handler allow one pre-session microphone open. Electron's loopback API requires a screen source; its video track is stopped immediately and never stored or sent to OpenAI. On macOS a missing System Audio Recording permission yields an already-ended track, which `openSystemAudio` reports as an access error. These capture paths require runtime verification on target hardware; a successful TypeScript build alone does not establish OS support.

Each source is recorded into independent WebM/Opus segments that end at a short pause (at most 6 seconds); segments without speech are discarded rather than uploaded and sent to the selected transcription model. While a segment is still being spoken, its audio so far (recorded in 250 ms chunks) is uploaded as a `preview` request every 1.5 seconds when nothing else is queued for that source; main does not stream deltas for previews, the preview text is shown dimmed under the segment's ID, and the segment's final text replaces it in place (an empty or failed final removes it). Transcript entries keep their source and timestamp internally but render as one non-wrapping line that keeps the newest words in view (system audio tinted); a finished phrase that repeats the other source's phrase within 8 seconds is treated as speaker echo and dropped and are kept in memory until the session ends. The transcript shortcut sends the latest two minutes of completed entries, bounded by the existing question length limit, through the same answer IPC as typed questions. Nothing is submitted for an answer automatically. Stopping either source aborts only that source's pending transcription; ending the session stops both. There is no text-to-speech or output playback pipeline.
