import { app } from 'electron'
import { readFileSync, rmSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { z } from 'zod'
import { maxPreparedAnswersLength } from '../shared/contract'
import type { PreparedAnswersStatus } from '../shared/contract'
import { writeAtomic } from './storage'
import { UserError } from './validation'

const maxPdfBytes = 20 * 1024 * 1024
// Parsing runs on the main process, so very long documents are refused to keep the window responsive.
const maxPdfPages = 300

export interface PreparedAnswers extends PreparedAnswersStatus {
  text: string
}

const preparedAnswersSchema = z.strictObject({
  name: z.string().min(1).max(255),
  pages: z.int().positive(),
  characters: z.int().positive(),
  updatedAt: z.number(),
  text: z.string().min(1).max(maxPreparedAnswersLength)
})

const preparedAnswersPath = () => join(app.getPath('userData'), 'answers.json')

export function preparedAnswersStatus(answers: PreparedAnswers | null): PreparedAnswersStatus | null {
  if (!answers) return null
  const { text: _text, ...status } = answers
  return status
}

export function loadPreparedAnswers(): PreparedAnswers | null {
  try {
    return preparedAnswersSchema.parse(JSON.parse(readFileSync(preparedAnswersPath(), 'utf8')))
  } catch (error) {
    // A missing file means no answers were uploaded; an unreadable one is ignored rather than blocking startup.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn('Prepared answers could not be read:', error instanceof Error ? error.name : 'unknown')
    }
    return null
  }
}

export function removePreparedAnswers() {
  try {
    rmSync(preparedAnswersPath(), { force: true })
  } catch (error) {
    throw new UserError('Could not remove the prepared answers. Check file permissions.', { cause: error })
  }
}

// Keeps paragraph breaks but removes the extra spacing PDF text extraction adds.
function normalizeText(text: string) {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export async function importPreparedAnswers(path: string): Promise<PreparedAnswers> {
  const size = statSync(path, { throwIfNoEntry: false })?.size
  if (size === undefined) throw new UserError('The selected file could not be found.')
  if (size > maxPdfBytes) throw new UserError('The PDF is larger than 20 MB. Remove images or split it, then upload again.')

  let pages: number
  let text: string
  try {
    const { extractText, getDocumentProxy } = await import('unpdf')
    const document = await getDocumentProxy(new Uint8Array(await readFile(path)))
    try {
      if (document.numPages > maxPdfPages) {
        throw new UserError(`The PDF has more than ${maxPdfPages} pages. Upload only your answers.`)
      }
      const extracted = await extractText(document, { mergePages: true })
      pages = extracted.totalPages
      text = normalizeText(extracted.text)
    } finally {
      await document.loadingTask.destroy()
    }
  } catch (error) {
    if (error instanceof UserError) throw error
    const passwordProtected = error instanceof Error && error.name === 'PasswordException'
    throw new UserError(passwordProtected
      ? 'The PDF is password protected. Remove the password, then upload again.'
      : 'The file could not be read as a PDF.', { cause: error })
  }

  if (!text) {
    throw new UserError('No text was found in the PDF. Scanned PDFs are not supported; export the answers as a text PDF.')
  }
  if (text.length > maxPreparedAnswersLength) {
    throw new UserError(`The PDF has ${text.length.toLocaleString('en-US')} characters of text. ` +
      `Keep it under ${maxPreparedAnswersLength.toLocaleString('en-US')} characters (about 25 pages of text).`)
  }

  const answers: PreparedAnswers = {
    name: basename(path).slice(0, 255), pages, characters: text.length, updatedAt: Date.now(), text
  }
  writeAtomic(preparedAnswersPath(), JSON.stringify(answers))
  return answers
}
