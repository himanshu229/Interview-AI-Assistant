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

The desktop window is fixed at 520 × 480 logical pixels. The compact title bar is the same height in Setup, Session, and Settings. During a session, the logo remains visible without the app name. The gear opens **Settings** and becomes a Back arrow while Settings is open. Use **×** to close. The title bar has no minimize or maximize buttons.

With the assistant focused, press **Ctrl+Arrow keys** or **Cmd+Arrow keys** to move one step on a 3 × 3 grid on the current display. For example, from the center, press Up then Right to reach the top-right position. Use Cmd on macOS if the system reserves Ctrl+Arrow for Spaces.
In **Settings**, **Screen opacity** applies to Setup and Session (40% to 100%; default 90%). Settings itself always opens at 100% opacity. **Invisible** defaults to Off and cannot guarantee exclusion from screen sharing when enabled. Existing saved choices are preserved. Preferences save automatically.

## Configure OpenAI

1. Open **Settings** in the title bar. Use a key from your own OpenAI API project with appropriate access and billing. A ChatGPT subscription alone does not provide API access.
2. Paste the key into the inline **OpenAI API key** field, then click **Connect** or press Enter. No `.env` file is needed. Do not enter a key into the question or instructions.
3. The app checks access and saves the key only if the project lists a compatible text model. The check does not generate a sample answer. On later launches, the app reconnects and reloads the model list automatically.
4. Choose an answer model and, when available, a transcription model; selections save automatically. Use **Delete key** to remove the credential from the device. To rotate it, delete the saved key, then connect with the replacement. Deleting a local key does not revoke it at OpenAI.

If reconnection fails, Settings shows the reason and lets you retry or delete the saved key. If credentials are rejected, check your project key and model access. An accepted key does not guarantee billing eligibility or access to every inference or transcription endpoint.

## Run a session

- Enter company and position, choose a response style and length, and optionally add custom instructions and a job description. New profiles default to **Script + bullets**, **Balanced**, and **On** for **Human and natural language**. **Start Session** saves these preferences, begins microphone permission setup and opens an unlimited session with an elapsed-time clock.
- Response styles: **Bullet points** gives concise, scannable talking points and often omits system design diagrams. **Script + bullets** combines a bulleted summary with full-sentence, conversational explanations. **Full script** gives complete paragraph-style answers written word-for-word as you would say them.
- Answers are technical by default. Scenario and behavioral answers use Situation, Task, Action, and Result (STAR). Code and explanations are included when the question asks for code.
- Type in the single-row question field and press **Enter** to request an answer. **Shift+Enter** inserts a new line inside the field without changing its height. The trash icon clears the field.
- **Ctrl+C** or **Cmd+C** focuses the question field when no text is selected. With a selection, it still copies normally. **Ctrl+D** or **Cmd+D** clears the question. **Ctrl/Cmd+Delete** clears the response without stopping an in-flight request. Change these shortcuts in **Settings → Keyboard shortcuts**.
- The **Interview transcript** stays visible above the question field. Completed clips from both sources appear in capture order, with timestamps. Press **Ctrl+Enter** or **Cmd+Enter** to request an answer from the most recent two minutes of transcribed conversation, up to the question length limit. You can also choose **Add to question** to edit a clip before submitting it. Transcript text is never submitted for an answer automatically.
- Microphone capture starts by default after you approve its permission. Choose the saved input device in **Settings → Audio capture**. Your speech appears with a **Microphone** label.
- **System Audio** is off by default, shown by a crossed-out waveform icon. Click the icon in the header to capture computer output and approve the OS picker if prompted. Its transcripts are labeled **System Audio**. Windows uses Electron's loopback capture; macOS uses the system display picker and requires macOS 14.2 or later. Electron requires display capture to obtain system audio; the video track is stopped immediately and no frames are stored or sent to OpenAI.
- To stop either input, turn off its header control. The header's `MM:SS` button starts at `00:00` and counts up. Click it and confirm to end the session, stop capture, and clear the question, transcripts, and answer. Hiding or minimizing does not end the session or stop enabled audio capture.

Use assistance and recording only when allowed by the interview rules and everyone being recorded. macOS system-audio capture requires OS permission and may capture audio from protected windows. For macOS 14.2 and later, `NSAudioCaptureUsageDescription` is included in the packaged app; when running from an IDE, macOS may attribute permission to the parent application. Windows loopback capture uses the primary display source internally, though the video track is stopped immediately. For privacy, minimize the window or share only the intended application.

## Local files

The app uses Electron's per-user `userData` directory, typically `~/Library/Application Support/AI Interview Assistant` on macOS or `%APPDATA%\AI Interview Assistant` on Windows. `preferences.json` is plain local configuration, including company, role, job description, and instructions. The job description and instructions are sent with each answer request. On macOS, `openai-enclave.bin` contains ciphertext and a hardware-wrapped key. On Windows, `openai.bin` uses DPAPI. Neither credential file is portable, and there is no plaintext fallback.

Upgrading on macOS: enter the key again, or create a replacement key in your OpenAI project. The app does not open or delete the legacy `openai.bin` or access its Keychain entry. After the new connection works, you may remove that legacy file yourself and revoke any old API key you no longer use.

## Desktop installers

```sh
npm run pack
npm run dist:mac
npm run dist:win
```

Run only the commands you need. Each includes type-checking and a production build. `pack` creates a host-specific unpacked app. Build a DMG on macOS; the default architecture follows the build host. `dist:win` targets x64 Windows using NSIS. [Electron Builder configuration](./electron-builder.yml) sets the output directory to `release/`.

For distribution, use appropriate signing credentials through your secure build environment and notarize macOS builds. The local artifacts do not include publisher signing or notarization. OS trust warnings or launch restrictions may apply. Never place signing credentials or API keys in the project.
