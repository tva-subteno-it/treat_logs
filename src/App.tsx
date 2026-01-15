import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { normalizeOdooLogLines, parseOdooTestErrors, type OdooTestErrorBlock } from './lib/odooTestErrors'

function App() {
  const [raw, setRaw] = useState<string>('')
  const [query, setQuery] = useState<string>('')
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const v = localStorage.getItem('treat_logs_theme')
    return v === 'light' ? 'light' : 'dark'
  })
  const [activeBlockIndex, setActiveBlockIndex] = useState<number>(-1)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const logScrollerRef = useRef<HTMLDivElement | null>(null)

  const parsed = useMemo(() => parseOdooTestErrors(raw), [raw])
  const normalizedLines = useMemo(() => normalizeOdooLogLines(raw), [raw])
  const errorLineFlags = useMemo(() => {
    const flags = new Uint8Array(normalizedLines.length)
    for (const b of parsed.blocks) {
      const start = Math.max(0, b.startLineIndex)
      const end = Math.min(normalizedLines.length - 1, b.endLineIndex)
      for (let i = start; i <= end; i++) flags[i] = 1
    }
    return flags
  }, [normalizedLines.length, parsed.blocks])
  const filteredBlocks = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return parsed.blocks
    return parsed.blocks.filter((b) => {
      const hay = `${b.name ?? ''}\n${b.logger ?? ''}\n${b.text}`.toLowerCase()
      return hay.includes(q)
    })
  }, [parsed.blocks, query])

  const startedTotal = parsed.startedTests.length > 0 ? parsed.startedTests.length : parsed.blocks.length

  const onPickFile = async (file: File) => {
    const text = await file.text()
    setRaw(text)
    setActiveBlockIndex(-1)
  }

  const pasteFromClipboard = async () => {
    const text = await navigator.clipboard.readText()
    setRaw(text)
    setActiveBlockIndex(-1)
  }

  const copyToClipboard = async (text: string) => {
    await navigator.clipboard.writeText(text)
  }

  const inferModuleName = (b: OdooTestErrorBlock): string | null => {
    const candidates = [b.logger ?? '', b.firstLine ?? '']
    for (const s of candidates) {
      const m = s.match(/\bodoo\.addons\.([a-zA-Z0-9_]+)\b/)
      if (m?.[1]) return m[1]
    }
    return null
  }

  const testTags = useMemo(() => {
    const tags: string[] = []
    let skippedCount = 0

    for (const b of parsed.blocks) {
      if (!b.name) {
        skippedCount += 1
        continue
      }
      const moduleName = inferModuleName(b)
      if (!moduleName) {
        skippedCount += 1
        continue
      }
      tags.push(`/${moduleName}:${b.name}`)
    }

    const unique = [...new Set(tags)].sort((a, b) => a.localeCompare(b))
    return { tags: unique, skippedCount }
  }, [parsed.blocks])

  const testTagsArg = useMemo(() => {
    if (testTags.tags.length === 0) return ''
    return `--test-tags=${testTags.tags.join(',')}`
  }, [testTags.tags])

  const downloadText = (filename: string, text: string) => {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const formatForExport = (blocks: OdooTestErrorBlock[]) => {
    return blocks
      .map((b, idx) => {
        const header = `============================================================ ${b.name ?? '(unknown)'} [${
          idx + 1
        }/${blocks.length}]`
        return `${header}\n${b.text}`
      })
      .join('\n')
      .trimEnd() + '\n'
  }

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('treat_logs_theme', theme)
  }, [theme])

  const jumpToBlock = (idx: number) => {
    const blocks = parsed.blocks
    if (blocks.length === 0) return
    const bounded = Math.max(0, Math.min(idx, blocks.length - 1))
    setActiveBlockIndex(bounded)
    const lineIndex = blocks[bounded]?.startLineIndex ?? -1
    if (lineIndex < 0) return
    const el = document.getElementById(`log-line-${lineIndex}`)
    if (el) el.scrollIntoView({ block: 'center' })
  }

  const prevError = () => {
    if (parsed.blocks.length === 0) return
    jumpToBlock(activeBlockIndex <= 0 ? parsed.blocks.length - 1 : activeBlockIndex - 1)
  }

  const nextError = () => {
    if (parsed.blocks.length === 0) return
    jumpToBlock(activeBlockIndex >= parsed.blocks.length - 1 ? 0 : activeBlockIndex + 1)
  }

  const activeRange = activeBlockIndex >= 0 ? parsed.blocks[activeBlockIndex] : null

  const renderLogLine = (line: string, i: number, extraClassName = '') => {
    const isInAnyErrorBlock = errorLineFlags[i] === 1
    const isErrorLine = isInAnyErrorBlock && /\sERROR\s/.test(line)
    return (
      <div
        key={i}
        id={`log-line-${i}`}
        className={`logLine${isInAnyErrorBlock ? ' inErrorBlock' : ''}${isErrorLine ? ' error' : ''}${extraClassName}`}
      >
        <span className="logGutter">{String(i + 1).padStart(5, ' ')}</span>
        <span className="logText">{line}</span>
      </div>
    )
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brandTitle">treat_logs</div>
          <div className="brandSub">Odoo test error extractor</div>
        </div>

        <div className="sideBlock">
          <button type="button" className="btn" onClick={() => fileInputRef.current?.click()}>
            Upload .txt
          </button>
          <input
            ref={fileInputRef}
            className="file"
            type="file"
            accept=".txt,text/plain,.log"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void onPickFile(f)
              e.currentTarget.value = ''
            }}
          />
          <button type="button" className="btn secondary" onClick={() => void pasteFromClipboard()}>
            Paste from clipboard
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => setRaw('')}
            disabled={!raw}
            title="Clear loaded logs"
          >
            Clear
          </button>
        </div>

        <div className="sideBlock">
          <div className="sideLabel">Theme</div>
          <div className="sideRow">
            <button
              type="button"
              className="btn secondary"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
            >
              Switch to {theme === 'dark' ? 'light' : 'dark'}
            </button>
          </div>
        </div>

        <div className="sideBlock">
          <div className="sideLabel">Summary</div>
          <div className="summaryStack">
            <div className="pill">
              <span className="pillLabel">Failed</span>
              <span className="pillValue">{parsed.blocks.length}</span>
            </div>
            <div className="pill">
              <span className="pillLabel">Total</span>
              <span className="pillValue">{startedTotal}</span>
            </div>
            <div className="pill">
              <span className="pillLabel">Showing</span>
              <span className="pillValue">{filteredBlocks.length}</span>
            </div>
          </div>
        </div>

        <div className="sideBlock">
          <div className="sideLabel">Navigation</div>
          <div className="sideRow">
            <button type="button" className="btn secondary" onClick={prevError} disabled={parsed.blocks.length === 0}>
              ← Prev
            </button>
            <button type="button" className="btn secondary" onClick={nextError} disabled={parsed.blocks.length === 0}>
              Next →
            </button>
          </div>
        </div>

        <div className="sideBlock">
          <div className="sideLabel">Filter</div>
          <input
            className="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="test name / logger / text…"
          />
        </div>

        <div className="sideBlock">
          <div className="sideLabel">Export</div>
          <div className="sideRow">
            <button
              type="button"
              className="btn secondary"
              onClick={() => void copyToClipboard(formatForExport(filteredBlocks))}
              disabled={filteredBlocks.length === 0}
            >
              Copy
            </button>
            <button
              type="button"
              className="btn secondary"
              onClick={() => downloadText('odoo_test_errors.txt', formatForExport(filteredBlocks))}
              disabled={filteredBlocks.length === 0}
            >
              Download
            </button>
          </div>
        </div>

        <div className="sideBlock">
          <div className="sideLabel">Re-run only failures</div>
          <div className="hint">
            Generated <code>--test-tags</code> from extracted errors.
          </div>
          <textarea
            className="sideTextarea"
            readOnly
            wrap="soft"
            value={testTagsArg}
            placeholder="Load logs to generate --test-tags…"
          />
          <div className="sideRow">
            <button
              type="button"
              className="btn"
              onClick={() => void copyToClipboard(testTagsArg)}
              disabled={!testTagsArg}
              title="Copy the --test-tags argument"
            >
              Copy --test-tags
            </button>
          </div>
          {testTags.skippedCount > 0 && (
            <div className="hint">Note: {testTags.skippedCount} block(s) could not be mapped to a test tag.</div>
          )}
        </div>
      </aside>

      <main className="main">
        <section className="panel logPanel">
          <div className="panelHeader">
            <h2>Full log (read-only)</h2>
            <div className="hint">Error lines are highlighted in red; use Prev/Next to jump between blocks.</div>
          </div>
          <div className="logScroller" ref={logScrollerRef}>
            {normalizedLines.length === 0 ? (
              <div className="empty">Upload a file or use “Paste from clipboard”.</div>
            ) : (
              <>
                {activeRange ? (
                  <>
                    {normalizedLines
                      .slice(0, activeRange.startLineIndex)
                      .map((line, i) => renderLogLine(line, i))}
                    <div className="logBlock activeBlock">
                      {normalizedLines
                        .slice(activeRange.startLineIndex, activeRange.endLineIndex + 1)
                        .map((line, idx) => renderLogLine(line, activeRange.startLineIndex + idx, ' inActiveBlock'))}
                    </div>
                    {normalizedLines
                      .slice(activeRange.endLineIndex + 1)
                      .map((line, idx) => renderLogLine(line, activeRange.endLineIndex + 1 + idx))}
                  </>
                ) : (
                  normalizedLines.map((line, i) => renderLogLine(line, i))
                )}
              </>
            )}
          </div>
        </section>

        <section className="panel errorsPanel">
          <div className="panelHeader">
            <h2>Extracted errors</h2>
            <div className="hint">Click a block to jump to its location in the full log.</div>
          </div>

          {parsed.failedByClass.length > 0 && (
            <div className="byClass">
              <div className="byClassTitle">Failed by class</div>
              <div className="byClassItems">
                {parsed.failedByClass.map((x) => (
                  <div key={x.className} className="byClassItem">
                    <span className="byClassName">{x.className}</span>
                    <span className="byClassCount">{x.count}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="results">
            {filteredBlocks.length === 0 ? (
              <div className="empty">
                {raw.trim().length === 0
                  ? 'Upload logs to extract errors.'
                  : 'No errors matched your filter (or none were detected).'}
              </div>
            ) : (
              filteredBlocks.map((b) => {
                const realIndex = parsed.blocks.findIndex((x) => x.id === b.id)
                const isActive = realIndex === activeBlockIndex
                return (
                  <details key={b.id} className={`block${isActive ? ' active' : ''}`} open={isActive}>
                    <summary
                      className="blockSummary"
                      onClick={(e) => {
                        // allow opening/closing, but also set active + jump
                        e.preventDefault()
                        jumpToBlock(realIndex)
                      }}
                    >
                      <div className="blockMain">
                        <div className="blockName">{b.name ?? '(unknown)'}</div>
                        <div className="blockMeta">
                          <span className="meta">{b.timestamp ?? 'no timestamp'}</span>
                          {b.logger && <span className="meta">{b.logger}</span>}
                          <span className="meta">lines {b.startLineIndex + 1}-{b.endLineIndex + 1}</span>
                        </div>
                      </div>
                      <div className="blockActions" onClick={(e) => e.preventDefault()}>
                        <button
                          type="button"
                          className="btn small secondary"
                          onClick={() => void copyToClipboard(b.text)}
                          title="Copy this error block"
                        >
                          Copy block
                        </button>
                      </div>
                    </summary>
                    <pre className="pre">{b.text}</pre>
                  </details>
                )
              })
            )}
          </div>
        </section>
      </main>
    </div>
  )
}

export default App
