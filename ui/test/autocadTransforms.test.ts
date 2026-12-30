import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { describe, it } from 'node:test'
import type { CadEntity, Vec2 } from '../src/autocad/types'

const require = createRequire(import.meta.url)
const jiti = require('jiti')(import.meta.url)

const { buildRevCloudPath, createDocument, entityBBox, hatchFill, hitTestEntity, mirrorEntity, rotateEntity, translateEntity } = jiti('../src/autocad/geometry.ts')
const { exportDocToDxf, exportDocToSvg, importDxfText } = jiti('../src/autocad/dxfIO.ts')
const { computeDrawingDiff } = jiti('../src/autocad/drawingDiff.ts')
const { createHatchAtPoint } = jiti('../src/autocad/hatchEngine.ts')

const base = { id: 'e1', layerId: '0', color: 'ByLayer', linetype: 'Continuous', lineweight: 0, transparency: 0, material: '', thickness: 0 }
const O = { x: 0, y: 0 }
const Y = { x: 0, y: 1 }
const QUARTER = Math.PI / 2

// Rounds, so that 6e-17 is 0, and leaves out the sign of zero.
const near = (v: unknown): unknown =>
  typeof v === 'number' ? Math.round(v * 1e6) / 1e6 + 0
    : Array.isArray(v) ? v.map(near)
      : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, near(x)]))
        : v
const has = (actual: object, expected: object) => {
  const picked = Object.fromEntries(Object.keys(expected).map((k) => [k, (actual as Record<string, unknown>)[k]]))
  assert.deepEqual(near(picked), expected)
}

describe('translateEntity', () => {
  const floorHatch = (pattern: 'ansi31' | 'solid'): CadEntity => {
    const doc = createDocument('Floor plan', false)
    const result = createHatchAtPoint({ x: 1, y: 1 }, [
      { ...base, id: 'room', type: 'rect', layerId: 'walls', x: 0, y: 0, w: 10, h: 8 },
      { ...base, id: 'column', type: 'rect', layerId: 'walls', x: 4, y: 3, w: 2, h: 2 },
    ], doc.layers, { pattern, scale: 2, angleDeg: 15 })
    assert.equal(result.status, 'HATCH_OK')
    assert.ok(result.entity)
    assert.equal(result.entity.holes.length, 1)
    return result.entity
  }

  it('moves the outline, hole, pattern segments and centroid of a picked floor hatch together', () => {
    const hatch = floorHatch('ansi31')
    assert.ok(hatch.points && hatch.holes && hatch.hatchCentroid && hatch.hatchLines?.length)
    const original = structuredClone(hatch)
    const dx = -3.5, dy = 7.25
    const move = (p: Vec2): Vec2 => ({ x: p.x + dx, y: p.y + dy })
    const translated = translateEntity(hatch, dx, dy)
    assert.deepEqual(translated.points, hatch.points.map(move))
    assert.deepEqual(translated.holes, hatch.holes.map(loop => loop.map(move)))
    assert.deepEqual(translated.hatchLines, hatch.hatchLines.map(seg => ({
      x1: seg.x1 + dx, y1: seg.y1 + dy, x2: seg.x2 + dx, y2: seg.y2 + dy,
    })))
    assert.deepEqual(translated.hatchCentroid, move(hatch.hatchCentroid))
    has(translated, {
      x: -3.5, y: 7.25, w: 10, h: 8, hatchArea: 76,
      hatchPattern: 'ansi31', hatchScale: 2, hatchAngle: 15,
      hatchInertia: near(hatch.hatchInertia), id: hatch.id,
    })
    assert.deepEqual(hatch, original)
    assert.deepEqual(near(translateEntity(translated, -dx, -dy)), near(hatch))
  })

  it('copies a solid floor hatch without introducing pattern segments', () => {
    const hatch = floorHatch('solid')
    assert.ok(hatch.holes && hatch.hatchCentroid)
    assert.equal(hatch.hatchLines, undefined)
    const original = structuredClone(hatch)
    const copied = translateEntity({ ...hatch, id: 'floor-copy' }, 5, -2)
    assert.equal(copied.id, 'floor-copy')
    assert.equal(copied.hatchLines, undefined)
    assert.deepEqual(copied.holes, hatch.holes.map(loop => loop.map(p => ({ x: p.x + 5, y: p.y - 2 }))))
    assert.deepEqual(copied.hatchCentroid, { x: hatch.hatchCentroid.x + 5, y: hatch.hatchCentroid.y - 2 })
    assert.deepEqual(hatch, original)
  })

  it('does not introduce absent coordinates or modify unrelated geometry fields', () => {
    const hatch = {
      ...base, type: 'hatch', x: 3, y2: 5, x3: 0,
      points: [{ x: 3, y: 4 }], holes: [], hatchLines: [],
      hatchCentroid: { x: 0, y: 0 }, hatchAngle: 30, hatchArea: 1,
    }
    assert.deepEqual(translateEntity(hatch, 1, -2), {
      ...hatch, x: 4, y2: 3, x3: 1, points: [{ x: 4, y: 2 }],
      hatchCentroid: { x: 1, y: -2 },
    })
    const line = { ...base, type: 'line', x: 2, y: 4, x2: 6, y2: 8 }
    assert.deepEqual(translateEntity(line, -1, 2), { ...line, x: 1, y: 6, x2: 5, y2: 10 })
    const lone = { ...base, type: 'point' }
    assert.deepEqual(translateEntity(lone, 1, 2), lone)
  })
})

describe('rotateEntity and mirrorEntity', () => {
  it('mirrors an arc across y = x and keeps its counterclockwise sweep', () => {
    const arc = { ...base, type: 'arc', x: 2, y: 1, r: 3, startAngle: 3 * QUARTER, endAngle: 0 }
    const mirrored = mirrorEntity(arc, O, { x: 1, y: 1 })
    has(mirrored, { x: 1, y: 2, r: 3 })
    const endpoint = (angle: number) => near([mirrored.x + mirrored.r * Math.cos(angle), mirrored.y + mirrored.r * Math.sin(angle)])
    // The original ends at (5, 1) and starts at (2, -2).
    assert.deepEqual(endpoint(mirrored.startAngle), [1, 5])
    assert.deepEqual(endpoint(mirrored.endAngle), [-2, 2])
  })

  it('reflects the default quarter arc', () => {
    const arc = mirrorEntity({ ...base, type: 'arc', x: 0, y: 0, r: 1 }, O, Y)
    assert.deepEqual(near([arc.startAngle, arc.endAngle]), near([QUARTER, Math.PI]))
  })

  it('reverses curved polyline segments without changing straight segments or the original', () => {
    const poly = { ...base, type: 'polyline', closed: true, points: [O, { x: 2, y: 0 }, Y], bulges: [0.5, 0, -1] }
    const mirrored = mirrorEntity(poly, O, Y)
    assert.deepEqual(mirrored.bulges, [-0.5, 0, 1])
    assert.deepEqual(poly.bulges, [0.5, 0, -1])
  })

  it('keeps the dimension line on the reflected side of its endpoints', () => {
    const dim = { ...base, type: 'dimension', x: 1, y: 1, x2: 5, y2: 1, dimOffset: 3 }
    const mirrored = mirrorEntity(dim, O, Y)
    has(mirrored, { x: -1, y: 1, x2: -5, y2: 1, dimOffset: -3 })
    assert.ok(hitTestEntity(mirrored, { x: -3, y: 4 }, 0.01))
    assert.equal(mirrorEntity(mirrored, O, Y).dimOffset, 3)
  })

  it('reflects an implicit dimension offset without fixing it to a particular renderer default', () => {
    const dim = { ...base, type: 'dimension', x: 0, y: 0, x2: 4, y2: 0 }
    const mirrored = mirrorEntity(dim, O, Y)
    assert.equal(mirrored.dimOffset, undefined)
    assert.ok(hitTestEntity(mirrored, { x: -2, y: 0.8 }, 0.01))
    has(mirrorEntity(mirrored, O, Y), { x: 0, y: 0, x2: 4, y2: 0, dimOffset: undefined })
  })

  it('move both ends of a leader', () => {
    const leader = { ...base, type: 'leader', x: 1, y: 0, x2: 3, y2: 1, text: 'Note' }
    has(rotateEntity(leader, O, QUARTER), { type: 'leader', x: 0, y: 1, x2: -1, y2: 3, text: 'Note' })
    has(mirrorEntity(leader, O, Y), { type: 'leader', x: -1, y: 0, x2: -3, y2: 1, text: 'Note' })
  })

  it('move the vertex and both arms of an angular dimension', () => {
    const dim = { ...base, type: 'angular_dim', x: 1, y: 1, x2: 4, y2: 1, x3: 1, y3: 3 }
    has(rotateEntity(dim, O, QUARTER), { x: -1, y: 1, x2: -1, y2: 4, x3: -3, y3: 1 })
    has(mirrorEntity(dim, O, Y), { x: -1, y: 1, x2: -4, y2: 1, x3: -1, y3: 3 })
  })

  it('keep a revision cloud around the same corners', () => {
    const cloud = { ...base, type: 'revcloud', x: 1, y: 2, w: 4, h: 1 }
    has(rotateEntity(cloud, O, QUARTER), { type: 'revcloud', x: -3, y: 1, w: 1, h: 4 })
    has(rotateEntity(cloud, O, Math.PI), { x: -5, y: -3, w: 4, h: 1 })
    has(mirrorEntity(cloud, O, Y), { x: -5, y: 2, w: 4, h: 1 })
    has(mirrorEntity(cloud, O, { x: 1, y: 1 }), { x: 2, y: 1, w: 1, h: 4 })
  })

  it('keeps a non-square revision cloud rigid through an oblique rotation and its inverse', () => {
    const cloud: CadEntity = { ...base, type: 'revcloud', x: 1, y: 2, w: 4, h: 1 }
    const initial = structuredClone(cloud)
    const pivot = { x: -2, y: 1 }, angle = Math.PI / 4, u = Math.SQRT1_2
    const cx = pivot.x + (5 - 1.5) * u, cy = pivot.y + (5 + 1.5) * u
    const turned = rotateEntity(cloud, pivot, angle)
    has(turned, { type: 'revcloud', w: 4, h: 1, id: cloud.id })
    assert.deepEqual(near(entityBBox(turned)), near({ minX: cx - 2.5 * u, minY: cy - 2.5 * u, maxX: cx + 2.5 * u, maxY: cy + 2.5 * u }))
    assert.ok(hitTestEntity(turned, { x: cx + u, y: cy + u }, 0.01))
    // Both points lie inside the AABB, but the second lies beyond the local short side.
    assert.equal(hitTestEntity(turned, { x: cx + u, y: cy - u }, 0.01), false)
    has(rotateEntity(turned, pivot, -angle), { x: 1, y: 2, w: 4, h: 1 })
    assert.deepEqual(cloud, initial)
  })

  it('reflects an already rotated revision cloud about an oblique offset axis', () => {
    const cloud: CadEntity = { ...base, type: 'revcloud', x: 1, y: 2, w: 4, h: 1, rotation: Math.PI / 6 }
    const a = { x: 1, y: -1 }, b = { x: 3, y: 0 }
    const reflected = mirrorEntity(cloud, a, b)
    has(reflected, { w: 4, h: 1 })
    assert.notEqual(reflected.id, cloud.id)
    // The point (3, 2.5), the cloud's centre, reflects to (5, -1.5).
    assert.ok(hitTestEntity(reflected, { x: 5, y: -1.5 }, 0.01))
    // Reflect the unit long-side vector with 2uuᵀ − I, u = (2, 1) / √5.
    const ux = (3 * Math.cos(Math.PI / 6) + 4 * Math.sin(Math.PI / 6)) / 5
    const uy = (4 * Math.cos(Math.PI / 6) - 3 * Math.sin(Math.PI / 6)) / 5
    const dx = 2 * ux + 0.5 * uy, dy = 2 * uy + 0.5 * ux
    assert.deepEqual(near(entityBBox(reflected)), near({ minX: 5 - dx, minY: -1.5 - dy, maxX: 5 + dx, maxY: -1.5 + dy }))
    const restored = mirrorEntity(reflected, a, b)
    has(restored, { x: 1, y: 2, w: 4, h: 1 })
    assert.deepEqual(near(entityBBox(restored)), near(entityBBox(cloud)))
  })

  it('draws tilted revision-cloud scallops in world space and the exported SVG flips Y', () => {
    const cloud: CadEntity = { ...base, type: 'revcloud', x: 1, y: 2, w: 4, h: 1 }
    const turned = rotateEntity(cloud, { x: 3, y: 2.5 }, Math.PI / 4)
    const doc = createDocument('Synthetic cloud', false)
    doc.entities = [turned]
    const start = (s: string) => {
      const m = /M ([-.\d]+) ([-.\d]+) A /.exec(s)
      assert.ok(m)
      return [Number(m[1]), Number(m[2])]
    }
    const rounded = (v: number) => Number(v.toFixed(3))
    const u = Math.SQRT1_2
    assert.deepEqual(start(buildRevCloudPath(turned.x, turned.y, turned.w, turned.h, 1, turned.rotation)),
      [rounded(3 - 1.5 * u), rounded(2.5 - 2.5 * u)])
    // In SVG coordinates the path begins at the original upper-left, reflected through Y.
    assert.deepEqual(start(exportDocToSvg(doc)), [rounded(3 - 2.5 * u), rounded(-2.5 + 1.5 * u)])
  })

  it('use the given centre and axis, not only the origin', () => {
    const leader = { ...base, type: 'leader', x: 1, y: 0, x2: 3, y2: 1, text: 'Note' }
    has(rotateEntity(leader, { x: 1, y: 1 }, QUARTER), { x: 2, y: 1, x2: 1, y2: 3, rotation: undefined })
    has(mirrorEntity(leader, { x: 5, y: 2 }, { x: 5, y: 7 }), { x: 9, y: 0, x2: 7, y2: 1 })
    has(rotateEntity({ ...base, type: 'polygon', x: 2, y: 0, r: 1, points: [{ x: 3, y: 0 }] }, O, QUARTER), { x: 0, y: 2, points: [{ x: 0, y: 3 }] })
    has(rotateEntity({ ...base, type: 'line', x: 3, y: 4 }, { x: 10, y: 0 }, QUARTER), { x2: 10, y2: -10 })
  })

  it('keep the size of a rectangle that is mirrored across a slanted axis', () => {
    const rect = { ...base, type: 'rect', x: 0, y: 0, w: 4, h: 4, hatchPattern: 'brick' }
    const axis = { x: Math.cos(Math.PI / 8), y: Math.sin(Math.PI / 8) }
    const s = near(Math.SQRT2 * 2) as number
    has(mirrorEntity(rect, O, axis), {
      type: 'polyline', closed: true, hatchPattern: 'brick',
      points: [{ x: 0, y: 0 }, { x: s, y: s }, { x: near(2 * Math.SQRT2 * 2), y: 0 }, { x: s, y: -s }],
    })
    has(mirrorEntity(rect, { x: 5, y: 0 }, { x: 5, y: 1 }), { type: 'rect', x: 6, y: 0, w: 4, h: 4 })
    has(mirrorEntity(rect, { x: 1, y: 0 }, { x: 2, y: 1 }), { type: 'rect', x: 1, y: -1, w: 4, h: 4 })
  })

  it('move the pattern lines, holes and centroid of a hatch with its outline', () => {
    const hatch = {
      ...base, type: 'hatch', hatchPattern: 'ansi31', points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }],
      holes: [[{ x: 3, y: 1 }]], hatchLines: [{ x1: 1, y1: 0, x2: 2, y2: 1 }], hatchCentroid: { x: 2, y: 1 },
    }
    has(rotateEntity(hatch, O, QUARTER), {
      points: [{ x: 0, y: 0 }, { x: 0, y: 4 }, { x: -2, y: 4 }], holes: [[{ x: -1, y: 3 }]],
      hatchLines: [{ x1: 0, y1: 1, x2: -1, y2: 2 }], hatchCentroid: { x: -1, y: 2 },
    })
    has(mirrorEntity(hatch, O, Y), {
      points: [{ x: 0, y: 0 }, { x: -4, y: 0 }, { x: -4, y: 2 }], holes: [[{ x: -3, y: 1 }]],
      hatchLines: [{ x1: -1, y1: 0, x2: -2, y2: 1 }], hatchCentroid: { x: -2, y: 1 },
    })
    // The line of ANSI31 runs at 45 degrees plus hatchAngle, which is what the DXF export writes.
    const drawn = (h: { hatchLines: { x1: number; y1: number; x2: number; y2: number }[] }) => {
      const [l] = h.hatchLines
      return (Math.atan2(l.y2 - l.y1, l.x2 - l.x1) * 180) / Math.PI
    }
    const slanted = { x: 3, y: 1 }
    for (const h of [rotateEntity(hatch, slanted, 0.4), mirrorEntity(hatch, O, Y), mirrorEntity(hatch, O, slanted)]) {
      const off = (drawn(h) - (45 + h.hatchAngle)) / 180
      assert.ok(Math.abs(off - Math.round(off)) < 1e-9)
    }
    assert.deepEqual(hatch.hatchLines, [{ x1: 1, y1: 0, x2: 2, y2: 1 }]) // the original stays
  })

  it('turn a block, and reflect it instead of only moving it', () => {
    const door = { ...base, type: 'block', blockName: 'Door', x: 2, y: 1, rotation: 0.3, scale: 2 }
    has(rotateEntity(door, O, QUARTER), { x: -1, y: 2, rotation: near(0.3 + QUARTER) as number, mirrored: undefined })
    has(mirrorEntity(door, O, Y), { x: -2, y: 1, mirrored: true, scale: 2 })
    // Any corner of the block has to land where a mirror would put it.
    const place = (b: { x: number; y: number; rotation: number; scale: number; mirrored?: boolean }, px: number, py: number) => {
      const lx = px * b.scale, ly = py * b.scale * (b.mirrored ? -1 : 1)
      return { x: b.x + lx * Math.cos(b.rotation) - ly * Math.sin(b.rotation), y: b.y + lx * Math.sin(b.rotation) + ly * Math.cos(b.rotation) }
    }
    for (const [a, b] of [[O, Y], [{ x: 1, y: 2 }, { x: 4, y: 3 }]]) {
      const mirrored = mirrorEntity(door, a, b)
      for (const [px, py] of [[-0.45, -0.45], [0.45, -0.45], [0.1, 0.4]]) {
        const p = place(door, px, py)
        const wanted = mirrorEntity({ ...base, type: 'point', ...p }, a, b)
        assert.deepEqual(near(place(mirrored, px, py)), near({ x: wanted.x, y: wanted.y }))
      }
      const back = mirrorEntity(mirrored, a, b)
      assert.equal(Boolean(back.mirrored), false)
      for (const f of [Math.cos, Math.sin]) assert.equal(near(f(back.rotation)), near(f(0.3)))
    }
  })

  it('keep the hatch of a rotated rectangle', () => {
    const rect = { ...base, type: 'rect', x: 0, y: 0, w: 4, h: 2, hatchPattern: 'brick', hatchScale: 2 }
    has(rotateEntity(rect, O, QUARTER), { type: 'polyline', closed: true, hatchPattern: 'brick', hatchScale: 2 })
  })
})

describe('hatch fills', () => {
  it('has a canvas fill for the patterns that the canvas defines', () => {
    assert.deepEqual(hatchFill({ ...base, type: 'polyline', hatchPattern: 'brick' }, 'red'), { fill: 'url(#hatch-brick)', fillOpacity: 1 })
    assert.deepEqual(hatchFill({ ...base, type: 'polyline', hatchPattern: 'solid' }, 'red'), { fill: 'red', fillOpacity: 0.72 })
    assert.equal(hatchFill({ ...base, type: 'polyline' }, 'red'), null)
    assert.equal(hatchFill({ ...base, type: 'polyline', hatchPattern: 'honey' }, 'red'), null)
  })

  const docWith = (...entities: object[]) => ({ ...createDocument(), entities })
  const rect = { ...base, type: 'rect', x: 0, y: 0, w: 4, h: 2, hatchPattern: 'brick' }

  it('are in the SVG and DXF of a rotated rectangle, and not of an open polyline', () => {
    const turned = rotateEntity(rect, O, 0.5)
    assert.match(exportDocToSvg(docWith(turned)), /<polygon [^>]*fill="url\(#plt-pat-1\)"/)
    assert.match(exportDocToDxf(docWith(turned)), /\nHATCH\r?\n/)
    const open = { ...turned, closed: false }
    assert.match(exportDocToSvg(docWith(open)), /<polyline [^>]*fill="none"/)
    assert.doesNotMatch(exportDocToDxf(docWith(open)), /\nHATCH\r?\n/)
  })

  it('and a mirrored block survive the export', () => {
    const chair = { ...base, type: 'block', blockName: 'Chair', x: 2, y: 1, rotation: 0.5, scale: 2 }
    const doc = docWith(mirrorEntity(chair, O, Y))
    assert.match(exportDocToSvg(doc), /scale\(2, -2\)/)
    const [read] = importDxfText(exportDocToDxf(doc), doc.layers).filter((e: { type: string }) => e.type === 'block')
    has(read, { mirrored: true, scale: 2, x: -2, y: 1 })
    assert.ok(Math.abs(Math.cos(read.rotation) - Math.cos(Math.PI - 0.5)) < 1e-3)
  })

  it('read blocks that other programs mirrored with a negative scale', () => {
    const insert = (...scales: string[]) => {
      const dxf = ['0', 'SECTION', '2', 'ENTITIES', '0', 'INSERT', '8', '0', '2', 'Door', '10', '5', '20', '5', ...scales, '0', 'ENDSEC', '0', 'EOF'].join('\n')
      return importDxfText(dxf, createDocument().layers)[0]
    }
    // The y scale is 1 when a file leaves it out.
    for (const scales of [['41', '-1'], ['41', '-1', '42', '1']]) has(insert(...scales), { mirrored: true, scale: 1, rotation: near(Math.PI) as number })
    has(insert('41', '2', '42', '-2'), { mirrored: true, scale: 2, rotation: 0 })
    has(insert('41', '2'), { mirrored: undefined, scale: 2, rotation: 0 })
    has(insert('41', '-1', '42', '-1'), { mirrored: undefined, scale: -1, rotation: 0 })
  })

  it('count a mirrored block as a change of the drawing', () => {
    const chair = { ...base, type: 'block', blockName: 'Chair', x: 2, y: 1, rotation: 0, scale: 1 }
    const diff = computeDrawingDiff([chair], [{ ...chair, mirrored: true }])
    assert.equal(diff.unchangedCount, 0)
  })
})
