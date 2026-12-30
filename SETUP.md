# Setup and packaging

## Environment

Use a desktop session on macOS or Windows. Development requires Node.js 24 and npm. The project pins the Node major in [.nvmrc](./.nvmrc) and [package.json](./package.json). Electron includes Node for installed users.

```sh
nvm install 24
nvm use 24
node --version
npm ci
```

Skip `nvm install` if Node 24 is already installed. With another version manager or a Windows installer, ensure `node --version` reports `v24.x` before running npm commands. The initial install/build needs network access to download dependencies and platform binaries.

macOS source builds need the Xcode Command Line Tools (`xcode-select --install`) to compile the Secure Enclave helper. The installer bundles the helper; installed users do not need Swift. OpenAI key storage requires a Mac with Secure Enclave (Apple silicon or an Intel Mac with T2). Follow your organization's device policies rather than disabling security controls.

## Launch

```sh
npm run dev
```

This starts Electron and a loopback Vite renderer for development. Do not open the URL in a web browser: the UI requires Electron's preload bridge. No Express process, standalone API server or manually started Vite process is needed.

For a local production run, stop the development instance and run:

```sh
npm run build
npm start
```

Only one instance runs at a time. The app does not add a running icon to the macOS Dock, Windows taskbar, or system tray. Press **Ctrl+Shift+H** (**Cmd+Shift+H** also works on macOS) to hide the window and leave a draggable restore icon near the lower-right corner of the current display. Click the icon or press the shortcut again to restore the window. If the OS reserves the shortcut, click the icon to restore. Closing the main window exits the app.

Move the window by dragging the header or any empty area with the mouse. Buttons, fields, the answer text, transcript text, and scrollbars keep their normal behavior, so text can still be selected and copied.

The desktop window is fixed at 520 × 480 logical pixels. The compact title bar is the same height in Setup, Session, and Settings. During a session, the logo remains visible without the app name. The gear opens **Settings** and becomes a Back arrow while Settings is open. Use **×** to close. The title bar has no minimize or maximize buttons.

From any app, press **Ctrl+Arrow keys** (or **Cmd+Arrow keys** on macOS) to move the assistant one step on a 3 × 3 grid on its current display. For example, from the center, press Up then Right to reach the top-right position. While the assistant runs, these keys are taken from other apps, so Cmd+Left/Right line jumps (macOS) and Ctrl+Left/Right word jumps (Windows) do not reach your editor. If the OS refuses a variant (for example Ctrl+Arrow reserved for Spaces on macOS), that variant works only while the assistant is focused. Screenshot shortcuts that use Ctrl/Cmd are registered for both Cmd and Ctrl on macOS.
In **Settings**, **Screen opacity** applies to Setup and Session (40% to 100%; default 90%). Settings itself always opens at 100% opacity. **Invisible** defaults to On for new installations and cannot guarantee exclusion from screen sharing. It applies to the main window and to the selected-area screenshot overlay. Press **Ctrl/Cmd+I** from any app or screen, including Settings, to turn it on. The shortcut never turns it off; use the switch in Settings for that. The title bar shows a green crossed-out eye when it is on and a red eye when it is off. While Nexora runs, this replaces Ctrl/Cmd+I (often italic) in other apps; change it in **Settings → Keyboard shortcuts**. Existing saved choices are preserved. Preferences save automatically.

## Configure OpenAI

1. Open **Settings** in the title bar. Use a key from your own OpenAI API project with appropriate access and billing. A ChatGPT subscription alone does not provide API access.
2. Paste the key into the inline **OpenAI API key** field, then click **Connect** or press Enter. No `.env` file is needed. Do not enter a key into the question or instructions.
3. The app checks access and saves the key only if the project lists a compatible text model. The check does not generate a sample answer. On later launches, the app reconnects and reloads the model list automatically.
4. Choose an answer model and, when available, a transcription model; selections save automatically. Use **Delete key** to remove the credential from the device. To rotate it, delete the saved key, then connect with the replacement. Deleting a local key does not revoke it at OpenAI.

If reconnection fails, Settings shows the reason and lets you retry or delete the saved key. If credentials are rejected, check your project key and model access. An accepted key does not guarantee billing eligibility or access to every inference or transcription endpoint.

## Run a session

- Enter company and position, choose a response style and length, and optionally add custom instructions and a job description. New profiles default to **Script + bullets**, **Balanced**, and **On** for **Human and natural language**. Every answer is written in simple, basic English (short sentences, everyday words, technical terms explained in plain words) whatever the style or length; **Human and natural language** adds a friendly, spoken tone. Answers cover only what the interviewer asked: they start with the direct answer and add no definition, example, advantages, or closing "why it matters" line unless the question asks for it; numbered steps are used only for how-it-works or process questions. Response length sets the depth on that point, not extra topics. Any code is followed by an **Explanation** section, at every length. Follow-up (counter) questions work too: the last three questions and answers of the session are sent with each new question, which uses some extra tokens; they are kept only in memory and forgotten when the session ends. Key terms and the main answer sentence are highlighted. **Start Session** first checks that OpenAI is connected, an answer model is selected, a transcription model is available, and the API responds right now (a failed connection is retried once); if any check fails, the session does not start and the reason is shown. It then saves these preferences, begins microphone permission setup and opens an unlimited session with an elapsed-time clock.
- Response styles: **Bullet points** gives concise, scannable talking points and often omits system design diagrams. **Script + bullets** combines a bulleted summary with full-sentence, conversational explanations. **Full script** gives complete paragraph-style answers written word-for-word as you would say them.
- Answers are technical by default. Scenario and behavioral answers use Situation, Task, Action, and Result (STAR). Code and explanations are included when the question asks for code.
- Every response length streams as soon as the model produces text. **Short** asks the model for at most 75 words of prose and no longer makes a hidden second request to shorten a longer draft.
- **Settings → Reasoning effort** controls how long GPT-5 and o-series models think before answering; it does not change the selected model. **Auto** (default) uses the lowest effort the model accepts (`minimal` for GPT-5, `none` for GPT-5.1 and later, `low` for o-series and Codex) and `low` for design, coding, and screenshot questions. Choose Medium or High for more deliberate answers, or Model default to send no setting. Pro models always use their own default. If a model rejects the chosen effort, the app retries once with the model's default. GPT-4.1 and GPT-4o are unaffected.
- **Answer timing (development):** `npm start` logs one `[latency] main` line per answer in the terminal (preparation, request sent, response headers, first text, total, and input, cached, output, and reasoning tokens) and one `[latency] renderer` line in DevTools (first delta, first visible text, total, and render cost). Packaged builds log the main-process line when started with `NEXORA_LATENCY_LOG=1`. Questions, transcripts, instructions, screenshots, and keys are never logged. To compare models or settings against the live API, run `OPENAI_API_KEY=... npx tsx scripts/benchmark-answers.mts --model <id>`; see the script header for options, including `--legacy` for the previous behavior.
- Type in the single-row question field and press **Enter** to request an answer. **Shift+Enter** inserts a new line inside the field without changing its height. The trash icon clears the field.
- Workspace shortcuts work from any app when the OS allows registration and bring the assistant into focus. Defaults: **Ctrl/Cmd+Shift+C** focuses the question field, **Ctrl/Cmd+Shift+D** clears it, **Ctrl+Backspace** (Windows) or **Cmd+Delete** (macOS) clears the transcript without editing the question, **Ctrl+Shift+Backspace** or **Cmd+Shift+Delete** clears the response without stopping an in-flight request, and **Ctrl/Cmd+Enter** answers from the transcript. Responses start at the top and do not auto-scroll; use **Ctrl/Cmd+Shift+Up/Down** or scroll manually. Change these bindings in **Settings → Keyboard shortcuts** if they overlap with editing shortcuts in other apps. Plain **Enter** submits only from the question field.
- **Screenshot analysis:** press **Cmd+/** (macOS) or **Ctrl+/** (Windows) to analyze the display under the pointer. Press **Cmd+Shift+/** or **Ctrl+Shift+/** to drag a rectangle (the pointer stays a normal arrow); release to analyze it, or press Escape or right-click to cancel. The assistant hides while capturing, and the answer appears in the response panel. Choose a vision-capable answer model (GPT-4o, GPT-4.1 or GPT-5 family). On macOS, allow **Screen Recording** for the app in System Settings → Privacy & Security. Change both shortcuts in **Settings → Keyboard shortcuts**; each needs Ctrl or Cmd with `/`, or with Shift or Alt and a letter. Screenshots are kept only in memory and are not saved.
- The **Interview transcript** stays visible above the question field. Microphone and system-audio clips flow together on one line in capture order. You can scroll back to older words, but each transcript update brings the newest words back into view. System-audio text is tinted lavender. Press **Ctrl/Cmd+Enter** to request an answer to the latest complete question in the transcript (leading fillers such as "Actually, before that," are ignored when finding it), sent with up to one minute and about 2,000 characters of recent conversation as context. If text is selected in the question field, the shortcut answers that selection instead. You can also click a finished phrase to add it to the question field. Transcript text is never submitted for an answer automatically.
- Microphone capture starts by default after you approve its permission. Choose the saved input device in **Settings → Audio capture**. Both sources transcribe English only: Hindi in Devanagari is removed, and sentences made up mostly of common romanized Hindi words (for example "theek hai" or "kya ho gaya") are dropped before they reach the transcript or an answer. Live text appears a sentence at a time so each sentence can be checked first. Other Latin-script languages are not filtered.
- **Permissions:** Start Session asks for microphone, screen and system-audio access once; later sessions start without prompts. If any access is missing, the session is not created and the message names the OS setting to change. On macOS, allow the app under **Privacy & Security > Microphone** and **Screen & System Audio Recording** (screen access needs an app restart). When running unpackaged with `npm start`, macOS attributes these permissions to the terminal or IDE that launched it.
- **System Audio** turns on automatically with the microphone when a session starts; click the waveform icon in the header to turn it off or on. Its text is shown in light purple in the transcript. Windows and macOS 14.2 or later both use Electron loopback capture with no picker. Electron requires display capture to obtain system audio; the video track is stopped immediately and no frames are stored or sent to OpenAI.
- To stop either input, turn off its header control. The header's `MM:SS` button starts at `00:00` and counts up. Click it and confirm to end the session, stop capture, and clear the question, transcripts, and answer. Hiding or minimizing does not end the session or stop enabled audio capture.

Use assistance and recording only when allowed by the interview rules and everyone being recorded. macOS system-audio capture requires OS permission and may capture audio from protected windows. For macOS 14.2 and later, `NSAudioCaptureUsageDescription` is included in the packaged app; when running from an IDE, macOS may attribute permission to the parent application. Windows loopback capture uses the primary display source internally, though the video track is stopped immediately. For privacy, minimize the window or share only the intended application.

## Local files

Fresh installations use Electron's per-user `userData` directory, typically `~/Library/Application Support/Nexora` on macOS or `%APPDATA%\Nexora` on Windows. Nexora reuses an existing profile from an earlier build in place so settings and encrypted credentials are not moved. `preferences.json` is plain local configuration, including company, role, job description, and instructions. The job description and instructions are sent with each answer request. On macOS, `openai-enclave.bin` contains ciphertext and a hardware-wrapped key. On Windows, `openai.bin` uses DPAPI. Neither credential file is portable, and there is no plaintext fallback.

After an update, the first launch clears Chromium's cache folders and keeps settings and the saved key. The `cache-version` file records the version this was last done for. If a different version is opened while an older one is still running, the running one closes and the opened one starts; an active session asks for confirmation first. Versions up to 1.5.2 do not do this, so end any running copy before updating from them.

Upgrading on macOS: enter the key again, or create a replacement key in your OpenAI project. The app does not open or delete the legacy `openai.bin` or access its Keychain entry. After the new connection works, you may remove that legacy file yourself and revoke any old API key you no longer use.

## Desktop installers

```sh
npm run pack
npm run dist:mac
npm run dist:win
```

Run only the commands you need. Each includes type-checking and a production build. `pack` creates a host-specific unpacked app. Build a DMG on macOS; the default architecture follows the build host. `dist:win` targets x64 Windows using NSIS. New installers appear as **Nexora**; previously published installers keep their original name. [Electron Builder configuration](./electron-builder.yml) sets the output directory to `release/`.

To publish a release by hand:

1. Update the version with `npm version <version> --no-git-tag-version`, commit it and push.
2. On an Apple Silicon Mac, run `npm run dist:mac` and `npm run dist:win`. Both installers are written to `release/`.
3. Push a matching tag (for example, `v1.6.0`), create a GitHub Release from it, and attach the `.dmg` and `.exe`.

The automatic triggers of the [Build installers workflow](./.github/workflows/build-installers.yml) and the Windows signing workflow are commented out, so pushing branches or tags does not build. Build installers can still be started from **Actions → Build installers → Run workflow**; running it on a version tag also publishes a release.

For Windows releases, [.github/workflows/release-windows.yml](./.github/workflows/release-windows.yml) builds and signs the application binaries and installer with Microsoft Artifact Signing and verifies their signatures. It supplies the signed installer to the tag workflow before publication, or uploads it directly when a release is published manually and its `release` trigger is uncommented. The signing job is skipped unless the repository variable `WINDOWS_SIGNING_ENABLED` is set to `true`. Enable it only after completing the setup below; it does not sign previously published installers.

The workflow uses GitHub OIDC rather than storing an Azure client secret. To enable signing, configure the `windows-signing` GitHub environment with secrets `AZURE_CLIENT_ID`, `AZURE_TENANT_ID` and `AZURE_SUBSCRIPTION_ID`, and variables `ARTIFACT_SIGNING_ENDPOINT`, `ARTIFACT_SIGNING_ACCOUNT` and `ARTIFACT_SIGNING_PROFILE`. In Azure, create an Artifact Signing account and public-trust certificate profile, add an OIDC federated credential for `repo:himanshu229/Interview-AI-Assistant:environment:windows-signing` with audience `api://AzureADTokenExchange`, and assign the app registration the Artifact Signing Certificate Profile Signer role. For region availability and identity validation, see [Microsoft Artifact Signing setup](https://learn.microsoft.com/azure/artifact-signing/quickstart). Keep signing credentials and API keys out of the repository. macOS DMGs still require separate Apple Developer ID signing and notarization.
