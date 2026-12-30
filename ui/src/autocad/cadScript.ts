// Sandboxed JS Macro v2 & zero-eval AutoLISP-lite v2 script engine.
// Pure ES2023 (zero DOM/network/React deps) — shared by UI and cad-lab-core.
//
// Honest security note: in-process JS global shadowing + static escape checks block
// accidental or casual escapes (window/fetch/constructor/eval/import), but true
// isolation for untrusted third-party scripts requires a Web Worker / isolated realm.

import { compileDesignIRTo2D } from './designIR'
import { drawingBBox, entityBBox, nextId, rotateEntity, translateEntity } from './geometry'
import { compilePromptToDesignIR } from './promptEngine'
import type { CadDocument, CadEntity, CadLayer, Solid3DSpec, Vec2 } from './types'

export interface ScriptRunOptions {
  dryRun?: boolean
  maxOps?: number
  maxSteps?: number
  maxMs?: number
}

export interface ScriptRunResult {
  ok: boolean
  entities: CadEntity[]
  addedCount: number
  modifiedCount?: number
  deletedCount?: number
  logs: string[]
  error?: string
  errorLine?: number
  steps?: number
  durationMs?: number
  dryRun?: boolean
}

export interface ScriptQueryFilter {
  type?: CadEntity['type']
  layerId?: string
  color?: string
  labelIncludes?: string
  hasSolid3d?: boolean
  minX?: number
  maxX?: number
  minY?: number
  maxY?: number
}

export interface SampleMacroDef {
  id: string
  mode: 'js' | 'lisp'
  label: string
  code: string
}

export const SAMPLE_MACROS: SampleMacroDef[] = [
  {
    id: 'bolt_circle',
    mode: 'js',
    label: 'Bolt-Circle Flange (JS)',
    code: `// Mechanical 8-bolt mounting flange at (10, 10)
const cx = 10, cy = 10, outerR = 6, bcdR = 4.2, bolts = 8;
cad.circle(cx, cy, outerR);
cad.circle(cx, cy, 2.0);
for (let i = 0; i < bolts; i++) {
  const a = (i * Math.PI * 2) / bolts;
  cad.circle(cx + Math.cos(a) * bcdR, cy + Math.sin(a) * bcdR, 0.45);
}
cad.text(cx, cy - outerR - 1.2, 'FLANGE 8xM10 BCD 8.4');`,
  },
  {
    id: 'stair_run',
    mode: 'js',
    label: 'Architectural Stair Run (JS)',
    code: `// 10-tread straight stair flight
const steps = 10, tread = 1.0, width = 3.5;
for (let i = 0; i <= steps; i++) {
  cad.line(i * tread, 0, i * tread, width);
}
cad.rect(0, 0, steps * tread, width);
cad.text((steps * tread) / 2, width + 0.8, 'STAIR UP (10 TREADS)');`,
  },
  {
    id: 'query_recolor',
    mode: 'js',
    label: 'Query & Transform Existing (JS)',
    code: `// Inspect layers, query unlocked entities, clone offset + highlight
cad.print('Layers: ' + cad.layerList().map((l) => l.id).join(', '));
const hits = cad.query({ type: 'circle' });
cad.print('Found circles: ' + hits.length);
if (hits.length > 0) {
  cad.transform(hits.map((h) => h.id), (e) => ({ ...e, color: '#38bdf8' }));
} else {
  cad.circle(4, 4, 2, { color: '#38bdf8', label: 'Marker' });
  cad.dim(2, 4, 6, 4, -1.6);
}`,
  },
  {
    id: 'tower_3d',
    mode: 'js',
    label: 'Stepped 3D Tower (JS)',
    code: `// True 3D primitive stack rendered in Live 3D Iso / 2V split
cad.solid3d({ kind: 'box', x: 0, y: 0, z: 0, width: 10, depth: 10, height: 2, color: '#64748b', material: 'concrete', label: 'Base Plinth' });
cad.solid3d({ kind: 'cylinder', x: 0, y: 0, z: 2, radius: 3.4, height: 6, color: '#93c5fd', material: 'steel', label: 'Shaft' });
cad.solid3d({ kind: 'cone', x: 0, y: 0, z: 8, radius: 3.8, radiusTop: 0, height: 3, color: '#38bdf8', material: 'pla', label: 'Cap' });
cad.print('3D tower stacked (switch to 2V or 3D Iso to inspect).');`,
  },
  {
    id: 'lisp_grid',
    mode: 'lisp',
    label: 'Column Grid Frame (LISP-lite)',
    code: `; AutoLISP-lite routine: 4-bay structural grid
(setq i 0)
(repeat 5
  (command "LINE" (* i 4) 0 (* i 4) 12)
  (setq i (+ i 1))
)
(command "LINE" 0 0 16 0)
(command "LINE" 0 6 16 6)
(command "LINE" 0 12 16 12)
(command "TEXT" 8 13 "GRID 4x4m")`,
  },
  {
    id: 'lisp_truss',
    mode: 'lisp',
    label: 'Parametric Truss w/ defun (LISP-lite)',
    code: `; AutoLISP-lite v2: defun + if + foreach + trig
(defun draw-bay (x span h)
  (command "LINE" x 0 (+ x span) 0)
  (command "LINE" x h (+ x span) h)
  (command "LINE" x 0 x h)
  (if (= (mod x 6) 0)
    (command "LINE" x 0 (+ x span) h)
    (command "LINE" x h (+ x span) 0))
)
(foreach bx (list 0 3 6 9)
  (draw-bay bx 3 2.5))
(command "LINE" 12 0 12 2.5)
(command "TEXT" 6 3.5 (strcat "TRUSS SPAN 12 " (getvar "UNITS")))`,
  },
]

const DEFAULT_MAX_OPS = 500
const DEFAULT_MAX_STEPS = 5000
const DEFAULT_MAX_MS = 1500
const MAX_CALL_DEPTH = 64

function baseEnt(layerId: string, color = 'ByLayer'): Omit<CadEntity, 'id' | 'type'> {
  return {
    layerId,
    color,
    linetype: 'ByLayer',
    lineweight: 0,
    transparency: 0,
    material: 'ByLayer',
    thickness: layerId === 'walls' ? 9.0 : 0,
  }
}

function cloneEntity(e: CadEntity): CadEntity {
  return {
    ...e,
    points: e.points ? e.points.map((p) => ({ x: p.x, y: p.y })) : undefined,
    bulges: e.bulges ? [...e.bulges] : undefined,
    holes: e.holes ? e.holes.map((loop) => loop.map((p) => ({ x: p.x, y: p.y }))) : undefined,
    attribs: e.attribs ? { ...e.attribs } : undefined,
    hatchLines: e.hatchLines ? e.hatchLines.map((s) => ({ ...s })) : undefined,
    hatchCentroid: e.hatchCentroid ? { ...e.hatchCentroid } : undefined,
    hatchInertia: e.hatchInertia ? { ...e.hatchInertia } : undefined,
    solid3d: e.solid3d ? { ...e.solid3d } : undefined,
  }
}

function deepFreeze<T>(val: T): T {
  if (val && typeof val === 'object') {
    Object.freeze(val)
    for (const k of Object.keys(val as Record<string, unknown>)) {
      deepFreeze((val as Record<string, unknown>)[k])
    }
  }
  return val
}

function finiteOr(v: unknown, fallback: number): number {
  const n = Number(v)
  return Number.isFinite(n) ? n : fallback
}

function stripJsCommentsAndStrings(code: string): string {
  let out = ''
  let i = 0
  const templateBraceStack: number[] = []
  while (i < code.length) {
    const ch = code[i]
    const next = code[i + 1]
    if (ch === '/' && next === '/') {
      while (i < code.length && code[i] !== '\n') i++
      out += '\n'
      continue
    }
    if (ch === '/' && next === '*') {
      i += 2
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) {
        if (code[i] === '\n') out += '\n'
        i++
      }
      i += 2
      out += ' '
      continue
    }
    if (ch === '{' && templateBraceStack.length > 0) {
      templateBraceStack[templateBraceStack.length - 1]++
      out += ch
      i++
      continue
    }
    if (ch === '}' && templateBraceStack.length > 0) {
      if (templateBraceStack[templateBraceStack.length - 1] === 0) {
        templateBraceStack.pop()
        i++
        // Resume scanning the remainder of the enclosing template literal
        while (i < code.length) {
          if (code[i] === '\\') { i += 2; continue }
          if (code[i] === '`') { i++; break }
          if (code[i] === '$' && code[i + 1] === '{') {
            templateBraceStack.push(0)
            out += ' '
            i += 2
            break
          }
          if (code[i] === '\n') out += '\n'
          i++
        }
        out += ' '
        continue
      }
      templateBraceStack[templateBraceStack.length - 1]--
      out += ch
      i++
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      const q = ch
      i++
      while (i < code.length) {
        if (code[i] === '\\') { i += 2; continue }
        if (code[i] === q) { i++; break }
        if (q === '`' && code[i] === '$' && code[i + 1] === '{') {
          templateBraceStack.push(0)
          out += ' '
          i += 2
          break
        }
        if (code[i] === '\n') out += '\n'
        i++
      }
      out += ' '
      continue
    }
    out += ch
    i++
  }
  return out
}

const BLOCKED_JS_PATTERNS: { regex: RegExp; reason: string }[] = [
  { regex: /\bconstructor\b/, reason: 'Access to "constructor" is blocked in the macro sandbox.' },
  { regex: /\b__proto__\b/, reason: 'Access to "__proto__" is blocked in the macro sandbox.' },
  { regex: /\bprototype\b/, reason: 'Access to "prototype" is blocked in the macro sandbox.' },
  { regex: /\bimport\s*\(/, reason: 'Dynamic import() is blocked in the macro sandbox.' },
  { regex: /\bFunction\b/, reason: 'Dynamic Function() construction is blocked in the macro sandbox.' },
  { regex: /\beval\b/, reason: 'eval() is blocked in the macro sandbox.' },
  { regex: /\bReflect\b/, reason: 'Reflect is blocked in the macro sandbox.' },
  { regex: /\bProxy\b/, reason: 'Proxy is blocked in the macro sandbox.' },
]

export function checkJsSandboxSafety(code: string): { ok: true } | { ok: false; error: string } {
  const scrubbed = stripJsCommentsAndStrings(code)
  for (const rule of BLOCKED_JS_PATTERNS) {
    if (rule.regex.test(scrubbed)) return { ok: false, error: rule.reason }
  }
  return { ok: true }
}

function matchesQuery(e: CadEntity, filter?: ScriptQueryFilter): boolean {
  if (!filter) return true
  if (filter.type && e.type !== filter.type) return false
  if (filter.layerId && e.layerId !== filter.layerId) return false
  if (filter.color && e.color.toLowerCase() !== filter.color.toLowerCase()) return false
  if (filter.labelIncludes && !(e.label ?? e.text ?? '').toLowerCase().includes(filter.labelIncludes.toLowerCase())) return false
  if (filter.hasSolid3d !== undefined && Boolean(e.solid3d) !== filter.hasSolid3d) return false
  if (filter.minX !== undefined || filter.maxX !== undefined || filter.minY !== undefined || filter.maxY !== undefined) {
    const bb = entityBBox(e)
    if (filter.minX !== undefined && bb.maxX < filter.minX) return false
    if (filter.maxX !== undefined && bb.minX > filter.maxX) return false
    if (filter.minY !== undefined && bb.maxY < filter.minY) return false
    if (filter.maxY !== undefined && bb.minY > filter.maxY) return false
  }
  return true
}

function isLayerLocked(layers: CadLayer[], layerId: string): boolean {
  return layers.find((l) => l.id === layerId)?.locked ?? false
}

export function runJsMacro(doc: CadDocument, code: string, opts: ScriptRunOptions = {}): ScriptRunResult {
  const t0 = Date.now()
  const maxOps = Math.max(1, Math.min(2000, opts.maxOps ?? DEFAULT_MAX_OPS))
  const dryRun = Boolean(opts.dryRun)
  const safety = checkJsSandboxSafety(code)
  if (!safety.ok) {
    return {
      ok: false,
      entities: doc.entities,
      addedCount: 0,
      modifiedCount: 0,
      deletedCount: 0,
      logs: [],
      error: safety.error,
      durationMs: Date.now() - t0,
      dryRun,
    }
  }

  const working: CadEntity[] = doc.entities.map(cloneEntity)
  const addedIds = new Set<string>()
  const modifiedIds = new Set<string>()
  const deletedIds = new Set<string>()
  const logs: string[] = []
  let activeLayer = doc.activeLayerId || '0'
  let activeColor = 'ByLayer'
  let opCount = 0

  const bumpOp = (count = 1) => {
    opCount += count
    if (opCount > maxOps) throw new Error(`Script exceeded max ${maxOps} entities/operations.`)
  }
  const pushEntity = (ent: CadEntity) => {
    bumpOp(1)
    working.push(ent)
    addedIds.add(ent.id)
    return ent.id
  }
  const getLockedErr = (e: CadEntity) => isLayerLocked(doc.layers, e.layerId)

  const cad = Object.freeze({
    // State / context
    layer: (id: string) => { activeLayer = String(id).slice(0, 32) },
    color: (c: string) => { activeColor = String(c).slice(0, 24) },
    units: () => doc.units,
    layerList: () => deepFreeze(doc.layers.map((l) => ({ ...l }))),
    bounds: (filter?: ScriptQueryFilter) => {
      const list = filter ? working.filter((e) => matchesQuery(e, filter)) : working
      return deepFreeze(drawingBBox(list))
    },
    count: (filter?: ScriptQueryFilter) => (filter ? working.filter((e) => matchesQuery(e, filter)).length : working.length),
    query: (filter?: ScriptQueryFilter) => deepFreeze(working.filter((e) => matchesQuery(e, filter)).map(cloneEntity)),
    print: (...msgs: unknown[]) => {
      if (logs.length < 200) logs.push(msgs.map((m) => (typeof m === 'object' ? JSON.stringify(m) : String(m))).join(' '))
    },

    // Creation helpers
    line: (x1: number, y1: number, x2: number, y2: number, extra?: { color?: string; layerId?: string; label?: string }) =>
      pushEntity({
        ...baseEnt(extra?.layerId ?? activeLayer, extra?.color ?? activeColor),
        id: nextId('scr'),
        type: 'line',
        x: finiteOr(x1, 0),
        y: finiteOr(y1, 0),
        x2: finiteOr(x2, 0),
        y2: finiteOr(y2, 0),
        label: extra?.label ? String(extra.label).slice(0, 80) : undefined,
      }),
    rect: (x: number, y: number, w: number, h: number, extra?: { color?: string; layerId?: string; thickness?: number; hatchPattern?: CadEntity['hatchPattern']; label?: string }) =>
      pushEntity({
        ...baseEnt(extra?.layerId ?? activeLayer, extra?.color ?? activeColor),
        id: nextId('scr'),
        type: 'rect',
        x: finiteOr(x, 0),
        y: finiteOr(y, 0),
        w: Math.max(0.05, Math.abs(finiteOr(w, 1))),
        h: Math.max(0.05, Math.abs(finiteOr(h, 1))),
        thickness: extra?.thickness !== undefined ? finiteOr(extra.thickness, 0) : (extra?.layerId ?? activeLayer) === 'walls' ? 9.0 : 0,
        hatchPattern: extra?.hatchPattern,
        label: extra?.label ? String(extra.label).slice(0, 80) : undefined,
      }),
    circle: (x: number, y: number, r: number, extra?: { color?: string; layerId?: string; thickness?: number; label?: string }) =>
      pushEntity({
        ...baseEnt(extra?.layerId ?? activeLayer, extra?.color ?? activeColor),
        id: nextId('scr'),
        type: 'circle',
        x: finiteOr(x, 0),
        y: finiteOr(y, 0),
        r: Math.max(0.05, Math.abs(finiteOr(r, 1))),
        thickness: extra?.thickness !== undefined ? finiteOr(extra.thickness, 0) : 0,
        label: extra?.label ? String(extra.label).slice(0, 80) : undefined,
      }),
    arc: (x: number, y: number, r: number, startDeg: number, endDeg: number, extra?: { color?: string; layerId?: string; label?: string }) =>
      pushEntity({
        ...baseEnt(extra?.layerId ?? activeLayer, extra?.color ?? activeColor),
        id: nextId('scr'),
        type: 'arc',
        x: finiteOr(x, 0),
        y: finiteOr(y, 0),
        r: Math.max(0.05, Math.abs(finiteOr(r, 1))),
        startAngle: (finiteOr(startDeg, 0) * Math.PI) / 180,
        endAngle: (finiteOr(endDeg, 90) * Math.PI) / 180,
        label: extra?.label ? String(extra.label).slice(0, 80) : undefined,
      }),
    polyline: (points: Vec2[], closed = false, bulges?: number[], extra?: { color?: string; layerId?: string; label?: string }) => {
      if (!Array.isArray(points) || points.length < 2) throw new Error('cad.polyline requires at least 2 points.')
      return pushEntity({
        ...baseEnt(extra?.layerId ?? activeLayer, extra?.color ?? activeColor),
        id: nextId('scr'),
        type: 'polyline',
        points: points.slice(0, 200).map((p) => ({ x: finiteOr(p.x, 0), y: finiteOr(p.y, 0) })),
        closed: Boolean(closed),
        bulges: Array.isArray(bulges) ? bulges.slice(0, 200).map((b) => finiteOr(b, 0)) : undefined,
        label: extra?.label ? String(extra.label).slice(0, 80) : undefined,
      })
    },
    polygon: (cx: number, cy: number, r: number, sides = 6, extra?: { color?: string; layerId?: string; thickness?: number; label?: string }) => {
      const n = Math.max(3, Math.min(32, Math.round(finiteOr(sides, 6))))
      const rad = Math.max(0.05, Math.abs(finiteOr(r, 1)))
      const x0 = finiteOr(cx, 0)
      const y0 = finiteOr(cy, 0)
      const pts: Vec2[] = Array.from({ length: n }, (_, i) => {
        const a = (i * Math.PI * 2) / n
        return { x: x0 + Math.cos(a) * rad, y: y0 + Math.sin(a) * rad }
      })
      return pushEntity({
        ...baseEnt(extra?.layerId ?? activeLayer, extra?.color ?? activeColor),
        id: nextId('scr'),
        type: 'polygon',
        points: pts,
        closed: true,
        sides: n,
        x: x0,
        y: y0,
        r: rad,
        thickness: extra?.thickness !== undefined ? finiteOr(extra.thickness, 0) : 0,
        label: extra?.label ? String(extra.label).slice(0, 80) : undefined,
      })
    },
    text: (x: number, y: number, text: string, fontSize = 0.7, extra?: { color?: string; layerId?: string }) =>
      pushEntity({
        ...baseEnt(extra?.layerId ?? 'text', extra?.color ?? activeColor),
        id: nextId('scr'),
        type: 'text',
        x: finiteOr(x, 0),
        y: finiteOr(y, 0),
        text: String(text).slice(0, 200),
        fontSize: Math.max(0.05, Math.min(1000, finiteOr(fontSize, 0.7))),
      }),
    dim: (x1: number, y1: number, x2: number, y2: number, offset = 1.5) =>
      pushEntity({
        ...baseEnt('dimensions', activeColor),
        id: nextId('scr'),
        type: 'dimension',
        x: finiteOr(x1, 0),
        y: finiteOr(y1, 0),
        x2: finiteOr(x2, 0),
        y2: finiteOr(y2, 0),
        dimOffset: finiteOr(offset, 1.5),
        dimStyleId: doc.activeDimStyleId,
      }),
    block: (blockName: string, x: number, y: number, extra?: { rotationDeg?: number; scale?: number; layerId?: string; attribs?: Record<string, string>; label?: string }) =>
      pushEntity({
        ...baseEnt(extra?.layerId ?? activeLayer, activeColor),
        id: nextId('scr'),
        type: 'block',
        blockName: String(blockName).slice(0, 48),
        x: finiteOr(x, 0),
        y: finiteOr(y, 0),
        rotation: (finiteOr(extra?.rotationDeg, 0) * Math.PI) / 180,
        scale: Math.max(0.05, Math.min(50, finiteOr(extra?.scale, 1))),
        attribs: extra?.attribs ? Object.fromEntries(Object.entries(extra.attribs).slice(0, 12).map(([k, v]) => [k.slice(0, 24), String(v).slice(0, 64)])) : undefined,
        label: extra?.label ? String(extra.label).slice(0, 80) : undefined,
      }),
    solid3d: (spec: Solid3DSpec & { x?: number; y?: number; color?: string; material?: string; layerId?: string; label?: string }) => {
      const kind = spec.kind
      if (!['box', 'cylinder', 'sphere', 'cone', 'wedge'].includes(kind)) {
        throw new Error(`Unsupported solid3d kind: ${String(kind)}`)
      }
      const x = finiteOr(spec.x, 0)
      const y = finiteOr(spec.y, 0)
      const h = Math.max(0.05, Math.abs(finiteOr(spec.height, 2)))
      const solidSpec: Solid3DSpec = {
        kind,
        z: finiteOr(spec.z, 0),
        width: spec.width !== undefined ? Math.max(0.05, Math.abs(finiteOr(spec.width, 2))) : undefined,
        depth: spec.depth !== undefined ? Math.max(0.05, Math.abs(finiteOr(spec.depth, 2))) : undefined,
        height: h,
        radius: spec.radius !== undefined ? Math.max(0.05, Math.abs(finiteOr(spec.radius, 1))) : undefined,
        radiusTop: spec.radiusTop !== undefined ? Math.max(0, Math.abs(finiteOr(spec.radiusTop, 0))) : undefined,
        segments: spec.segments !== undefined ? Math.max(6, Math.min(96, Math.round(finiteOr(spec.segments, 24)))) : undefined,
        operation: spec.operation ?? 'solid',
      }
      const isRound = kind === 'cylinder' || kind === 'cone' || kind === 'sphere'
      const base: CadEntity = {
        ...baseEnt(spec.layerId ?? activeLayer, spec.color ?? '#38bdf8'),
        id: nextId('scr3d'),
        type: isRound ? 'circle' : 'rect',
        material: spec.material ? String(spec.material).slice(0, 32) : 'pla',
        thickness: kind === 'sphere' ? Math.max(0.05, (solidSpec.radius ?? h / 2) * 2) : h,
        solid3d: solidSpec,
        label: spec.label ? String(spec.label).slice(0, 80) : `3D ${kind}`,
      }
      if (isRound) {
        base.x = x
        base.y = y
        base.r = Math.max(0.05, solidSpec.radius ?? (solidSpec.width ? solidSpec.width / 2 : h / 2))
      } else {
        const w = Math.max(0.05, solidSpec.width ?? 2)
        const d = Math.max(0.05, solidSpec.depth ?? w)
        base.x = x - w / 2
        base.y = y - d / 2
        base.w = w
        base.h = d
      }
      return pushEntity(base)
    },
    promptIR: (prompt: string) => {
      const ir = compilePromptToDesignIR(String(prompt), doc.units)
      const generated = compileDesignIRTo2D(ir)
      for (const g of generated) pushEntity(g)
      return generated.length
    },

    // Mutation helpers (locked-layer safe, atomic tracking)
    transform: (ids: string[], fn: (entity: CadEntity) => CadEntity | null | undefined) => {
      if (!Array.isArray(ids) || typeof fn !== 'function') throw new Error('cad.transform(ids, fn) expects an array and a function.')
      const idSet = new Set(ids.map(String))
      let changed = 0
      for (let i = 0; i < working.length; i++) {
        const cur = working[i]
        if (!idSet.has(cur.id)) continue
        if (getLockedErr(cur)) { logs.push(`Skipped locked entity ${cur.id}.`); continue }
        bumpOp(1)
        const res = fn(cloneEntity(cur))
        if (res && typeof res === 'object') {
          working[i] = { ...cloneEntity(res), id: cur.id, type: cur.type }
          if (!addedIds.has(cur.id)) modifiedIds.add(cur.id)
          changed++
        }
      }
      return changed
    },
    translate: (ids: string[], dx: number, dy: number) => {
      const idSet = new Set(ids.map(String))
      const mx = finiteOr(dx, 0)
      const my = finiteOr(dy, 0)
      let changed = 0
      for (let i = 0; i < working.length; i++) {
        const cur = working[i]
        if (!idSet.has(cur.id) || getLockedErr(cur)) continue
        bumpOp(1)
        working[i] = translateEntity(cur, mx, my)
        if (!addedIds.has(cur.id)) modifiedIds.add(cur.id)
        changed++
      }
      return changed
    },
    rotate: (ids: string[], cx: number, cy: number, deg: number) => {
      const idSet = new Set(ids.map(String))
      const center = { x: finiteOr(cx, 0), y: finiteOr(cy, 0) }
      const rad = (finiteOr(deg, 0) * Math.PI) / 180
      let changed = 0
      for (let i = 0; i < working.length; i++) {
        const cur = working[i]
        if (!idSet.has(cur.id) || getLockedErr(cur)) continue
        bumpOp(1)
        working[i] = rotateEntity(cur, center, rad)
        if (!addedIds.has(cur.id)) modifiedIds.add(cur.id)
        changed++
      }
      return changed
    },
    remove: (ids: string[]) => {
      const idSet = new Set(ids.map(String))
      const kept: CadEntity[] = []
      let removed = 0
      for (const cur of working) {
        if (idSet.has(cur.id)) {
          if (getLockedErr(cur)) {
            logs.push(`Skipped locked entity ${cur.id}.`)
            kept.push(cur)
            continue
          }
          bumpOp(1)
          if (addedIds.has(cur.id)) addedIds.delete(cur.id)
          else {
            modifiedIds.delete(cur.id)
            deletedIds.add(cur.id)
          }
          removed++
        } else {
          kept.push(cur)
        }
      }
      working.length = 0
      for (const k of kept) working.push(k)
      return removed
    },
  })

  try {
    const shadowed = [
      'window', 'document', 'fetch', 'localStorage', 'sessionStorage', 'indexedDB',
      'navigator', 'location', 'globalThis', 'self', 'XMLHttpRequest', 'WebSocket',
      'EventSource', 'Worker', 'SharedWorker', 'Function', 'importScripts',
      'Proxy', 'Reflect', 'process', 'require', 'module', 'exports', 'global',
      'setTimeout', 'setInterval',
    ]
    const fn = new Function('cad', 'Math', ...shadowed, `"use strict";\n${code}`)
    fn(cad, Math, ...shadowed.map(() => undefined))

    const addedCount = addedIds.size
    const modifiedCount = modifiedIds.size
    const deletedCount = deletedIds.size
    const prefix = dryRun ? '[DRY RUN] ' : ''
    return {
      ok: true,
      entities: dryRun ? doc.entities : working,
      addedCount,
      modifiedCount,
      deletedCount,
      logs: [...logs, `${prefix}JS Macro: +${addedCount} added, ~${modifiedCount} modified, -${deletedCount} deleted.`],
      steps: opCount,
      durationMs: Date.now() - t0,
      dryRun,
    }
  } catch (err) {
    return {
      ok: false,
      entities: doc.entities,
      addedCount: 0,
      modifiedCount: 0,
      deletedCount: 0,
      logs,
      error: err instanceof Error ? err.message : 'Script error',
      steps: opCount,
      durationMs: Date.now() - t0,
      dryRun,
    }
  }
}

// ---------------------------------------------------------------------------
// Zero-eval AutoLISP-lite v2 (strict tokenizer, line errors, defun, control flow)
// ---------------------------------------------------------------------------

type LispVal = number | string | boolean | null | LispVal[]
interface LispToken {
  kind: 'lparen' | 'rparen' | 'string' | 'number' | 'symbol'
  text: string
  line: number
}
interface LispAstNode {
  val: number | string | boolean | null | LispAstNode[]
  line: number
}
interface LispFnDef {
  params: string[]
  body: LispAstNode[]
}

function tokenizeLisp(src: string): LispToken[] {
  const tokens: LispToken[] = []
  let i = 0
  let line = 1
  while (i < src.length) {
    const ch = src[i]
    if (ch === '\n') { line++; i++; continue }
    if (/\s/.test(ch)) { i++; continue }
    if (ch === ';') {
      while (i < src.length && src[i] !== '\n') i++
      continue
    }
    if (ch === '(') { tokens.push({ kind: 'lparen', text: '(', line }); i++; continue }
    if (ch === ')') { tokens.push({ kind: 'rparen', text: ')', line }); i++; continue }
    if (ch === '"') {
      const startLine = line
      let s = ''
      i++
      let closed = false
      while (i < src.length) {
        if (src[i] === '\\' && i + 1 < src.length) {
          const esc = src[i + 1]
          s += esc === 'n' ? '\n' : esc === 't' ? '\t' : esc
          i += 2
          continue
        }
        if (src[i] === '"') { i++; closed = true; break }
        if (src[i] === '\n') line++
        s += src[i++]
      }
      if (!closed) throw new LispSyntaxError(`Unterminated string literal on line ${startLine}.`, startLine)
      tokens.push({ kind: 'string', text: s, line: startLine })
      continue
    }
    let sym = ''
    const startLine = line
    while (i < src.length && !/[\s();]/.test(src[i])) sym += src[i++]
    if (/^-?\d+(?:\.\d+)?$/.test(sym)) tokens.push({ kind: 'number', text: sym, line: startLine })
    else tokens.push({ kind: 'symbol', text: sym, line: startLine })
  }
  return tokens
}

class LispSyntaxError extends Error {
  line: number
  constructor(message: string, line: number) {
    super(message)
    this.line = line
  }
}

function parseLisp(tokens: LispToken[]): LispAstNode[] {
  const root: LispAstNode[] = []
  const stack: { list: LispAstNode[]; openLine: number }[] = [{ list: root, openLine: 0 }]
  for (const tok of tokens) {
    if (tok.kind === 'lparen') {
      const list: LispAstNode[] = []
      stack[stack.length - 1].list.push({ val: list, line: tok.line })
      stack.push({ list, openLine: tok.line })
    } else if (tok.kind === 'rparen') {
      if (stack.length <= 1) throw new LispSyntaxError(`Unexpected ')' on line ${tok.line}.`, tok.line)
      stack.pop()
    } else if (tok.kind === 'string') {
      stack[stack.length - 1].list.push({ val: `__STR__:${tok.text}`, line: tok.line })
    } else if (tok.kind === 'number') {
      stack[stack.length - 1].list.push({ val: Number(tok.text), line: tok.line })
    } else {
      stack[stack.length - 1].list.push({ val: tok.text, line: tok.line })
    }
  }
  if (stack.length > 1) {
    const open = stack[stack.length - 1].openLine
    throw new LispSyntaxError(`Unclosed '(' opened on line ${open}.`, open)
  }
  return root
}

function isTruthyLisp(v: LispVal): boolean {
  if (v === null || v === false || v === 0 || v === '') return false
  if (Array.isArray(v)) return v.length > 0
  return true
}

function toNum(v: LispVal): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  if (typeof v === 'boolean') return v ? 1 : 0
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

function toStr(v: LispVal): string {
  if (v === null || v === false) return 'nil'
  if (v === true) return 'T'
  if (Array.isArray(v)) return `(${v.map(toStr).join(' ')})`
  return String(v)
}

export function runLispLite(doc: CadDocument, code: string, opts: ScriptRunOptions = {}): ScriptRunResult {
  const t0 = Date.now()
  const maxOps = Math.max(1, Math.min(2000, opts.maxOps ?? DEFAULT_MAX_OPS))
  const maxSteps = Math.max(50, Math.min(50000, opts.maxSteps ?? DEFAULT_MAX_STEPS))
  const maxMs = Math.max(50, Math.min(10000, opts.maxMs ?? DEFAULT_MAX_MS))
  const dryRun = Boolean(opts.dryRun)

  const working: CadEntity[] = doc.entities.map(cloneEntity)
  const addedIds = new Set<string>()
  const modifiedIds = new Set<string>()
  const deletedIds = new Set<string>()
  const logs: string[] = []
  const globals = new Map<string, LispVal>()
  const functions = new Map<string, LispFnDef>()
  let activeLayer = doc.activeLayerId || '0'
  let activeColor = 'ByLayer'
  let steps = 0
  let opCount = 0

  const bumpOp = () => {
    if (++opCount > maxOps) throw new Error(`LISP exceeded max ${maxOps} entities/operations.`)
  }
  const pushEntity = (ent: CadEntity) => {
    bumpOp()
    working.push(ent)
    addedIds.add(ent.id)
  }

  const lookup = (name: string, locals?: Map<string, LispVal>): LispVal => {
    const k = name.toLowerCase()
    if (k === 'nil') return null
    if (k === 't') return true
    if (k === 'pi') return Math.PI
    if (locals?.has(k)) return locals.get(k) ?? null
    if (globals.has(k)) return globals.get(k) ?? null
    return name
  }

  const evalNode = (node: LispAstNode, locals: Map<string, LispVal> | undefined, depth: number): LispVal => {
    if (depth > MAX_CALL_DEPTH) throw new LispSyntaxError(`LISP recursion/call depth exceeded (${MAX_CALL_DEPTH}) on line ${node.line}.`, node.line)
    if (++steps > maxSteps) throw new LispSyntaxError(`LISP step limit exceeded (${maxSteps}) on line ${node.line}.`, node.line)
    if (steps % 256 === 0 && Date.now() - t0 > maxMs) {
      throw new LispSyntaxError(`LISP execution time limit exceeded (${maxMs}ms).`, node.line)
    }

    const v = node.val
    if (typeof v === 'number' || typeof v === 'boolean' || v === null) return v
    if (typeof v === 'string') {
      if (v.startsWith('__STR__:')) return v.slice(8)
      return lookup(v, locals)
    }
    if (!Array.isArray(v) || v.length === 0) return null

    const head = v[0]
    const rawOp = typeof head.val === 'string' && !head.val.startsWith('__STR__:') ? head.val.toLowerCase() : ''
    const args = v.slice(1)

    // Special forms
    if (rawOp === 'setq' && args.length >= 2) {
      let last: LispVal = null
      for (let i = 0; i + 1 < args.length; i += 2) {
        const name = String(args[i].val).toLowerCase()
        last = evalNode(args[i + 1], locals, depth + 1)
        if (locals?.has(name)) locals.set(name, last)
        else globals.set(name, last)
      }
      return last
    }
    if (rawOp === 'defun' && args.length >= 3) {
      const name = String(args[0].val).toLowerCase()
      const paramNodes = Array.isArray(args[1].val) ? args[1].val : []
      const params = paramNodes.map((p) => String(p.val).toLowerCase())
      functions.set(name, { params, body: args.slice(2) })
      return name
    }
    if (rawOp === 'if' && args.length >= 2) {
      const condVal = evalNode(args[0], locals, depth + 1)
      if (isTruthyLisp(condVal)) return evalNode(args[1], locals, depth + 1)
      return args[2] ? evalNode(args[2], locals, depth + 1) : null
    }
    if (rawOp === 'when' && args.length >= 1) {
      if (!isTruthyLisp(evalNode(args[0], locals, depth + 1))) return null
      let last: LispVal = null
      for (let i = 1; i < args.length; i++) last = evalNode(args[i], locals, depth + 1)
      return last
    }
    if (rawOp === 'cond') {
      for (const branch of args) {
        if (!Array.isArray(branch.val) || branch.val.length === 0) continue
        if (isTruthyLisp(evalNode(branch.val[0], locals, depth + 1))) {
          let last: LispVal = true
          for (let i = 1; i < branch.val.length; i++) last = evalNode(branch.val[i], locals, depth + 1)
          return last
        }
      }
      return null
    }
    if (rawOp === 'progn') {
      let last: LispVal = null
      for (const stmt of args) last = evalNode(stmt, locals, depth + 1)
      return last
    }
    if (rawOp === 'repeat' && args.length >= 2) {
      const n = Math.max(0, Math.min(200, Math.round(toNum(evalNode(args[0], locals, depth + 1)))))
      let last: LispVal = null
      for (let i = 0; i < n; i++) {
        for (let k = 1; k < args.length; k++) last = evalNode(args[k], locals, depth + 1)
      }
      return last
    }
    if (rawOp === 'while' && args.length >= 1) {
      let last: LispVal = null
      while (isTruthyLisp(evalNode(args[0], locals, depth + 1))) {
        for (let k = 1; k < args.length; k++) last = evalNode(args[k], locals, depth + 1)
      }
      return last
    }
    if (rawOp === 'foreach' && args.length >= 3) {
      const sym = String(args[0].val).toLowerCase()
      const listVal = evalNode(args[1], locals, depth + 1)
      const items = Array.isArray(listVal) ? listVal : []
      const scope = new Map(locals ?? [])
      let last: LispVal = null
      for (const item of items) {
        scope.set(sym, item)
        for (let k = 2; k < args.length; k++) last = evalNode(args[k], scope, depth + 1)
      }
      return last
    }
    if (rawOp === 'and') {
      let last: LispVal = true
      for (const a of args) {
        last = evalNode(a, locals, depth + 1)
        if (!isTruthyLisp(last)) return false
      }
      return last
    }
    if (rawOp === 'or') {
      for (const a of args) {
        const val = evalNode(a, locals, depth + 1)
        if (isTruthyLisp(val)) return val
      }
      return false
    }

    // Evaluate arguments for built-in or user functions
    const vals = args.map((a) => evalNode(a, locals, depth + 1))

    // User-defined function call
    const fnDef = functions.get(rawOp)
    if (fnDef) {
      const scope = new Map<string, LispVal>()
      fnDef.params.forEach((p, idx) => scope.set(p, vals[idx] ?? null))
      let last: LispVal = null
      for (const stmt of fnDef.body) last = evalNode(stmt, scope, depth + 1)
      return last
    }

    // Math
    if (rawOp === '+') return vals.reduce<number>((s, a) => s + toNum(a), 0)
    if (rawOp === '-') {
      const nums = vals.map(toNum)
      return nums.length === 1 ? -nums[0] : nums.slice(1).reduce((s, x) => s - x, nums[0] ?? 0)
    }
    if (rawOp === '*') return vals.reduce<number>((s, a) => s * toNum(a), 1)
    if (rawOp === '/') {
      const nums = vals.map(toNum)
      return nums.slice(1).reduce((s, x) => (x === 0 ? s : s / x), nums[0] ?? 0)
    }
    if (rawOp === 'mod') {
      const a = toNum(vals[0] ?? 0)
      const b = toNum(vals[1] ?? 1)
      return b === 0 ? 0 : ((a % b) + b) % b
    }
    if (rawOp === 'abs') return Math.abs(toNum(vals[0] ?? 0))
    if (rawOp === 'sqrt') return Math.sqrt(Math.max(0, toNum(vals[0] ?? 0)))
    if (rawOp === 'pow') return Math.pow(toNum(vals[0] ?? 0), toNum(vals[1] ?? 1))
    if (rawOp === 'sin') return Math.sin(toNum(vals[0] ?? 0))
    if (rawOp === 'cos') return Math.cos(toNum(vals[0] ?? 0))
    if (rawOp === 'atan2') return Math.atan2(toNum(vals[0] ?? 0), toNum(vals[1] ?? 1))
    if (rawOp === 'min') return vals.length ? Math.min(...vals.map(toNum)) : 0
    if (rawOp === 'max') return vals.length ? Math.max(...vals.map(toNum)) : 0
    if (rawOp === 'round') return Math.round(toNum(vals[0] ?? 0))
    if (rawOp === 'floor') return Math.floor(toNum(vals[0] ?? 0))
    if (rawOp === 'ceil') return Math.ceil(toNum(vals[0] ?? 0))

    // Comparisons
    if (rawOp === '=') return vals.length >= 2 && (vals[0] === vals[1] || toNum(vals[0]) === toNum(vals[1]))
    if (rawOp === '/=') return vals.length >= 2 && vals[0] !== vals[1]
    if (rawOp === '<') return toNum(vals[0] ?? 0) < toNum(vals[1] ?? 0)
    if (rawOp === '<=') return toNum(vals[0] ?? 0) <= toNum(vals[1] ?? 0)
    if (rawOp === '>') return toNum(vals[0] ?? 0) > toNum(vals[1] ?? 0)
    if (rawOp === '>=') return toNum(vals[0] ?? 0) >= toNum(vals[1] ?? 0)
    if (rawOp === 'not' || rawOp === 'null') return !isTruthyLisp(vals[0] ?? null)

    // Lists & strings
    if (rawOp === 'list') return vals
    if (rawOp === 'car') return Array.isArray(vals[0]) ? (vals[0][0] ?? null) : null
    if (rawOp === 'cdr') return Array.isArray(vals[0]) ? vals[0].slice(1) : []
    if (rawOp === 'cadr') return Array.isArray(vals[0]) ? (vals[0][1] ?? null) : null
    if (rawOp === 'nth') {
      const idx = Math.round(toNum(vals[0] ?? 0))
      return Array.isArray(vals[1]) ? (vals[1][idx] ?? null) : null
    }
    if (rawOp === 'length') {
      const x = vals[0]
      return Array.isArray(x) ? x.length : typeof x === 'string' ? x.length : 0
    }
    if (rawOp === 'cons') {
      const tail = Array.isArray(vals[1]) ? vals[1] : []
      return [vals[0] ?? null, ...tail]
    }
    if (rawOp === 'append') {
      const out: LispVal[] = []
      for (const a of vals) if (Array.isArray(a)) out.push(...a)
      return out
    }
    if (rawOp === 'strcat') return vals.map(toStr).join('')
    if (rawOp === 'rtos') return toNum(vals[0] ?? 0).toFixed(Math.max(0, Math.min(6, Math.round(toNum(vals[1] ?? 2)))))
    if (rawOp === 'strcase') return toStr(vals[0] ?? '').toUpperCase()
    if (rawOp === 'princ' || rawOp === 'print') {
      const msg = vals.map(toStr).join(' ')
      if (logs.length < 200) logs.push(msg)
      return msg
    }
    if (rawOp === 'getvar') {
      const k = toStr(vals[0] ?? '').toUpperCase()
      if (k === 'UNITS') return doc.units
      if (k === 'LAYER') return activeLayer
      if (k === 'COLOR') return activeColor
      if (k === 'COUNT') return working.length
      return null
    }
    if (rawOp === 'setvar' && vals.length >= 2) {
      const k = toStr(vals[0]).toUpperCase()
      if (k === 'LAYER') activeLayer = toStr(vals[1]).slice(0, 32)
      else if (k === 'COLOR') activeColor = toStr(vals[1]).slice(0, 24)
      return vals[1]
    }

    // CAD Commands
    if (rawOp === 'command' && vals.length >= 1) {
      const cmd = toStr(vals[0]).toUpperCase()
      const p = vals.slice(1)
      if (cmd === 'LINE' && p.length >= 4) {
        pushEntity({ ...baseEnt(activeLayer, activeColor), id: nextId('lsp'), type: 'line', x: toNum(p[0]), y: toNum(p[1]), x2: toNum(p[2]), y2: toNum(p[3]) })
      } else if (cmd === 'RECT' && p.length >= 4) {
        pushEntity({ ...baseEnt(activeLayer, activeColor), id: nextId('lsp'), type: 'rect', x: toNum(p[0]), y: toNum(p[1]), w: Math.max(0.05, Math.abs(toNum(p[2]))), h: Math.max(0.05, Math.abs(toNum(p[3]))) })
      } else if (cmd === 'CIRCLE' && p.length >= 3) {
        pushEntity({ ...baseEnt(activeLayer, activeColor), id: nextId('lsp'), type: 'circle', x: toNum(p[0]), y: toNum(p[1]), r: Math.max(0.05, Math.abs(toNum(p[2]))) })
      } else if (cmd === 'ARC' && p.length >= 5) {
        pushEntity({ ...baseEnt(activeLayer, activeColor), id: nextId('lsp'), type: 'arc', x: toNum(p[0]), y: toNum(p[1]), r: Math.max(0.05, Math.abs(toNum(p[2]))), startAngle: (toNum(p[3]) * Math.PI) / 180, endAngle: (toNum(p[4]) * Math.PI) / 180 })
      } else if (cmd === 'POLYGON' && p.length >= 4) {
        const cx = toNum(p[0]), cy = toNum(p[1]), r = Math.max(0.05, Math.abs(toNum(p[2])))
        const n = Math.max(3, Math.min(32, Math.round(toNum(p[3]))))
        const pts: Vec2[] = Array.from({ length: n }, (_, i) => {
          const a = (i * Math.PI * 2) / n
          return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }
        })
        pushEntity({ ...baseEnt(activeLayer, activeColor), id: nextId('lsp'), type: 'polygon', points: pts, closed: true, sides: n, x: cx, y: cy, r })
      } else if (cmd === 'DIM' && p.length >= 4) {
        pushEntity({ ...baseEnt('dimensions', activeColor), id: nextId('lsp'), type: 'dimension', x: toNum(p[0]), y: toNum(p[1]), x2: toNum(p[2]), y2: toNum(p[3]), dimOffset: p[4] !== undefined ? toNum(p[4]) : 1.5, dimStyleId: doc.activeDimStyleId })
      } else if (cmd === 'TEXT' && p.length >= 3) {
        pushEntity({ ...baseEnt('text', activeColor), id: nextId('lsp'), type: 'text', x: toNum(p[0]), y: toNum(p[1]), text: toStr(p[2]).slice(0, 200), fontSize: p[3] !== undefined ? Math.max(0.05, toNum(p[3])) : 0.7 })
      } else if (cmd === 'BLOCK' && p.length >= 3) {
        pushEntity({ ...baseEnt(activeLayer, activeColor), id: nextId('lsp'), type: 'block', blockName: toStr(p[0]).slice(0, 48), x: toNum(p[1]), y: toNum(p[2]), scale: p[3] !== undefined ? Math.max(0.05, toNum(p[3])) : 1, rotation: p[4] !== undefined ? (toNum(p[4]) * Math.PI) / 180 : 0 })
      } else if (cmd === 'SOLID3D' && p.length >= 4) {
        const kind = toStr(p[0]).toLowerCase()
        if (['box', 'cylinder', 'sphere', 'cone', 'wedge'].includes(kind)) {
          const h = Math.max(0.05, Math.abs(toNum(p[4] ?? 2)))
          const isRound = kind === 'cylinder' || kind === 'cone' || kind === 'sphere'
          const spec: Solid3DSpec = isRound
            ? { kind: kind as Solid3DSpec['kind'], radius: Math.max(0.05, Math.abs(toNum(p[3]))), height: h, z: toNum(p[5] ?? 0) }
            : { kind: kind as Solid3DSpec['kind'], width: Math.max(0.05, Math.abs(toNum(p[3]))), depth: Math.max(0.05, Math.abs(toNum(p[4] ?? p[3]))), height: Math.max(0.05, Math.abs(toNum(p[5] ?? 2))), z: toNum(p[6] ?? 0) }
          const ent: CadEntity = { ...baseEnt(activeLayer, '#38bdf8'), id: nextId('lsp3d'), type: isRound ? 'circle' : 'rect', x: toNum(p[1]), y: toNum(p[2]), thickness: spec.height, solid3d: spec, label: `3D ${kind}` }
          if (isRound) ent.r = spec.radius
          else { ent.w = spec.width; ent.h = spec.depth; ent.x = (ent.x ?? 0) - (ent.w ?? 0) / 2; ent.y = (ent.y ?? 0) - (ent.h ?? 0) / 2 }
          pushEntity(ent)
        } else {
          logs.push(`Unsupported SOLID3D kind: ${kind}`)
        }
      } else if (cmd === 'LAYER' && p.length >= 1) {
        activeLayer = toStr(p[0]).slice(0, 32)
      } else if (cmd === 'TRANSLATE' && p.length >= 3) {
        const id = toStr(p[0])
        const idx = working.findIndex((e) => e.id === id)
        if (idx >= 0 && !isLayerLocked(doc.layers, working[idx].layerId)) {
          bumpOp()
          working[idx] = translateEntity(working[idx], toNum(p[1]), toNum(p[2]))
          if (!addedIds.has(id)) modifiedIds.add(id)
        }
      } else if (cmd === 'ROTATE' && p.length >= 4) {
        const id = toStr(p[0])
        const idx = working.findIndex((e) => e.id === id)
        if (idx >= 0 && !isLayerLocked(doc.layers, working[idx].layerId)) {
          bumpOp()
          working[idx] = rotateEntity(working[idx], { x: toNum(p[1]), y: toNum(p[2]) }, (toNum(p[3]) * Math.PI) / 180)
          if (!addedIds.has(id)) modifiedIds.add(id)
        }
      } else if (cmd === 'ERASE' && p.length >= 1) {
        const id = toStr(p[0])
        const idx = working.findIndex((e) => e.id === id)
        if (idx >= 0 && !isLayerLocked(doc.layers, working[idx].layerId)) {
          bumpOp()
          working.splice(idx, 1)
          if (addedIds.has(id)) addedIds.delete(id)
          else { modifiedIds.delete(id); deletedIds.add(id) }
        }
      } else if (cmd === 'COUNT') {
        return working.length
      } else {
        logs.push(`Unsupported LISP command: ${cmd}`)
      }
      return cmd
    }

    return null
  }

  try {
    const ast = parseLisp(tokenizeLisp(code))
    for (const form of ast) evalNode(form, undefined, 0)
    const addedCount = addedIds.size
    const modifiedCount = modifiedIds.size
    const deletedCount = deletedIds.size
    const prefix = dryRun ? '[DRY RUN] ' : ''
    return {
      ok: true,
      entities: dryRun ? doc.entities : working,
      addedCount,
      modifiedCount,
      deletedCount,
      logs: [...logs, `${prefix}LISP-lite: +${addedCount} added, ~${modifiedCount} modified, -${deletedCount} deleted (${steps} steps).`],
      steps,
      durationMs: Date.now() - t0,
      dryRun,
    }
  } catch (err) {
    return {
      ok: false,
      entities: doc.entities,
      addedCount: 0,
      modifiedCount: 0,
      deletedCount: 0,
      logs,
      error: err instanceof Error ? err.message : 'LISP parse error',
      errorLine: err instanceof LispSyntaxError ? err.line : undefined,
      steps,
      durationMs: Date.now() - t0,
      dryRun,
    }
  }
}

export function runCadScript(doc: CadDocument, mode: 'js' | 'lisp', code: string, opts: ScriptRunOptions = {}): ScriptRunResult {
  return mode === 'js' ? runJsMacro(doc, code, opts) : runLispLite(doc, code, opts)
}
