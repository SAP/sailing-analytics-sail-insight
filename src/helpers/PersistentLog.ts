import { Buffer } from 'buffer'
import { Platform } from 'react-native'

import { diagnosticSettings } from './diagnosticSettings'
import { serializeDiagnostic } from './diagnosticsRedaction'

export type PersistentLogLevel = 'INFO' | 'WARN' | 'ERROR'
const MAX_LINE_BYTES = 16 * 1024
const RETENTION_DAYS = 14
const MAX_TOTAL_BYTES = 25 * 1024 * 1024
const MAX_COPY_BYTES = 256 * 1024
const MAX_PENDING_BYTES = 512 * 1024
const MAX_SEGMENT_BYTES = 2 * 1024 * 1024
const DAY_MS = 24 * 60 * 60 * 1000
const OWN_FILE = /^sail-insight-\d{4}-\d{2}-\d{2}(?:-\d{6})?\.log$/
let rnfs: any
const getRNFS = () => {
  if (!rnfs) {
    const module = require('react-native-fs')
    rnfs = module.default || module
  }
  return rnfs
}
// Android: app-specific external storage (Android/data/<app id>/files), reachable over USB
// without any permission. iOS: Documents, shown in the Files app (UIFileSharingEnabled).
const baseDirectory = (): string => (Platform.OS === 'android' && getRNFS().ExternalDirectoryPath) ||
  getRNFS().DocumentDirectoryPath
export const persistentLogDirectory = () => `${baseDirectory()}/sail-insight-logs`
const directory = persistentLogDirectory
let queue: Promise<any> = Promise.resolve()
let initialized = false
let pendingBytes = 0

const prefix = (source: string, bytes: number): string => {
  const buffer = Buffer.from(source, 'utf8')
  if (buffer.length <= bytes) return source
  let end = bytes
  while (end > 0 && (buffer[end] & 0xc0) === 0x80) end--
  return Buffer.from(buffer.subarray(0, end)).toString('utf8')
}
const tail = (source: string, bytes: number): string => {
  const buffer = Buffer.from(source, 'utf8')
  let start = Math.max(0, buffer.length - bytes)
  while (start < buffer.length && (buffer[start] & 0xc0) === 0x80) start++
  return Buffer.from(buffer.subarray(start)).toString('utf8')
}
const fileDay = (file: any): string => file.name.slice('sail-insight-'.length, 'sail-insight-'.length + 10)
const expired = (file: any) => Date.parse(fileDay(file) + 'T00:00:00Z') <
  Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z') - (RETENTION_DAYS - 1) * DAY_MS
const fileSize = (value: unknown) =>
  typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value)) ? Number(value) : NaN
const ownedFiles = async (): Promise<any[]> => {
  try {
    // Validate before reserve: an unknown total must never trigger deletion.
    const files = []
    for (const file of await getRNFS().readDir(directory())) {
      if (!file.isFile() || !OWN_FILE.test(file.name)) continue
      let size = fileSize(file.size)
      if ((!Number.isSafeInteger(size) || size < 0) && getRNFS().stat) {
        size = fileSize((await getRNFS().stat(file.path)).size)
      }
      if (!Number.isSafeInteger(size) || size < 0) throw new Error('Diagnostic log size unavailable')
      files.push({ name: file.name, path: file.path, size })
    }
    return files
  } catch (error) {
    // Files can remove the directory while the app is open. Recreate it on the next use.
    initialized = false
    throw error
  }
}
const byDateAndPart = (a: any, b: any) => fileDay(a).localeCompare(fileDay(b)) ||
  part(a.name) - part(b.name)
const part = (name: string) => Number((/-(\d{6})\.log$/.exec(name) || [0, 0])[1])

// Only prune app-owned, closed files. Reserve space *before* appending and fail closed
// when a deletion fails. Segments prevent a busy day from deleting the active log.
async function reserve(bytes: number, today: string): Promise<string | undefined> {
  const files = (await ownedFiles()).sort(byDateAndPart)
  const dayFiles = files.filter(f => fileDay(f) === today)
  const latest = dayFiles[dayFiles.length - 1]
  const basename = 'sail-insight-' + today
  const name = !latest ? basename + '.log' : latest.size + bytes <= MAX_SEGMENT_BYTES
    ? latest.name : basename + '-' + String(part(latest.name) + 1).padStart(6, '0') + '.log'
  let total = files.reduce((n, f) => n + f.size, 0)
  for (const f of files) {
    if (f.name === name || (!expired(f) && total + bytes <= MAX_TOTAL_BYTES)) continue
    try { await getRNFS().unlink(f.path); total -= f.size } catch (_) { /* Count it until deleted. */ }
  }
  return total + bytes <= MAX_TOTAL_BYTES ? directory() + '/' + name : undefined
}

const initialize = async (): Promise<boolean> => {
  if (initialized) return true
  try {
    await getRNFS().mkdir(directory(), Platform.OS === 'ios' ? { NSURLIsExcludedFromBackupKey: true } : undefined)
    initialized = true
    return true
  } catch (_) { return false }
}

export const writePersistentLog = (level: PersistentLogLevel, ...input: any[]): Promise<void> => {
  if (!diagnosticSettings().localLogging) return Promise.resolve()
  // A bounded queue drops diagnostics, never application work, when storage cannot keep up.
  if (pendingBytes >= MAX_PENDING_BYTES) return Promise.resolve()
  const args = input.slice(0, 32).map(serializeDiagnostic)
  const timestamp = new Date().toISOString()
  let line = `${timestamp} [${level}]`
  for (let i = 0; i < Math.min(args.length, 32); i++) {
    line += ` ${args[i]}`
    if (Buffer.byteLength(line, 'utf8') >= MAX_LINE_BYTES) break
  }
  const marker = ' [TRUNCATED]'
  if (input.length > 32 || Buffer.byteLength(line, 'utf8') + 1 > MAX_LINE_BYTES) {
    line = prefix(line, MAX_LINE_BYTES - Buffer.byteLength(marker, 'utf8') - 1) + marker
  }
  const bytes = Buffer.byteLength(line, 'utf8') + 1
  if (pendingBytes + bytes > MAX_PENDING_BYTES) return Promise.resolve()
  pendingBytes += bytes
  queue = queue.then(async () => {
    try {
      if (!diagnosticSettings().localLogging || !(await initialize())) return
      const path = await reserve(bytes, timestamp.slice(0, 10))
      if (path && diagnosticSettings().localLogging) await getRNFS().appendFile(path, line + '\n', 'utf8')
    } catch (_) { /* Non-fatal and intentionally silent. */ }
    finally { pendingBytes -= bytes }
  }).catch(() => undefined)
  return queue
}

const readTail = async (file: any, budget: number): Promise<{ text: string, bytes: number }> => {
  const size = file.size
  const bytes = Math.min(size, budget)
  if (!bytes) return { text: '', bytes: 0 }
  const offset = Math.max(0, size - bytes)
  // RNFS.read(length, position) is rejected by the iOS new-architecture bridge
  // (NSInteger * arguments), so read the whole segment (at most 2 MiB) and slice.
  const data = Buffer.from(await getRNFS().readFile(file.path, 'base64'), 'base64')
  let text = Buffer.from(data.subarray(offset, offset + bytes)).toString('utf8')
  if (offset > 0) {
    // Omit the whole partial record, including multiline credentials whose
    // key may precede the tail. App records begin with a dated level marker.
    const record = /(?:^|\n)(\d{4}-\d\d-\d\dT[^\s]+ \[(?:INFO|WARN|ERROR)\])/.exec(text)
    text = record ? text.slice(record.index + (text[record.index] === '\n' ? 1 : 0)) : '[Partial diagnostic omitted]\n'
  }
  return { text: tail(text, budget), bytes }
}

/** Recent app-owned diagnostics, UTF-8 capped. Disk deletion is best effort. */
const readRecent = async (): Promise<string> => {
  // Reading must not create the folder: with logging never enabled there is nothing to copy.
  if (!initialized && !(await getRNFS().exists(directory()))) return ''
  if (!(await initialize())) throw new Error('Diagnostic log storage is unavailable')
  await reserve(0, new Date().toISOString().slice(0, 10))
  const files = (await ownedFiles()).filter(file => !expired(file)).sort((a, b) => byDateAndPart(b, a))
  const chunks: string[] = []
  let bytes = 0
  for (const file of files) {
    const remaining = MAX_COPY_BYTES - bytes
    if (remaining <= 0) break
    const chunk = await readTail(file, remaining)
    chunks.unshift(chunk.text)
    bytes += chunk.bytes
  }
  return tail(chunks.join(''), MAX_COPY_BYTES)
}

// Serialize reads/pruning with appends so a copy cannot race file rotation.
export const readPersistentLogs = (): Promise<string> => {
  const result = queue.then(readRecent)
  queue = result.then(() => undefined, () => undefined)
  return result
}

// Expire old data even if logging has since been disabled. Never create a
// directory on a fresh install merely for maintenance.
export const pruneExistingLogs = (): Promise<void> => {
  queue = queue.then(async () => {
    if (await getRNFS().exists(directory())) await reserve(0, new Date().toISOString().slice(0, 10))
  }).catch(() => undefined)
  return queue
}
