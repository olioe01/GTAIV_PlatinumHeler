#!/usr/bin/env node
/**
 * GTA IV marker collector.
 *
 * Downloads (git clone --depth 1) a small set of OPEN-SOURCE repositories,
 * extracts world coordinates from them and writes:
 *   public/data/markers.json  – categories + markers (with per-marker source)
 *   public/data/zones.json    – district boxes (for labelling and the no-image fallback map)
 *
 * Nothing is invented: every marker comes from a concrete file/line of an
 * upstream repository, and that file/line is recorded in `source`.
 *
 * Sources (all public on GitHub):
 *   - whampson/pigeon-locator           (MIT)        200 pigeons + 50/50 TLAD/TBoGT seagulls
 *   - turboheadcrab/gta4-stunt-jump-tracker (GPL-3.0) 50 stunt jumps (start/landing zones, save-slot order)
 *   - 0x52617665/GTAIVMissionScripts    (Unlicense)  decompiled IV / TLAD / TBoGT game scripts:
 *        Most Wanted, Higgins Helitours, safehouses, gun shops, hospitals, police stations,
 *        random characters, Stevie's car thefts, TLAD gang wars + bike races,
 *        TBoGT base jumps + drug wars, district zones (info.zon) and their names (gxt)
 *
 * Usage:  node scripts/collect.mjs            (clones into scripts/.cache)
 *         node scripts/collect.mjs --offline  (re-use the existing cache)
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = join(ROOT, 'scripts', '.cache')
const OFFLINE = process.argv.includes('--offline')

const REPOS = {
  pigeon: { url: 'https://github.com/whampson/pigeon-locator', dir: 'pigeon-locator', license: 'MIT' },
  stunt: { url: 'https://github.com/turboheadcrab/gta4-stunt-jump-tracker', dir: 'gta4-stunt-jump-tracker', license: 'GPL-3.0' },
  scripts: { url: 'https://github.com/0x52617665/GTAIVMissionScripts', dir: 'GTAIVMissionScripts', license: 'Unlicense' },
}

// ---------------------------------------------------------------- fetching
function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function fetchRepos() {
  mkdirSync(CACHE, { recursive: true })
  for (const r of Object.values(REPOS)) {
    const path = join(CACHE, r.dir)
    if (!existsSync(path)) {
      if (OFFLINE) throw new Error(`--offline but ${path} is missing`)
      console.log(`cloning ${r.url}`)
      git(['clone', '-q', '--depth', '1', r.url, path], CACHE)
    }
    r.path = path
    r.commit = git(['rev-parse', 'HEAD'], path)
  }
}

const read = (repo, rel) => readFileSync(join(REPOS[repo].path, rel), 'utf8')
const srcUrl = (repo, rel, line) =>
  `${REPOS[repo].url}/blob/${REPOS[repo].commit}/${rel}${line ? `#L${line}` : ''}`
const lineOf = (text, index) => text.slice(0, index).split('\n').length

const NUM = String.raw`(-?\d+(?:\.\d+)?)`
const VEC = String.raw`\{${NUM}, ${NUM}, ${NUM}\}`
const round = (v) => Math.round(v * 100) / 100

// ---------------------------------------------------------------- zones
let ZONES = []
function loadZones() {
  const gxt = {}
  for (const ep of ['IV', 'TLAD', 'TBOGT']) {
    for (const m of read('scripts', `${ep}/gxt.txt`).matchAll(/^\t([A-Z0-9_]+) = (.*)$/gm)) gxt[m[1]] ??= m[2].trim()
  }
  const rel = 'IV/info.zon.txt'
  ZONES = []
  for (const m of read('scripts', rel).matchAll(/^(\w+), \d+, ([-\d.]+), ([-\d.]+), [-\d.]+, ([-\d.]+), ([-\d.]+), [-\d.]+, \d+, (\w+)$/gm)) {
    const [x1, y1, x2, y2] = [m[2], m[3], m[4], m[5]].map(Number)
    ZONES.push({
      id: m[1],
      key: m[6],
      name: gxt[m[6]] ?? m[6],
      minX: Math.min(x1, x2), minY: Math.min(y1, y2), maxX: Math.max(x1, x2), maxY: Math.max(y1, y2),
    })
  }
  return { source: srcUrl('scripts', rel), zones: ZONES }
}

function districtOf(x, y) {
  // smallest containing box wins (zones overlap a little at the edges)
  let best = null
  for (const z of ZONES) {
    if (x >= z.minX && x <= z.maxX && y >= z.minY && y <= z.maxY) {
      const area = (z.maxX - z.minX) * (z.maxY - z.minY)
      if (!best || area < best.area) best = { name: z.name, area }
    }
  }
  return best?.name ?? null
}

// ---------------------------------------------------------------- categories
const CATEGORIES = [
  // id, title, game, color, icon
  ['pigeon', 'Flying Rats (galambok)', 'IV', '#9aa7b8', 'pigeon'],
  ['stunt', 'Unique Stunt Jumps', 'IV', '#f39c12', 'stunt'],
  ['random-character', 'Random Characters', 'IV', '#2ecc71', 'question'],
  ['most-wanted', 'Most Wanted', 'IV', '#e74c3c', 'wanted'],
  ['car-theft', "Stevie's Car Thefts", 'IV', '#1abc9c', 'car'],
  ['helitour', 'Higgins Helitours', 'IV', '#3498db', 'heli'],
  ['safehouse', 'Safehouses', 'ALL', '#f1c40f', 'house'],
  ['gun-shop', 'Fegyverboltok', 'ALL', '#95a5a6', 'gun'],
  ['hospital', 'Kórházak', 'ALL', '#ff6b81', 'cross'],
  ['police', 'Rendőrőrsök', 'ALL', '#5d8bf4', 'badge'],
  ['tlad-seagull', 'TLAD – Seagulls', 'TLAD', '#c0a080', 'seagull'],
  ['tlad-gang-war', 'TLAD – Gang Wars', 'TLAD', '#d35400', 'skull'],
  ['tlad-bike-race', 'TLAD – Bike Races', 'TLAD', '#8e44ad', 'flag'],
  ['tbogt-seagull', 'TBoGT – Seagulls', 'TBOGT', '#f78fb3', 'seagull'],
  ['tbogt-base-jump', 'TBoGT – Base Jumps', 'TBOGT', '#00cec9', 'parachute'],
  ['tbogt-drug-war', 'TBoGT – Drug Wars', 'TBOGT', '#e84393', 'pill'],
].map(([id, title, game, color, icon]) => ({ id, title, game, color, icon }))

const markers = []
// categories whose titles already carry a name/area
const NAMED = new Set(['pigeon', 'random-character'])
function add(categoryId, n, x, y, z, title, description, source, extra = {}) {
  const district = districtOf(x, y)
  markers.push({
    id: `${categoryId}-${String(n).padStart(3, '0')}`,
    categoryId,
    worldX: round(x),
    worldY: round(y),
    worldZ: round(z),
    title: district && !extra.keepTitle && !NAMED.has(categoryId) ? `${title} – ${district}` : title,
    description: [district ? `Kerület: ${district}` : null, description].filter(Boolean).join('\n'),
    source,
    ...Object.fromEntries(Object.entries(extra).filter(([k]) => k !== 'keepTitle')),
  })
}

// ---------------------------------------------------------------- pigeons & seagulls
function collectPigeons() {
  const files = ['Bohan', 'Algonquin', 'DukesBroker', 'Alderney'].map(b => `PigeonLocator/GameData/Pigeons.${b}.cs`)
  const re = /(?:\/\/ ([^\n]+)\n\s*)?\{ new Vector3\(([-\d.]+)f, ([-\d.]+)f, ([-\d.]+)f\),\s*((?:"(?:[^"\\]|\\.)*"\s*\+?\s*)+)\}/g
  let n = 0
  for (const rel of files) {
    const text = read('pigeon', rel)
    for (const m of text.matchAll(re)) {
      const desc = [...m[5].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(s => s[1]).join('').replace(/\\n/g, '\n').trim()
      const [area, ...rest] = desc.split('\n')
      n++
      add('pigeon', n, +m[2], +m[3], +m[4], `${m[1] ?? `Pigeon ${n}`} – ${area}`, rest.join(' '),
        srcUrl('pigeon', rel, lineOf(text, m.index)), { saveKey: { x: +m[2], y: +m[3], z: +m[4] } })
    }
  }
  return n
}

function collectSeagulls(cat, rel) {
  const text = read('pigeon', rel)
  let n = 0
  for (const m of text.matchAll(/new Vector3\(([-\d.]+)f, ([-\d.]+)f, ([-\d.]+)f\)/g)) {
    n++
    add(cat, n, +m[1], +m[2], +m[3], `Seagull ${n}`, '', srcUrl('pigeon', rel, lineOf(text, m.index)),
      { saveKey: { x: +m[1], y: +m[2], z: +m[3] } })
  }
  return n
}

// ---------------------------------------------------------------- stunt jumps
function collectStuntJumps() {
  const rel = 'apps/web/src/data/jumps.json'
  const jumps = JSON.parse(read('stunt', rel))
  for (const j of jumps) {
    const cx = (j.startLower.x + j.startUpper.x) / 2
    const cy = (j.startLower.y + j.startUpper.y) / 2
    const tx = (j.targetLower.x + j.targetUpper.x) / 2
    const ty = (j.targetLower.y + j.targetUpper.y) / 2
    add('stunt', j.slot + 1, cx, cy, j.startLower.z, `Stunt Jump #${j.slot + 1}`,
      `Rámpa (start zóna közepe). Landolási zóna közepe: X ${round(tx)}, Y ${round(ty)} (${districtOf(tx, ty) ?? '?'}). Jutalom: $${j.reward}. Számozás: a mentés tömbjének sorrendje (save slot ${j.slot}).`,
      srcUrl('stunt', rel), { saveKey: { slot: j.slot }, target: { x: round(tx), y: round(ty) } })
  }
  return jumps.length
}

// ---------------------------------------------------------------- decompiled scripts helpers
function vecAfter(text, regex) {
  const m = text.match(regex)
  return m ? { x: +m[1], y: +m[2], z: +m[3], line: lineOf(text, m.index) } : null
}

function collectMostWanted() {
  const rel = 'IV/mostwanted.txt'
  const text = read('scripts', rel)
  const lines = text.split('\n')
  const found = new Map()
  let current = null
  lines.forEach((l, i) => {
    const c = l.match(/^\s*case (\d+):/)
    if (c) current = +c[1]
    const v = l.match(new RegExp(`l_U277 = ${VEC}`))
    if (v && current !== null && !found.has(current)) found.set(current, { x: +v[1], y: +v[2], z: +v[3], line: i + 1 })
  })
  const cases = [...found.keys()].sort((a, b) => a - b)
  cases.forEach((c, i) => {
    const p = found.get(c)
    add('most-wanted', i + 1, p.x, p.y, p.z, `Most Wanted #${i + 1}`,
      `A célpont kiinduló helye (mostwanted.sc, script case ${c}). A neveket a játék a rendőrségi adatbázisból (pdbmostwanted) tölti, ezek itt nincsenek meg – a sorszám a script sorrendje, nem feltétlenül a játékbeli lista sorrendje.`,
      srcUrl('scripts', rel, p.line))
  })
  return cases.length
}

function collectHelitours() {
  const rel = 'IV/manhat_heli_tours.txt'
  const text = read('scripts', rel)
  const pads = [...text.matchAll(new RegExp(`l_U217\\[(\\d)\\] = ${VEC}`, 'g'))]
  const avg = k => pads.reduce((s, m) => s + +m[k], 0) / pads.length
  add('helitour', 1, avg(2), avg(3), avg(4), 'Higgins Helitours – helikopterleszálló',
    `A ${pads.length} helikopter-állás átlaga (manhat_heli_tours.sc). Itt lehet túrát vásárolni.`,
    srcUrl('scripts', rel, lineOf(text, pads[0].index)))
  return 1
}

function collectSafehouses() {
  let n = 0
  const rel = 'IV/ambsavebed.txt'
  const text = read('scripts', rel)
  for (const m of text.matchAll(new RegExp(`l_U12\\[(\\d+)\\]\\._fU116 = ${VEC}`, 'g'))) {
    n++
    add('safehouse', n, +m[2], +m[3], +m[4], `Safehouse (IV) #${n}`,
      'Niko safehouse-a (bejárat közelében; ambsavebed.sc mentőágy-tábla).', srcUrl('scripts', rel, lineOf(text, m.index)), { game: 'IV' })
  }
  for (const ep of ['TLAD', 'TBOGT']) {
    const r = `${ep}/ambsavebed.txt`
    const t = read('scripts', r)
    const v = vecAfter(t, new RegExp(`l_U10\\._fU8 = ${VEC}`))
    if (v) {
      n++
      add('safehouse', n, v.x, v.y, v.z, `Safehouse (${ep === 'TLAD' ? 'TLAD' : 'TBoGT'})`,
        `${ep === 'TLAD' ? 'Johnny' : 'Luis'} safehouse-a (ambsavebed.sc, ${ep}).`, srcUrl('scripts', r, v.line), { game: ep })
    }
  }
  return n
}

function collectGunShops() {
  const rel = 'IV/gunlockup.txt'
  const text = read('scripts', rel)
  let n = 0
  const seen = new Set()
  for (const m of text.matchAll(new RegExp(`l_U202 = ${VEC}`, 'g'))) {
    const k = `${m[1]},${m[2]}`
    if (seen.has(k)) continue
    seen.add(k)
    n++
    add('gun-shop', n, +m[1], +m[2], +m[3], `Underground gun shop #${n}`,
      'Fegyverbolt ajtaja (gunlockup.sc). Little Jacob mobil autós árusa nem fix pont, ezért nincs jelölve.',
      srcUrl('scripts', rel, lineOf(text, m.index)))
  }
  return n
}

function collectRestarts() {
  const rel = 'IV/startup.txt'
  const text = read('scripts', rel)
  let h = 0
  let p = 0
  for (const m of text.matchAll(new RegExp(`sub_(\\d+)\\( (\\d+), \\d+, ${NUM}, ${NUM}, ${NUM}, ${NUM} \\);`, 'g'))) {
    // the decompiler names the two helpers differently; detect which global they fill
    const start = text.indexOf(`void sub_${m[1]}(`)
    if (start < 0) continue
    const end = text.indexOf('\nvoid ', start + 1)
    const fn = text.slice(start, end < 0 ? undefined : end).match(/ADD_HOSPITAL_RESTART|ADD_POLICE_RESTART/)
    if (!fn) continue
    fn[1] = fn[0]
    const line = lineOf(text, m.index)
    if (fn[1] === 'ADD_HOSPITAL_RESTART') {
      h++
      add('hospital', h, +m[3], +m[4], +m[5], `Kórház #${h}`, 'Kórházi újraéledési pont (ADD_HOSPITAL_RESTART, startup.sc).', srcUrl('scripts', rel, line))
    } else {
      p++
      add('police', p, +m[3], +m[4], +m[5], `Rendőrőrs #${p}`, 'Letartóztatás utáni kiengedési pont (ADD_POLICE_RESTART, startup.sc).', srcUrl('scripts', rel, line))
    }
  }
  return { h, p }
}

// Random characters: the encounter ped is the first CREATE_CHAR of each world-point script.
const RANDOM_CHARACTERS = [
  ['brian_1', 'Brian Meech (1)'], ['brian_2', 'Brian Meech (2)'], ['brian_3', 'Brian Meech (3)'],
  ['jeff_1', 'Jeff (1)'], ['jeff_2', 'Jeff (2)'], ['jeff_3', 'Jeff (3)'],
  ['ivan_1', 'Ivan Bytchkov'], ['hossan_1', 'Hossan Ali'], ['badman_1', 'Badman'],
  ['sara_1', 'Sara (1)'], ['sara2', 'Sara (2)'], ['clarence', 'Clarence Little'],
  ['ilyena', 'Ilyena Faustin'], ['marnie1', 'Marnie Allen (1)'], ['marnie2', 'Marnie Allen (2)'],
  ['eddie1', 'Eddie Low (1)'], ['eddie2', 'Eddie Low (2)'], ['mel', 'Mel'],
  ['pathos1', 'Pathos (1)'], ['pathos2', 'Pathos (2)'], ['cherise', 'Cherise'],
  ['gracie', 'Gracie'],
]
function collectRandomCharacters() {
  let n = 0
  for (const [file, name] of RANDOM_CHARACTERS) {
    const rel = `IV/${file}.txt`
    const text = read('scripts', rel)
    let pos = null
    for (const m of text.matchAll(/CREATE_CHAR\( [^,]+, [^,]+, ([^,]+), ([^,]+), ([^,]+), /g)) {
      const a = m[1].trim()
      let p = null
      if (!Number.isNaN(+a)) p = { x: +a, y: +m[2], z: +m[3], line: lineOf(text, m.index) }
      else {
        const v = a.match(/^([lg]_U\d+(?:\[\d+\])?(?:\._fU\d+)*?)\._fU0$/)
        if (v) p = vecAfter(text, new RegExp(`${v[1].replace(/[[\].]/g, '\\$&')} = ${VEC}`))
      }
      if (p && (Math.abs(p.x) > 1 || Math.abs(p.y) > 1)) { pos = p; break }
    }
    if (!pos) { console.warn(`  ! no CREATE_CHAR coords in ${rel}`); continue }
    n++
    add('random-character', n, pos.x, pos.y, pos.z, name,
      `Találkozási pont: a(z) ${file}.sc első CREATE_CHAR hívása (a karakter itt jelenik meg). Script-alapú, néhány méteres eltérés lehet a kék jelöléstől.`,
      srcUrl('scripts', rel, pos.line), { scriptName: file })
  }
  return n
}

function collectCarThefts() {
  const rel = 'IV/car_theft_texts.txt'
  const text = read('scripts', rel)
  let n = 0
  for (const m of text.matchAll(new RegExp(`l_U551\\[(\\d+)\\] = ${VEC}`, 'g'))) {
    if (+m[1] === 0) continue
    n++
    add('car-theft', n, +m[2], +m[3], +m[4], `Stevie's car #${m[1]}`,
      'Stevie SMS-ben küldött autójának parkolási helye (car_theft_texts.sc). Leadás: Stevie garázsa.', srcUrl('scripts', rel, lineOf(text, m.index)))
  }
  const g = vecAfter(text, new RegExp(`l_U548 = ${VEC}`))
  if (g) add('car-theft', 0, g.x, g.y, g.z, "Stevie's garage (leadás)", 'Ide kell leadni az autókat (BxGRG1 garázs).', srcUrl('scripts', rel, g.line), { notCollectible: true })
  return n
}

function collectTladGangWars() {
  const rel = 'TLAD/gangwarc.txt'
  const text = read('scripts', rel)
  let n = 0
  for (const m of text.matchAll(new RegExp(`(l_U\\d+)\\[(\\d)\\] = ${VEC}`, 'g'))) {
    n++
    add('tlad-gang-war', n, +m[3], +m[4], +m[5], `Gang War #${n}`,
      'Gang war indítópont (gangwarc.sc – Gang War Controller). Jim / Terry / Clay hívása után aktív.', srcUrl('scripts', rel, lineOf(text, m.index)))
  }
  return n
}

function collectTladRaces() {
  const rel = 'TLAD/racelauncher.txt'
  const text = read('scripts', rel)
  let n = 0
  for (const m of text.matchAll(new RegExp(`StrCopy\\( ref iParam0->_fU368, "(\\w+)", 32 \\);\\s*iParam0->_fU0 = ${VEC}`, 'g'))) {
    n++
    add('tlad-bike-race', n, +m[2], +m[3], +m[4], `Bike Race #${n}`, `Verseny rajtja (racelauncher.sc, belső név: ${m[1]}).`,
      srcUrl('scripts', rel, lineOf(text, m.index)))
  }
  return n
}

function collectBaseJumps() {
  const rel = 'TBOGT/basejumplauncher.txt'
  const text = read('scripts', rel)
  let n = 0
  const re = new RegExp(`case (\\d+):\\s*iParam0->_fU0 = ${VEC};\\s*iParam0->_fU12 = ${VEC};[\\s\\S]*?iParam0->_fU84 = ${VEC}`, 'g')
  for (const m of text.matchAll(re)) {
    n++
    const heli = +m[7] >= 600
    add('tbogt-base-jump', n, +m[2], +m[3], +m[4], `Base Jump #${n}${heli ? ' (helikopteres)' : ''}`,
      `Indítópont (basejumplauncher.sc). Ugrási pont: X ${round(+m[5])}, Y ${round(+m[6])}, magasság ${round(+m[7])} m. Cél: X ${round(+m[8])}, Y ${round(+m[9])} (${districtOf(+m[8], +m[9]) ?? '?'}).`,
      srcUrl('scripts', rel, lineOf(text, m.index)))
  }
  return n
}

function collectDrugWars() {
  const rel = 'TBOGT/drugwarscontrol.txt'
  const text = read('scripts', rel)
  let n = 0
  for (const m of text.matchAll(new RegExp(`(l_U1[6-9]\\d)\\[(\\d)\\] = ${VEC}`, 'g'))) {
    n++
    add('tbogt-drug-war', n, +m[3], +m[4], +m[5], `Drug War #${n}`, 'Drug war indítópont (drugwarscontrol.sc). Armando / Henrique hívása után.',
      srcUrl('scripts', rel, lineOf(text, m.index)))
  }
  return n
}

// ---------------------------------------------------------------- main
fetchRepos()
const zones = loadZones()
const counts = {
  pigeon: collectPigeons(),
  stunt: collectStuntJumps(),
  'random-character': collectRandomCharacters(),
  'most-wanted': collectMostWanted(),
  'car-theft': collectCarThefts(),
  helitour: collectHelitours(),
  safehouse: collectSafehouses(),
  'gun-shop': collectGunShops(),
  ...(({ h, p }) => ({ hospital: h, police: p }))(collectRestarts()),
  'tlad-seagull': collectSeagulls('tlad-seagull', 'PigeonLocator/GameData/Seagulls.TLAD.cs'),
  'tlad-gang-war': collectTladGangWars(),
  'tlad-bike-race': collectTladRaces(),
  'tbogt-seagull': collectSeagulls('tbogt-seagull', 'PigeonLocator/GameData/Seagulls.TBOGT.cs'),
  'tbogt-base-jump': collectBaseJumps(),
  'tbogt-drug-war': collectDrugWars(),
}

const out = {
  generatedAt: new Date().toISOString(),
  generator: 'scripts/collect.mjs',
  sources: Object.fromEntries(Object.entries(REPOS).map(([k, r]) => [k, { url: r.url, commit: r.commit, license: r.license }])),
  missing: [
    { category: 'Exotic Exports', reason: 'A Brucie-féle Exotic Exports script nincs benne a decompilált script-gyűjteményben; csak a GXT szövegek (autónevek) vannak meg.' },
    { category: 'Assassinations (telefonfülke)', reason: 'A bérgyilkos-küldetések scriptjei hiányoznak a gyűjteményből; a fülke helye csak szövegesen ismert ("Vitullo and Hardtack" sarok).' },
  ],
  categories: CATEGORIES.map(c => ({ ...c, total: markers.filter(m => m.categoryId === c.id && !m.notCollectible).length })),
  markers,
}

mkdirSync(join(ROOT, 'public', 'data'), { recursive: true })
writeFileSync(join(ROOT, 'public', 'data', 'markers.json'), `${JSON.stringify(out, null, 1)}\n`)
writeFileSync(join(ROOT, 'public', 'data', 'zones.json'), `${JSON.stringify(zones, null, 1)}\n`)

console.log('\nmarkers per category:')
for (const [k, v] of Object.entries(counts)) console.log(`  ${k.padEnd(18)} ${v}`)
console.log(`  ${'TOTAL'.padEnd(18)} ${markers.length}`)
console.log(`zones: ${zones.zones.length}`)
