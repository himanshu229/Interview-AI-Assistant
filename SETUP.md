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

macOS source builds need the Xcode Command Line Tools (`xcode-select --install`) to compile the Secure Enclave helper. The installer bundles the helper; installed users do not need Swift. OpenAI key storage requires a Mac with Secure Enclave (Apple silicon or an Intel Mac with T2). Local speech uses `say` on macOS and Windows PowerShell with System.Speech on Windows. Follow your organization's device policies rather than disabling security controls.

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

Only one instance runs at a time. Use the tray/menu bar to restore a minimized window. Close the window or choose **Quit** to exit.

The desktop window is fixed at 620 × 580 logical pixels. Use the title bar's gear icon for **Settings** and **×** to close. The title bar has no minimize or maximize buttons.
Under **Window privacy**, set Setup and Session opacity from 40% to 100% (default 80%). Settings itself always opens at 100% opacity. Capture protection is enabled for new profiles; existing choices are preserved. Preferences save automatically.

## Configure OpenAI

1. Open **Settings** in the title bar. Use a key from your own OpenAI API project with appropriate access and billing. A ChatGPT subscription alone does not provide API access.
2. Paste the key into the inline **OpenAI API key** field, then click **Connect** or press Enter. No `.env` file is needed. Do not enter a key into the question or instructions.
3. The app checks access and saves the key only if the project lists a compatible text model. The check does not generate a sample answer. On later launches, the app reconnects and reloads the model list automatically.
4. Choose a model; your selection saves automatically. Use **Delete key** to remove the credential from the device. To rotate it, delete the saved key, then connect with the replacement. Deleting a local key does not revoke it at OpenAI.

If reconnection fails, Settings shows the reason and lets you retry or delete the saved key. If credentials are rejected, check your project key and model access. An accepted key does not guarantee billing eligibility or access to every inference or transcription endpoint.

**Settings → Token budget** shows cumulative input and output tokens reported to this installation. Enter a local budget to show the remaining amount. This does not read your OpenAI quota or stop requests when you reach zero. Requests with no reported token usage, including duration-based transcription, are not counted.

## Run a session

- Enter company and position, choose Short, Balanced, or Detailed, and optionally add custom instructions and a job description. **Start Session** saves these preferences and opens a session with no time limit.
- Answers are technical by default. Scenario and behavioral answers use Situation, Task, Action, and Result (STAR). Code and explanations are included when the question asks for code. Toggle **Human and natural language** under **Settings → AI preferences**.
- Type a question, then press **Enter** or **Submit**. **Shift+Enter** inserts a line. Default focus and pause/resume shortcuts are **Cmd/Ctrl+Shift+K** and **Cmd/Ctrl+Shift+P**; configure their final letters in Settings.
- For voice input, click **Mic**, confirm permission, select a device, then press **Record**. **Stop & transcribe** sends that clip to OpenAI. Review or edit the transcript before submitting. **Discard recording** deletes the clip without sending it. If access is denied, check microphone privacy settings for the app (Electron in development).
- For read-aloud, enable **Speaker**, choose an available output and volume, then press **Read aloud** after an answer finishes. Use **Stop playback** to interrupt it.
- **Pause** interrupts session work without ending the session. **Resume** lets you continue. **End session** clears the question and answer. Minimizing does not end a session.

Use assistance and recording only when allowed by the interview rules and everyone being recorded. On macOS, ScreenCaptureKit can still capture protected windows. Windows capture behavior depends on the OS and sharing application. For privacy, minimize the window or share only the intended application.

## Local files

The app uses Electron's per-user `userData` directory, typically `~/Library/Application Support/AI Interview Assistant` on macOS or `%APPDATA%\AI Interview Assistant` on Windows. `preferences.json` is plain local configuration, including company, role, job description, instructions, and token totals. The job description and instructions are sent with each answer request. On macOS, `openai-enclave.bin` contains ciphertext and a hardware-wrapped key. On Windows, `openai.bin` uses DPAPI. Neither credential file is portable, and there is no plaintext fallback.

Upgrading on macOS: enter the key again, or create a replacement key in your OpenAI project. The app does not open or delete the legacy `openai.bin` or access its Keychain entry. After the new connection works, you may remove that legacy file yourself and revoke any old API key you no longer use.

## Desktop installers

```sh
npm run pack
npm run dist:mac
npm run dist:win
```

Run only the commands you need. Each includes type-checking and a production build. `pack` creates a host-specific unpacked app. Build a DMG on macOS; the default architecture follows the build host. `dist:win` targets x64 Windows using NSIS. [Electron Builder configuration](./electron-builder.yml) sets the output directory to `release/`.

For distribution, use appropriate signing credentials through your secure build environment and notarize macOS builds. The local artifacts do not include publisher signing or notarization. OS trust warnings or launch restrictions may apply. Never place signing credentials or API keys in the project.
