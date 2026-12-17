$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
$voice = New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
  $voice.SetOutputToWaveFile($env:INTERVIEW_VOICE_FILE)
  $voice.Speak([Console]::In.ReadToEnd())
} finally {
  $voice.Dispose()
}
