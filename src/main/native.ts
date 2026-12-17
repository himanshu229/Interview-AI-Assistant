import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import windowsSpeech from './native/speech-win.ps1?raw'
import { UserError } from './validation'

const run = promisify(execFile)
const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')
const shellArgs = ['-NoProfile', '-NonInteractive', '-STA', '-Command']

export async function synthesize(text: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const directory = await mkdtemp(join(tmpdir(), 'interview-voice-'))
  const file = join(directory, 'speech.wav')
  try {
    const options = { signal, timeout: 45_000, windowsHide: true }
    const task = process.platform === 'darwin'
      ? run('/usr/bin/say', ['--file-format=WAVE', '--data-format=LEI16@22050', '-o', file], options)
      : run(powershell, [...shellArgs, windowsSpeech], {
        ...options, env: { ...process.env, INTERVIEW_VOICE_FILE: file }
      })
    task.child.stdin?.on('error', () => task.child.kill())
    task.child.stdin?.end(text.replaceAll('[[', ' '))
    await task
    const wave = await readFile(file)
    return wave.buffer.slice(wave.byteOffset, wave.byteOffset + wave.byteLength)
  } catch (error) {
    throw new UserError(signal.aborted ? 'Playback stopped.' : 'Speech unavailable. Check your OS voice settings.', { cause: error })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
