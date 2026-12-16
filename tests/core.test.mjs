// Run: npm test   (transpiles the TS modules with esbuild, which ships with Vite)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildSync } from 'esbuild'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

async function load(entry) {
  const dir = mkdtempSync(join(tmpdir(), 'gtaiv-test-'))
  const out = join(dir, 'mod.mjs')
  buildSync({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'neutral', outfile: out, logLevel: 'silent' })
  return import(pathToFileURL(out).href)
}

const { parseSave } = await load('src/savegame.ts')
const { fitAffine, apply, invert, residuals } = await load('src/transform.ts')

/** Build a minimal PC save: header + 16 BLOCK sections, pickups in #7, stunt jumps in #15. */
function makeSave({ pigeons = [], jumps = [] }) {
  const parts = []
  const header = new DataView(new ArrayBuffer(0x110))
  header.setUint32(0, 0x39, true)
  header.setUint32(8, 65055, true) // IV globals size
  'SAVE'.split('').forEach((c, i) => header.setUint8(0x0c + i, c.charCodeAt(0)))
  'TEST'.split('').forEach((c, i) => header.setUint16(0x10 + i * 2, c.charCodeAt(0), true))
  parts.push(new Uint8Array(header.buffer))
  const block = (payload) => {
    const b = new DataView(new ArrayBuffer(9 + payload.byteLength))
    'BLOCK'.split('').forEach((c, i) => b.setUint8(i, c.charCodeAt(0)))
    b.setUint32(5, 9 + payload.byteLength, true)
    new Uint8Array(b.buffer).set(new Uint8Array(payload), 9)
    return new Uint8Array(b.buffer)
  }
  for (let s = 0; s < 16; s++) {
    if (s === 7) {
      const p = new DataView(new ArrayBuffer(4 + 650 * 0x54 + 5))
      for (let i = 0; i < 650; i++) p.setInt32(4 + i * 0x54, -1, true)
      pigeons.forEach(([x, y, z], i) => {
        const at = 4 + i * 0x54
        p.setInt32(at, i, true)
        p.setFloat32(at + 0x20, x, true); p.setFloat32(at + 0x24, y, true); p.setFloat32(at + 0x28, z, true)
        p.setInt16(at + 0x44, 0x8dc, true)
        p.setUint8(at + 0x48, 3)
      })
      p.setInt32(0, pigeons.length, true)
      parts.push(block(p.buffer))
    } else if (s === 15) {
      const p = new DataView(new ArrayBuffer(0x0c + 64 * 0x64))
      // offsets in readStuntJumps are relative to the size field (sec.at + 5) => payload offset = off - 4
      p.setUint32(0x05 - 4, jumps.filter(Boolean).length, true)
      p.setUint32(0x09 - 4, jumps.length, true)
      jumps.forEach((done, i) => {
        const at = 0x11 - 4 + i * 0x64
        p.setUint32(at, 12548 - (jumps.length - 1 - i) * 256, true)
        p.setUint8(at + 0x58, done ? 1 : 0)
      })
      parts.push(block(p.buffer))
    } else parts.push(block(new ArrayBuffer(16)))
  }
  const total = parts.reduce((s, p) => s + p.length, 0)
  const all = new Uint8Array(total)
  let o = 0
  for (const p of parts) { all.set(p, o); o += p.length }
  return all.buffer
}

test('parseSave finds remaining pigeons and completed stunt jumps', () => {
  const res = parseSave(makeSave({ pigeons: [[410.42, 2053.21, 7.252], [-249.48, 1771.16, 1.96]], jumps: [true, false, true] }))
  assert.equal(res.episode, 'IV')
  assert.equal(res.name, 'TEST')
  assert.equal(res.remainingCollectibles.length, 2)
  assert.ok(Math.abs(res.remainingCollectibles[0].x - 410.42) < 0.01)
  assert.deepEqual(res.stuntJumps.map(j => j.completed), [true, false, true])
})

test('parseSave rejects garbage', () => {
  assert.throws(() => parseSave(new ArrayBuffer(10)))
  assert.throws(() => parseSave(new Uint8Array(4096).buffer))
})

test('affine fit recovers a known transform and inverts', () => {
  const m = { a: 0.51, b: 0.02, c: 1300, d: -0.01, e: -0.52, f: 1900 }
  const pts = [[-2000, -800], [2300, -700], [2200, 2100], [-1900, 2000], [0, 0]].map(([x, y]) => {
    const [px, py] = apply(m, x, y)
    return { label: '', worldX: x, worldY: y, px, py }
  })
  const fit = fitAffine(pts)
  for (const k of 'abcdef') assert.ok(Math.abs(fit[k] - m[k]) < 1e-6, k)
  assert.ok(Math.max(...residuals(fit, pts)) < 1e-6)
  const [x, y] = apply(invert(fit), ...apply(fit, 123, 456))
  assert.ok(Math.abs(x - 123) < 1e-6 && Math.abs(y - 456) < 1e-6)
})

test('markers.json is well-formed', () => {
  const d = JSON.parse(readFileSync('public/data/markers.json', 'utf8'))
  const ids = new Set()
  for (const m of d.markers) {
    assert.ok(!ids.has(m.id), `duplicate id ${m.id}`)
    ids.add(m.id)
    for (const k of ['id', 'categoryId', 'worldX', 'worldY', 'title', 'description', 'source']) assert.ok(k in m, `${m.id} missing ${k}`)
    assert.ok(d.categories.some(c => c.id === m.categoryId))
    assert.match(m.source, /^https:\/\/github\.com\//)
  }
  const count = id => d.markers.filter(m => m.categoryId === id && !m.notCollectible).length
  assert.equal(count('pigeon'), 200)
  assert.equal(count('stunt'), 50)
})

