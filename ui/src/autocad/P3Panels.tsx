import { useRef, useState } from 'react'
import { SAMPLE_MACROS } from './cadScript'
import type { SolveReport } from './constraintSolver'
import { exportBomCsv, type BomRow } from './dynamicBlocks'
import type { SketchConstraint, SketchConstraintType, XRefItem } from './types'

interface ConstraintsDrawerProps {
  constraints: SketchConstraint[]
  selectedIds: string[]
  lastSolve: SolveReport | null
  units: string
  onAddConstraint: (type: SketchConstraintType, value?: number) => void
  onDeleteConstraint: (id: string) => void
  onClearConstraints: () => void
  onSolve: () => void
  onClose: () => void
}

export function ConstraintsDrawer({
  constraints,
  selectedIds,
  lastSolve,
  units,
  onAddConstraint,
  onDeleteConstraint,
  onClearConstraints,
  onSolve,
  onClose,
}: ConstraintsDrawerProps) {
  const [valueInput, setValueInput] = useState('10')
  const numericVal = Number(valueInput)
  const safeVal = Number.isFinite(numericVal) && numericVal > 0 ? numericVal : undefined
  const mucSet = new Set(lastSolve?.mucIds ?? [])
  const oneSel = selectedIds.length >= 1
  const twoSel = selectedIds.length >= 2

  const statusTone =
    !lastSolve || !constraints.length
      ? 'border-[#2d374c] bg-[#0e1420] text-[#94a3b8]'
      : lastSolve.status === 'conflict'
        ? 'border-[#dc2626] bg-[#2a1215] text-[#fca5a5]'
        : lastSolve.status === 'fully'
          ? 'border-[#16a34a] bg-[#052e16] text-[#86efac]'
          : lastSolve.status === 'over'
            ? 'border-[#d97706] bg-[#2a1f0b] text-[#fde047]'
            : 'border-[#0284c7] bg-[#0c233a] text-[#7dd3fc]'

  const badgeLabel = !constraints.length
    ? 'IDLE'
    : !lastSolve
      ? 'PENDING'
      : lastSolve.status === 'conflict'
        ? 'CONFLICT (MUC)'
        : lastSolve.status === 'fully'
          ? 'FULLY (DOF=0)'
          : lastSolve.status === 'over'
            ? 'OVER-CONSTRAINED'
            : `UNDER (DOF=${lastSolve.dof})`

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-label="Parametric Constraints Studio"
      className="fixed top-[120px] right-[212px] z-40 flex max-h-[calc(100vh-180px)] w-[320px] flex-col rounded-xl border border-[#3b475f] bg-[#121722]/96 text-[11px] text-[#e2e8f0] shadow-2xl backdrop-blur-md"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-[#273041] px-3 py-2">
        <span className="font-semibold text-white">Parametric Constraints</span>
        <button type="button" onClick={onClose} className="rounded px-1 text-[#94a3b8] hover:bg-[#1f293d] hover:text-white">×</button>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
        <div className={`rounded-lg border px-2.5 py-2 ${statusTone}`}>
          <div className="flex items-center justify-between text-[10px] font-bold tracking-wide">
            <span>{badgeLabel}</span>
            {lastSolve && constraints.length > 0 && (
              <span className="num font-normal opacity-90">
                rank {lastSolve.rank}/{lastSolve.equationCount}
              </span>
            )}
          </div>
          <div className="mt-1 text-[10px] leading-snug opacity-95">
            {lastSolve ? lastSolve.message : 'Add geometric or dimensional constraints, then press Solve.'}
          </div>
          {lastSolve && lastSolve.mucIds.length > 0 && (
            <div className="mt-2 space-y-1 border-t border-[#dc2626]/40 pt-1.5">
              <div className="text-[9.5px] font-semibold text-[#fecaca]">Minimal Unsatisfiable Core (remove any to resolve):</div>
              <div className="flex flex-wrap gap-1">
                {lastSolve.mucIds.map((id) => {
                  const c = constraints.find((x) => x.id === id)
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onDeleteConstraint(id)}
                      className="rounded border border-[#ef4444] bg-[#450a0a] px-1.5 py-0.5 text-[9.5px] text-[#fecaca] hover:bg-[#7f1d1d]"
                    >
                      × {c ? `${c.type}${c.value !== undefined ? `=${c.value}` : ''}` : id}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[9.5px] uppercase tracking-wide text-[#94a3b8]">
            <span>Quick Add ({selectedIds.length} selected)</span>
            <label className="flex items-center gap-1 normal-case text-[#cbd5e1]">
              <span>Value</span>
              <input
                type="number"
                step="0.5"
                value={valueInput}
                onChange={(e) => setValueInput(e.target.value)}
                className="w-16 rounded border border-[#2d374c] bg-[#090d14] px-1.5 py-0.5 text-right text-[10px] text-white outline-none focus:border-[#3b82f6]"
              />
            </label>
          </div>
          <div className="grid grid-cols-3 gap-1">
            <button type="button" disabled={!oneSel} onClick={() => onAddConstraint('fix')} className="rounded border border-[#2d374c] bg-[#1a2232] px-1.5 py-1 text-[10px] hover:border-[#3b82f6] disabled:opacity-40">Fix</button>
            <button type="button" disabled={!oneSel} onClick={() => onAddConstraint('horizontal')} className="rounded border border-[#2d374c] bg-[#1a2232] px-1.5 py-1 text-[10px] hover:border-[#3b82f6] disabled:opacity-40">Horizontal</button>
            <button type="button" disabled={!oneSel} onClick={() => onAddConstraint('vertical')} className="rounded border border-[#2d374c] bg-[#1a2232] px-1.5 py-1 text-[10px] hover:border-[#3b82f6] disabled:opacity-40">Vertical</button>
            <button type="button" disabled={!twoSel} onClick={() => onAddConstraint('coincident')} className="rounded border border-[#2d374c] bg-[#1a2232] px-1.5 py-1 text-[10px] hover:border-[#3b82f6] disabled:opacity-40">Coincident</button>
            <button type="button" disabled={!twoSel} onClick={() => onAddConstraint('parallel')} className="rounded border border-[#2d374c] bg-[#1a2232] px-1.5 py-1 text-[10px] hover:border-[#3b82f6] disabled:opacity-40">Parallel</button>
            <button type="button" disabled={!twoSel} onClick={() => onAddConstraint('perpendicular')} className="rounded border border-[#2d374c] bg-[#1a2232] px-1.5 py-1 text-[10px] hover:border-[#3b82f6] disabled:opacity-40">Perp.</button>
            <button type="button" disabled={!twoSel} onClick={() => onAddConstraint('equal')} className="rounded border border-[#2d374c] bg-[#1a2232] px-1.5 py-1 text-[10px] hover:border-[#3b82f6] disabled:opacity-40">Equal</button>
            <button type="button" disabled={!oneSel} onClick={() => onAddConstraint('distance', safeVal ?? 10)} className="rounded border border-[#2d374c] bg-[#1a2232] px-1.5 py-1 text-[10px] hover:border-[#3b82f6] disabled:opacity-40">Dist ({units})</button>
            <button type="button" disabled={!oneSel} onClick={() => onAddConstraint('radius', safeVal ?? 5)} className="rounded border border-[#2d374c] bg-[#1a2232] px-1.5 py-1 text-[10px] hover:border-[#3b82f6] disabled:opacity-40">Radius</button>
            <button type="button" disabled={!oneSel} onClick={() => onAddConstraint('angle', safeVal ?? 45)} className="rounded border border-[#2d374c] bg-[#1a2232] px-1.5 py-1 text-[10px] hover:border-[#3b82f6] disabled:opacity-40">Angle (°)</button>
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-[9.5px] uppercase tracking-wide text-[#94a3b8]">
            <span>Active Constraints ({constraints.length})</span>
            {constraints.length > 0 && (
              <button type="button" onClick={onClearConstraints} className="normal-case text-[#fca5a5] hover:underline">Clear all</button>
            )}
          </div>
          {!constraints.length ? (
            <div className="rounded border border-dashed border-[#2d374c] px-2 py-3 text-center text-[10px] text-[#64748b]">
              No constraints yet. Select 1 or 2 entities and add a rule above.
            </div>
          ) : (
            <div className="max-h-44 space-y-1 overflow-y-auto pr-0.5">
              {constraints.map((c) => {
                const inMuc = mucSet.has(c.id)
                return (
                  <div
                    key={c.id}
                    className={`flex items-center justify-between rounded border px-2 py-1 text-[10px] ${
                      inMuc ? 'border-[#ef4444] bg-[#2a1215] text-[#fecaca]' : 'border-[#273041] bg-[#0b0f17] text-[#cbd5e1]'
                    }`}
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-semibold uppercase text-white">{c.type}</span>
                      {c.value !== undefined && <span className="num ml-1 text-[#93c5fd]">= {c.value}</span>}
                      <span className="ml-1.5 text-[9px] text-[#64748b]">
                        {c.a}{c.b ? ` ↔ ${c.b}` : ''}
                      </span>
                    </div>
                    <button
                      type="button"
                      title="Delete constraint"
                      onClick={() => onDeleteConstraint(c.id)}
                      className="ml-2 shrink-0 rounded px-1 text-[#94a3b8] hover:bg-[#3f1d1d] hover:text-[#fca5a5]"
                    >
                      ×
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t border-[#273041] px-3 py-2">
        <button
          type="button"
          onClick={onSolve}
          className="flex-1 rounded-lg bg-[#2563eb] py-1.5 text-[11px] font-semibold text-white hover:bg-[#1d4ed8]"
        >
          Solve Constraints
        </button>
      </div>
    </div>
  )
}

interface MacroConsoleRunOutput {
  ok: boolean
  logs: string[]
  error?: string
  errorLine?: number
  addedCount?: number
  modifiedCount?: number
  deletedCount?: number
  durationMs?: number
  steps?: number
  dryRun?: boolean
}

interface MacroConsoleDialogProps {
  onRun: (mode: 'js' | 'lisp', code: string, dryRun?: boolean) => MacroConsoleRunOutput
  onClose: () => void
}

interface SavedMacro {
  id: string
  name: string
  mode: 'js' | 'lisp'
  code: string
}

const SAVED_MACROS_KEY = 'cadlab_saved_macros_v1'

function loadSavedMacros(): SavedMacro[] {
  try {
    const raw = window.localStorage.getItem(SAVED_MACROS_KEY)
    const parsed = raw ? (JSON.parse(raw) as SavedMacro[]) : []
    return Array.isArray(parsed) ? parsed.filter((m) => m && typeof m.code === 'string' && (m.mode === 'js' || m.mode === 'lisp')) : []
  } catch {
    return []
  }
}

export function MacroConsoleDialog({ onRun, onClose }: MacroConsoleDialogProps) {
  const [mode, setMode] = useState<'js' | 'lisp'>('js')
  const [selectedSample, setSelectedSample] = useState(SAMPLE_MACROS[0].id)
  const [code, setCode] = useState(SAMPLE_MACROS[0].code)
  const [output, setOutput] = useState<string[]>(['Sandbox v2 ready · Static escape guard + shadowed globals · MAX 500 ops / 5000 LISP steps.'])
  const [lastErr, setLastErr] = useState<string | null>(null)
  const [lastStats, setLastStats] = useState<string | null>(null)
  const [showRef, setShowRef] = useState(false)
  const [savedMacros, setSavedMacros] = useState<SavedMacro[]>(loadSavedMacros)
  const [saveName, setSaveName] = useState('')

  const persistSaved = (next: SavedMacro[]) => {
    setSavedMacros(next)
    try { window.localStorage.setItem(SAVED_MACROS_KEY, JSON.stringify(next.slice(0, 30))) } catch {}
  }

  const loadSample = (id: string) => {
    const s = SAMPLE_MACROS.find((x) => x.id === id)
    if (s) {
      setSelectedSample(s.id)
      setMode(s.mode)
      setCode(s.code)
      setLastErr(null)
      return
    }
    const u = savedMacros.find((x) => x.id === id)
    if (u) {
      setSelectedSample(u.id)
      setMode(u.mode)
      setCode(u.code)
      setLastErr(null)
    }
  }

  const handleSaveMacro = () => {
    const name = saveName.trim() || `Macro ${savedMacros.length + 1}`
    const entry: SavedMacro = { id: `user_${Date.now().toString(36)}`, name: name.slice(0, 48), mode, code }
    persistSaved([entry, ...savedMacros.filter((m) => m.name !== entry.name)])
    setSelectedSample(entry.id)
    setSaveName('')
    setOutput((prev) => [...prev.slice(-14), `Saved "${entry.name}" locally (${mode.toUpperCase()}).`])
  }

  const handleDeleteSaved = () => {
    if (!selectedSample.startsWith('user_')) return
    const next = savedMacros.filter((m) => m.id !== selectedSample)
    persistSaved(next)
    setSelectedSample(SAMPLE_MACROS[0].id)
    setMode(SAMPLE_MACROS[0].mode)
    setCode(SAMPLE_MACROS[0].code)
  }

  const handleExport = () => {
    const ext = mode === 'js' ? 'js' : 'lsp'
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `cadlab-macro.${ext}`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleImportFile = (file: File | undefined) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : ''
      if (text) {
        setCode(text.slice(0, 40000))
        if (/\.(lsp|lisp)$/i.test(file.name)) setMode('lisp')
        else if (/\.js$/i.test(file.name)) setMode('js')
        setLastErr(null)
        setOutput((prev) => [...prev.slice(-14), `Loaded "${file.name}" (${text.length} chars).`])
      }
    }
    reader.readAsText(file)
  }

  const runCurrent = (dryRun = false) => {
    const res = onRun(mode, code, dryRun)
    const stats = `${res.durationMs ?? 0}ms · +${res.addedCount ?? 0} / ~${res.modifiedCount ?? 0} / -${res.deletedCount ?? 0}${res.steps !== undefined ? ` · ${res.steps} ops` : ''}${dryRun ? ' · DRY RUN' : ''}`
    setLastStats(stats)
    if (res.ok) {
      setLastErr(null)
      setOutput((prev) => [...prev.slice(-14), ...res.logs])
    } else {
      const errLabel = res.errorLine ? `Line ${res.errorLine}: ${res.error ?? 'Script error'}` : (res.error ?? 'Script error')
      setLastErr(errLabel)
      setOutput((prev) => [...prev.slice(-14), ...res.logs, `ERROR: ${errLabel}`])
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Macro & AutoLISP-lite Console"
        className="flex h-[min(88vh,650px)] w-[min(95vw,760px)] flex-col rounded-xl border border-[#3b475f] bg-[#141923] p-4 text-xs text-[#e2e8f0] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">Macro &amp; AutoLISP-lite Console v2</h2>
            <p className="text-[10px] text-[#94a3b8]">Sandboxed automation · Dry Run preview · 1 atomic Undo transaction · Plugin/Agent ready</p>
          </div>
          <div className="flex items-center gap-2">
            {lastStats && (
              <span className="rounded border border-[#2d374c] bg-[#0b0f17] px-2 py-0.5 font-mono text-[9.5px] text-[#93c5fd]">{lastStats}</span>
            )}
            <button type="button" onClick={onClose} aria-label="Close Macro Console" className="rounded px-2 py-0.5 text-[#94a3b8] hover:bg-[#1f293d] hover:text-white">×</button>
          </div>
        </div>

        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-[#2d374c] bg-[#0b0f17] p-0.5">
            {(['js', 'lisp'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`rounded px-2.5 py-1 text-[10.5px] font-medium ${mode === m ? 'bg-[#2563eb] text-white' : 'text-[#94a3b8] hover:text-white'}`}
              >
                {m === 'js' ? 'JS Macro' : 'AutoLISP-lite'}
              </button>
            ))}
          </div>
          <select
            value={selectedSample}
            onChange={(e) => loadSample(e.target.value)}
            aria-label="Sample macros"
            className="rounded border border-[#2d374c] bg-[#0b0f17] px-2 py-1 text-[10.5px] text-white"
          >
            <optgroup label="Built-in Samples">
              {SAMPLE_MACROS.map((s) => (
                <option key={s.id} value={s.id}>{s.label}</option>
              ))}
            </optgroup>
            {savedMacros.length > 0 && (
              <optgroup label="Saved Locally">
                {savedMacros.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.mode.toUpperCase()})</option>
                ))}
              </optgroup>
            )}
          </select>
          <button
            type="button"
            onClick={() => setShowRef((v) => !v)}
            className={`rounded border px-2 py-1 text-[10px] ${showRef ? 'border-[#3b82f6] bg-[#1e3a5f] text-white' : 'border-[#2d374c] bg-[#0b0f17] text-[#cbd5e1] hover:text-white'}`}
          >
            API Ref
          </button>
          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => runCurrent(true)}
              className="rounded-lg border border-[#3b82f6]/60 bg-[#1e3a5f]/50 px-3 py-1 text-[11px] font-medium text-[#bfdbfe] hover:bg-[#1e3a5f]"
            >
              Dry Run
            </button>
            <button
              type="button"
              onClick={() => runCurrent(false)}
              className="rounded-lg bg-[#16a34a] px-3.5 py-1 text-[11px] font-semibold text-white hover:bg-[#15803d]"
            >
              Run Macro
            </button>
          </div>
        </div>

        <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[10px]">
          <input
            type="text"
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            placeholder="Save macro name..."
            aria-label="Macro save name"
            className="w-40 rounded border border-[#2d374c] bg-[#0b0f17] px-2 py-1 text-[10px] text-white outline-none focus:border-[#3b82f6]"
          />
          <button type="button" onClick={handleSaveMacro} className="rounded border border-[#2d374c] bg-[#1a2232] px-2 py-1 text-[#cbd5e1] hover:text-white">Save</button>
          {selectedSample.startsWith('user_') && (
            <button type="button" onClick={handleDeleteSaved} className="rounded border border-[#7f1d1d] bg-[#2a1215] px-2 py-1 text-[#fca5a5] hover:text-white">Delete</button>
          )}
          <button type="button" onClick={handleExport} className="rounded border border-[#2d374c] bg-[#1a2232] px-2 py-1 text-[#cbd5e1] hover:text-white">Export .{mode === 'js' ? 'js' : 'lsp'}</button>
          <label className="cursor-pointer rounded border border-[#2d374c] bg-[#1a2232] px-2 py-1 text-[#cbd5e1] hover:text-white">
            Import
            <input type="file" accept=".js,.lsp,.lisp,.txt" className="hidden" onChange={(e) => { handleImportFile(e.target.files?.[0]); e.target.value = '' }} />
          </label>
        </div>

        {showRef && (
          <div className="mb-2 grid grid-cols-1 gap-2 rounded-lg border border-[#2d374c] bg-[#0b0f17] p-2.5 font-mono text-[9.5px] text-[#cbd5e1] sm:grid-cols-2">
            <div>
              <div className="mb-1 font-sans text-[10px] font-semibold text-[#93c5fd]">JS Macro (`cad.*`)</div>
              <div>Draw: line, rect, circle, arc, polyline, polygon, text, dim, block, solid3d, promptIR</div>
              <div>Query: layerList(), query(filter), bounds(filter), count(filter), units(), print(...)</div>
              <div>Edit: transform(ids, fn), translate(ids, dx, dy), rotate(ids, cx, cy, deg), remove(ids)</div>
            </div>
            <div>
              <div className="mb-1 font-sans text-[10px] font-semibold text-[#93c5fd]">AutoLISP-lite v2 (zero-eval)</div>
              <div>Forms: setq, defun, if, cond, when, progn, repeat, while, foreach, and, or, not</div>
              <div>Math/List: + - * / mod abs sqrt pow sin cos atan2 pi list car cdr nth length strcat rtos</div>
              <div>(command ...): LINE, RECT, CIRCLE, ARC, POLYGON, DIM, TEXT, BLOCK, SOLID3D, LAYER, TRANSLATE, ROTATE, ERASE</div>
            </div>
          </div>
        )}

        <textarea
          value={code}
          onChange={(e) => setCode(e.target.value)}
          spellCheck={false}
          aria-label="Macro code editor"
          className="min-h-0 flex-1 resize-none rounded-lg border border-[#2d374c] bg-[#090d14] p-3 font-mono text-[11px] leading-relaxed text-[#e2e8f0] outline-none focus:border-[#3b82f6]"
        />

        {lastErr && (
          <div className="mt-2 rounded border border-[#7f1d1d] bg-[#2a1215] px-2.5 py-1.5 text-[10.5px] text-[#fca5a5]">
            {lastErr}
          </div>
        )}

        <div className="mt-2 max-h-24 overflow-y-auto rounded-lg border border-[#273041] bg-[#0b0f17] px-2.5 py-1.5 font-mono text-[10px] text-[#86efac]">
          {output.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      </div>
    </div>
  )
}

interface XrefManagerDialogProps {
  xrefs: XRefItem[]
  onAttachFile: (name: string, content: string) => void
  onToggleVisible: (id: string) => void
  onSetOpacity: (id: string, opacity: number) => void
  onDetach: (id: string) => void
  onClose: () => void
}

export function XrefManagerDialog({
  xrefs,
  onAttachFile,
  onToggleVisible,
  onSetOpacity,
  onDetach,
  onClose,
}: XrefManagerDialogProps) {
  const inputRef = useRef<HTMLInputElement | null>(null)

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="XREF External References"
        className="flex max-h-[82vh] w-[min(94vw,540px)] flex-col rounded-xl border border-[#3b475f] bg-[#141923] p-4 text-xs text-[#e2e8f0] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".dxf,.json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (!f) return
            const r = new FileReader()
            r.onload = () => onAttachFile(f.name, String(r.result ?? ''))
            r.readAsText(f)
            e.target.value = ''
          }}
        />
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">External References (XREF)</h2>
            <p className="text-[10px] text-[#94a3b8]">Non-destructive faded locked DXF / JSON underlays</p>
          </div>
          <button type="button" onClick={onClose} className="rounded px-2 py-0.5 text-[#94a3b8] hover:bg-[#1f293d] hover:text-white">×</button>
        </div>

        <div className="mb-3 flex items-center justify-between">
          <span className="text-[10.5px] text-[#94a3b8]">{xrefs.length} attached underlay(s)</span>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="rounded-lg bg-[#2563eb] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1d4ed8]"
          >
            Attach DXF / JSON
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
          {!xrefs.length ? (
            <div className="rounded-lg border border-dashed border-[#2d374c] py-8 text-center text-[11px] text-[#64748b]">
              No external references attached yet. Attach a .dxf or .cadlab.json file as a locked background overlay.
            </div>
          ) : (
            xrefs.map((x) => (
              <div key={x.id} className="rounded-lg border border-[#273041] bg-[#0b0f17] p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-white">{x.name}</div>
                    <div className="text-[10px] text-[#94a3b8]">{x.entityCount} entities · locked underlay</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onToggleVisible(x.id)}
                      className={`rounded border px-2 py-0.5 text-[10px] ${x.visible ? 'border-[#16a34a] bg-[#052e16] text-[#86efac]' : 'border-[#334155] bg-[#1e293b] text-[#94a3b8]'}`}
                    >
                      {x.visible ? 'Visible' : 'Hidden'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDetach(x.id)}
                      className="rounded border border-[#7f1d1d] bg-[#2a1215] px-2 py-0.5 text-[10px] text-[#fca5a5] hover:bg-[#7f1d1d]"
                    >
                      Detach
                    </button>
                  </div>
                </div>
                <label className="mt-2 flex items-center gap-2 text-[10px] text-[#94a3b8]">
                  <span>Opacity</span>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round(x.opacity * 100)}
                    onChange={(e) => onSetOpacity(x.id, Number(e.target.value) / 100)}
                    className="flex-1 accent-[#3b82f6]"
                  />
                  <span className="num w-9 text-right text-[#cbd5e1]">{Math.round(x.opacity * 100)}%</span>
                </label>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}

interface BomScheduleDialogProps {
  docName: string
  rows: BomRow[]
  onInsertTable: (rows: BomRow[]) => void
  onClose: () => void
}

export function BomScheduleDialog({ docName, rows, onInsertTable, onClose }: BomScheduleDialogProps) {
  const totalQty = rows.reduce((s, r) => s + r.count, 0)

  const handleExportCsv = () => {
    const csv = exportBomCsv(rows)
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${docName}_BOM.csv`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="BOM / Block Schedule"
        className="flex max-h-[82vh] w-[min(94vw,660px)] flex-col rounded-xl border border-[#3b475f] bg-[#141923] p-4 text-xs text-[#e2e8f0] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">BOM / Block Schedule ({docName})</h2>
            <p className="text-[10px] text-[#94a3b8]">{rows.length} line item(s) · {totalQty} total block instance(s)</p>
          </div>
          <button type="button" onClick={onClose} className="rounded px-2 py-0.5 text-[#94a3b8] hover:bg-[#1f293d] hover:text-white">×</button>
        </div>

        <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-[#273041] bg-[#0b0f17]">
          {!rows.length ? (
            <div className="py-10 text-center text-[11px] text-[#64748b]">
              No block instances in this drawing. Insert Doors/Windows/Furniture or run BLOCKIFY first.
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-[10.5px]">
              <thead className="sticky top-0 bg-[#171e2b] text-[9.5px] uppercase tracking-wide text-[#94a3b8]">
                <tr>
                  <th className="border-b border-[#273041] px-2.5 py-2">Block</th>
                  <th className="border-b border-[#273041] px-2.5 py-2">Mark</th>
                  <th className="border-b border-[#273041] px-2.5 py-2">Layer</th>
                  <th className="border-b border-[#273041] px-2.5 py-2 text-right">Qty</th>
                  <th className="border-b border-[#273041] px-2.5 py-2">Size / Spec</th>
                  <th className="border-b border-[#273041] px-2.5 py-2">Notes</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={`${r.blockName}-${r.mark}-${i}`} className="border-b border-[#1d2534] hover:bg-[#141c2b]">
                    <td className="px-2.5 py-1.5 font-semibold text-white">{r.blockName}</td>
                    <td className="px-2.5 py-1.5 text-[#fde047]">{r.mark}</td>
                    <td className="px-2.5 py-1.5 text-[#93c5fd]">{r.layer}</td>
                    <td className="num px-2.5 py-1.5 text-right font-semibold text-[#4ade80]">{r.count}</td>
                    <td className="px-2.5 py-1.5 text-[#cbd5e1]">{r.sampleSize}</td>
                    <td className="px-2.5 py-1.5 text-[#94a3b8]">{r.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="mt-3 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={!rows.length}
            onClick={handleExportCsv}
            className="rounded-lg border border-[#334155] bg-[#1a2232] px-3 py-1.5 text-[11px] font-medium text-[#e2e8f0] hover:border-[#3b82f6] disabled:opacity-40"
          >
            Export CSV
          </button>
          <button
            type="button"
            disabled={!rows.length}
            onClick={() => onInsertTable(rows)}
            className="rounded-lg bg-[#2563eb] px-3.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1d4ed8] disabled:opacity-40"
          >
            Insert Table on Canvas
          </button>
        </div>
      </div>
    </div>
  )
}
