export type OdooTestErrorBlock = {
  id: string
  name: string | null
  logger: string | null
  startLineIndex: number
  endLineIndex: number
  timestamp: string | null
  firstLine: string
  text: string
}

export type OdooTestErrorParseResult = {
  blocks: OdooTestErrorBlock[]
  startedTests: string[]
  failedByClass: Array<{ className: string; count: number }>
}

const EXCLUDED_LOGGERS = new Set(['odoo.modules.loading', 'odoo.tests.result'])

function isExpectedOfflineMailThreadError(logger: string, message: string): boolean {
  // This function now returns true for:
  // - Any logger ending with .models.mail_thread AND the message contains "ocn server"
  // - Any logger that contains "odoo.addons.mail" at any position
  if (logger.includes('odoo.addons.mail')) {
    return true
  }
  return logger.endsWith('.models.mail_thread') && /ocn server/i.test(message)
}

function stripGithubPrefix(line: string): string {
  // Example prefix from GitHub Actions:
  // 2026-01-15T12:55:05.8541697Z 2026-01-15 12:55:05,853 ...
  return line.replace(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d+Z\s+/, '')
}

export function normalizeOdooLogLines(raw: string): string[] {
  return raw.split('\n').map((l) => stripGithubPrefix(l.replace(/\r$/, '')))
}

function isTimestampedOdooLogLine(line: string): boolean {
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2},\d{3}\s+\d+\s+[A-Z]+\s+/.test(line)
}

function parseTimestampedOdooLogLine(line: string): null | {
  timestamp: string
  pid: string
  level: string
  db: string
  logger: string
  message: string
} {
  const m = line.match(
    /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2},\d{3})\s+(\d+)\s+([A-Z]+)\s+(\S+)\s+(\S+):\s*(.*)$/,
  )
  if (!m) return null
  return { timestamp: m[1], pid: m[2], level: m[3], db: m[4], logger: m[5], message: m[6] }
}

function inferTestNameFromErrorLine(line: string, lastStartingTest: string): string | null {
  // Mirrors the script intent:
  // - Prefer "ERROR: <TestClass.test_method>" or "FAIL: <TestClass.test_method>"
  // - Else fallback to last "Starting <...>" seen
  const err = line.match(/\bERROR:\s*([^\s]+)/)
  if (err?.[1]) return err[1]
  const fail = line.match(/\bFAIL:\s*([^\s]+)/)
  if (fail?.[1]) return fail[1]
  if (lastStartingTest) return lastStartingTest
  return null
}

function classNameFromTestName(name: string): string {
  const idx = name.indexOf('.')
  return idx === -1 ? name : name.slice(0, idx)
}

function stableIdForBlock(blockIndex: number, firstLine: string): string {
  // Simple stable-ish id for React keys + clipboard filenames
  const basis = `${blockIndex}:${firstLine}`
  let h = 0
  for (let i = 0; i < basis.length; i++) h = (h * 31 + basis.charCodeAt(i)) | 0
  return `err_${blockIndex}_${Math.abs(h)}`
}

export function parseOdooTestErrors(raw: string): OdooTestErrorParseResult {
  const lines = normalizeOdooLogLines(raw)

  const startedTests = new Set<string>()
  let lastStartingTest = ''

  let inBlock = false
  let currentLines: string[] = []
  let currentName: string | null = null
  let currentLogger: string | null = null
  let currentTimestamp: string | null = null
  let currentStartLineIndex = -1

  const blocks: OdooTestErrorBlock[] = []

  const flush = (endLineIndex: number) => {
    if (!inBlock || currentLines.length === 0) return
    const firstLine = currentLines[0] ?? ''
    const idx = blocks.length + 1
    blocks.push({
      id: stableIdForBlock(idx, firstLine),
      name: currentName,
      logger: currentLogger,
      startLineIndex: Math.max(0, currentStartLineIndex),
      endLineIndex: Math.max(Math.max(0, currentStartLineIndex), endLineIndex),
      timestamp: currentTimestamp,
      firstLine,
      text: currentLines.join('\n').trimEnd() + '\n',
    })
    inBlock = false
    currentLines = []
    currentName = null
    currentLogger = null
    currentTimestamp = null
    currentStartLineIndex = -1
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!isTimestampedOdooLogLine(line)) {
      if (inBlock) currentLines.push(line)
      continue
    }

    const parsed = parseTimestampedOdooLogLine(line)
    if (!parsed) {
      if (inBlock) currentLines.push(line)
      continue
    }

    if (parsed.level === 'INFO') {
      if (parsed.message.includes('Starting ')) {
        const m = parsed.message.match(/\bStarting\s+([^\s]+)/)
        if (m?.[1]) {
          lastStartingTest = m[1]
          startedTests.add(lastStartingTest)
        }
      }
      if (inBlock) flush(i - 1)
      continue
    }

    if (parsed.level === 'ERROR') {
      if (EXCLUDED_LOGGERS.has(parsed.logger)) continue
      if (!inBlock && isExpectedOfflineMailThreadError(parsed.logger, parsed.message)) continue
      if (!inBlock) {
        inBlock = true
        currentStartLineIndex = i
        currentName = inferTestNameFromErrorLine(line, lastStartingTest)
        currentLogger = parsed.logger
        currentTimestamp = parsed.timestamp
      }
      currentLines.push(line)
      continue
    }

    // Other timestamped levels (WARNING/DEBUG/CRITICAL...): keep them only if we're in a block.
    if (inBlock) currentLines.push(line)
  }

  if (inBlock) flush(lines.length - 1)

  const byClass = new Map<string, number>()
  for (const b of blocks) {
    const name = b.name ?? '(unknown)'
    const cls = classNameFromTestName(name)
    byClass.set(cls, (byClass.get(cls) ?? 0) + 1)
  }

  const failedByClass = [...byClass.entries()]
    .map(([className, count]) => ({ className, count }))
    .sort((a, b) => b.count - a.count || a.className.localeCompare(b.className))

  return { blocks, startedTests: [...startedTests], failedByClass }
}

