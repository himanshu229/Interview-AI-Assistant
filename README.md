# Nexora

A standalone Electron desktop app for interview practice and interviews where assistance is permitted. Prepare the context, start a session, and submit typed questions, live transcripts, or screenshots to OpenAI. There is no separate backend or hosted UI.

The desktop app runs locally. **Answers, model discovery and transcription require an internet connection and your own OpenAI API key.** API usage may incur charges.

## Features

- Save the company, position, job description, and instructions. In Setup, choose a response style, Short/Balanced/Detailed length, and whether to use conversational language. Scenario answers use STAR; code and explanations are included when requested.
- Start an unlimited session with a live elapsed-time clock; end it from the header.
- Open **Notes** next to Settings to prepare up to 60,000 characters, including bold markers. During a session the notes are read-only; scroll with the mouse or your existing response-scroll shortcuts. Notes stay in memory while the app is open and are not sent to OpenAI.
- Stream an answer with formatted Markdown, syntax-highlighted code, copy and collapse controls.
- Capture microphone and supported system audio independently. Both transcribe English only; Hindi speech, in Devanagari or romanized, is filtered out. The live transcript stays on one line and follows the newest words as they arrive. Click a finished phrase to add it to the question, or request an answer from the recent transcript.
- Configure the microphone device and transcription model in Settings. Connect to OpenAI, load available models on launch, and adjust screen opacity.
- Use a fixed 520 × 480 always-on-top window on macOS and Windows. Drag it with the mouse from the header or any empty area, snap it to one of nine positions, or hide it and bring it back with the floating restore icon.
- During a session, analyze the display under the pointer or drag to select an area. The pointer stays a normal arrow; press Escape or right-click to cancel. A vision-capable model streams the answer into the existing response panel. Screenshots are captured only on demand and aren't saved to disk.

## Default keyboard shortcuts

Except for Enter in the question field, these shortcuts are registered system-wide. Change the workspace and screenshot bindings in **Settings → Keyboard shortcuts**. Saved custom bindings may differ, and the OS can reserve some combinations.

The assistant stays visible during both full-screen and selected-area capture. Move it away from what you want to capture; if it overlaps the capture area, it may appear in the image sent to OpenAI.

| Action | Shortcut |
| --- | --- |
| Hide or show the assistant | Ctrl/Cmd+Shift+H |
| Snap the window | Ctrl/Cmd+Arrow keys |
| Analyze the display under the pointer | Ctrl/Cmd+/ |
| Analyze a selected area | Ctrl/Cmd+Shift+/ |
| Focus the question field | Ctrl/Cmd+Shift+C |
| Clear the question | Ctrl/Cmd+Shift+D |
| Submit the question | Enter (question field only) |
| Clear the response | Ctrl+Shift+Backspace (Windows) / Cmd+Shift+Delete (macOS) |
| Clear the transcript | Ctrl+Backspace (Windows) / Cmd+Delete (macOS) |
| Scroll the response (or open Notes) up or down | Ctrl/Cmd+Shift+Up or Down |
| Answer from the recent transcript | Ctrl/Cmd+Enter |

## Install and run from source

For a prebuilt Windows or macOS installer, see [GitHub Releases](https://github.com/himanshu229/Interview-AI-Assistant/releases).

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

Every branch push runs [Build installers](./.github/workflows/build-installers.yml). Download the Windows x64 or Apple Silicon macOS installer from **Actions → Build installers → your run → Artifacts**. Pushing a matching `v<version>` tag publishes both installers to GitHub Releases; see [SETUP.md](./SETUP.md).

## Windows release signing

When Windows signing is enabled, the release workflow builds, signs and verifies the Windows x64 installer using Microsoft Artifact Signing before publishing it. See [SETUP.md](./SETUP.md) for the GitHub environment, Azure OIDC trust and repository variable required to enable it. macOS signing and notarization are separate.

## Stack and privacy

Electron, Electron Builder, electron-vite, React, TypeScript, Tailwind CSS, Lucide React, Zustand, Zod, the OpenAI SDK, React Markdown and Highlight.js. Inter is bundled locally.

Only capture audio with consent. Start Session first asks for microphone, screen and system-audio access (the OS prompts only the first time) and does not create the session unless all of them work. Microphone and System Audio then turn on automatically; either can be turned off from the header. Both platforms use Electron loopback with no picker: Windows needs no extra permission, and macOS 14.2 or later needs the one-time System Audio Recording permission. On older macOS versions a session cannot be started because system audio is unavailable. The display video track required by the API is stopped immediately. Do not put secrets into interview fields. If you enter a job description, it is saved locally and sent to OpenAI with answer requests.

[Setup and packaging](./SETUP.md) · [Architecture](./ARCHITECTURE.md) · [Implementation and file map](./IMPLEMENTATION.md) · [Progress and limitations](./PROGRESS.md)
