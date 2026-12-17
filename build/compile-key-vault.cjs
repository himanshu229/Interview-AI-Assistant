const { execFileSync } = require('node:child_process')
const { mkdtempSync, rmSync, rmdirSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

if (process.platform === 'darwin') {
  const directory = mkdtempSync(join(tmpdir(), 'interview-key-vault-'))
  const targets = ['arm64', 'x86_64']
  const binaries = targets.map((arch) => join(directory, arch))
  const run = (args) => execFileSync('xcrun', args, { stdio: 'inherit' })
  try {
    for (const [index, arch] of targets.entries()) {
      run([
        'swiftc', '-O', '-target', `${arch}-apple-macosx12.0`,
        '-o', binaries[index], join(__dirname, '../src/main/native/key-vault.swift')
      ])
    }
    run(['lipo', '-create', ...binaries, '-output', join(__dirname, 'key-vault')])
  } finally {
    for (const binary of binaries) rmSync(binary, { force: true })
    rmdirSync(directory)
  }
}
