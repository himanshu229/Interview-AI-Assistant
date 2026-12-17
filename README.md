# AI Interview Assistant

A standalone Electron desktop app for interview practice and interviews where assistance is permitted. Prepare the context, start a session, and submit typed or dictated questions to OpenAI. There is no separate backend or hosted UI.

The desktop app runs locally. **Answers, model discovery and transcription require an internet connection and your own OpenAI API key.** API usage may incur charges.

## Phase 1 features

- Save the company, position, job description, and instructions. In Setup, choose a response style, Short/Balanced/Detailed length, and whether to use conversational language. Scenario answers use STAR; code and explanations are included when requested.
- Start an unlimited session with a live elapsed-time clock; end it from the header.
- Stream an answer with formatted Markdown, syntax-highlighted code, copy and collapse controls.
- Capture microphone and supported system audio independently. The transcript reads as one continuous line of text; click a phrase to add it to the question.
- Configure the microphone device and transcription model in Settings. Connect to OpenAI, load available models on launch, and adjust screen opacity.
- Use a fixed 520 × 480 window. The header shows Microphone, System Audio, the `MM:SS` end-session button, Settings and Close.
- Hide or restore the window with Ctrl/Cmd+Shift+H or click the floating restore icon. Adjust window opacity and OS capture protection separately.
- During a session, press Cmd/Ctrl+/ to analyze the full screen or Cmd/Ctrl+Shift+/ to drag-select an area. Change these in **Settings → Keyboard shortcuts**. Requires a vision-capable model.

## Install and run from source

Use Node.js **24** and npm. From this folder:

```sh
nvm use 24
npm ci
npm run dev
```

If you do not use nvm, select Node 24 with your usual version manager instead. Development starts Electron and its local Vite tooling together. To run the production bundles without Vite:

```sh
npm run build
npm start
```

In **Settings**, paste your key into the password field and select **Connect**. The app verifies the key before saving it and reconnects automatically on launch. Choose a model after connecting; preferences save automatically. Use **Delete key** to remove or rotate the key. macOS uses Secure Enclave on supported Macs, not Keychain; Windows uses DPAPI. You can start a session without a key.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Launch the desktop app with local development tooling |
| `npm run typecheck` | Check the TypeScript project without emitting files |
| `npm run build` | Type-check and compile main, preload and renderer into `out/` |
| `npm start` | Launch the previously built app |
| `npm run pack` | Package an unpacked application for the build host |
| `npm run dist:mac` | Build a macOS DMG for the host architecture on macOS |
| `npm run dist:win` | Build a Windows x64 NSIS installer |

Installers go into `release/`. Installed applications include Electron's runtime; end users do not install Node.js or start a server.

## Stack and privacy

Electron, Electron Builder, electron-vite, React, TypeScript, Tailwind CSS, Lucide React, Zustand, Zod, the OpenAI SDK, React Markdown and Highlight.js. Inter is bundled locally.

Only capture audio with consent. Start Session first asks for microphone, screen and system-audio access (the OS prompts only the first time) and does not create the session unless all of them work. Microphone and System Audio then turn on automatically; either can be turned off from the header. Both platforms use Electron loopback with no picker: Windows needs no extra permission, and macOS 14.2 or later needs the one-time System Audio Recording permission. On older macOS versions a session cannot be started because system audio is unavailable. The display video track required by the API is stopped immediately. Do not put secrets into interview fields. If you enter a job description, it is saved locally and sent to OpenAI with answer requests.

[Setup and packaging](./SETUP.md) · [Architecture](./ARCHITECTURE.md) · [Implementation and file map](./IMPLEMENTATION.md) · [Progress and limitations](./PROGRESS.md)
