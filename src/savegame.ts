/**
 * GTA IV savegame reader (SGTA4xx files), no dependencies.
 *
 * Layout knowledge comes from:
 *  - whampson/gta-save-data (GTASaveData.IV: SaveFileIV.cs, Block.cs, PickupData.cs, Pickup.cs)
 *    and whampson/pigeon-locator (PigeonLocatorForm.cs: which pickups are "flying rats")
 *  - https://gtamods.com/wiki/Saves_(GTA_4) and turboheadcrab/gta4-stunt-jump-tracker
 *    (StuntJumps section layout, verified on Complete Edition 1.2.x saves)
 *
 * File = 0x110-byte header, then sections framed as "BLOCK" + u32 size (size includes the 9 framing bytes).
 *   section 7  = pickups: i32 count, 650 x 0x54-byte Pickup, u8, i32
 *   section 15 = stunt jumps
 * A pigeon/seagull that is still alive exists as a "pickup once" (type 3) with the pigeon model.
 * So: collected = every known pigeon position that has NO such pickup in the save.
 */

export type Episode = 'IV' | 'TLAD' | 'TBOGT'

export interface SaveResult {
  name: string
  episode: Episode
  bigEndian: boolean
  /** World positions of the collectibles (pigeons / seagulls) that are still alive. */
  remainingCollectibles: { x: number; y: number; z: number }[]
  /** Stunt jumps by save slot; null if the section could not be read reliably. */
  stuntJumps: { slot: number; completed: boolean; found: boolean }[] | null
  stuntJumpError?: string
  warnings: string[]
}

const HEADER_SIZE = 0x110
const SECTION_PICKUPS = 7
const SECTION_STUNT_JUMPS = 15
const MAX_PICKUPS = 650
const PICKUP_SIZE = 0x54
const PICKUP_ONCE = 3

/** Model ids (ObjectType enum in GTASaveData.IV/Pickup.cs). */
const COLLECTIBLE_MODEL: Record<Episode, number> = {
  IV: 0x8dc, // cj_pigeon_05
  TLAD: 0x1af, // tlad_cj_seagull
  TBOGT: 0x574, // tbogt_cj_seagull
}

/** Script global-space sizes (PigeonLocatorForm.cs) – PC and console values. */
const EPISODE_BY_GLOBALS: Record<number, Episode> = {
  65055: 'IV', 64976: 'IV',
  39279: 'TLAD', 39203: 'TLAD',
  43847: 'TBOGT', 43697: 'TBOGT',
}

function ascii(v: DataView, at: number, n: number) {
  let s = ''
  for (let i = 0; i < n && at + i < v.byteLength; i++) s += String.fromCharCode(v.getUint8(at + i))
  return s
}

export function parseSave(buf: ArrayBuffer): SaveResult {
  const v = new DataView(buf)
  const warnings: string[] = []
  if (buf.byteLength < HEADER_SIZE + 9) throw new Error('A fájl túl kicsi ahhoz, hogy GTA IV mentés legyen.')

  // PC saves start with version 0x39 (LE); PS3/X360 saves with 0x38000000 when read LE (= big endian).
  const versionLE = v.getUint32(0, true)
  const le = versionLE < 0x10000
  const magicAt = ascii(v, 0x0c, 4) === 'SAVE' ? 0x0c : -1
  if (magicAt < 0) warnings.push('Nem található a "SAVE" azonosító a fejlécben – próbálkozom így is.')

  let name = ''
  for (let i = 0; i < 128; i++) {
    const c = v.getUint16(0x10 + i * 2, le)
    if (!c) break
    name += String.fromCharCode(c)
  }

  const globals = v.getUint32(8, le)
  let episode: Episode = EPISODE_BY_GLOBALS[globals]
  if (!episode) {
    episode = name.startsWith('TLAD') ? 'TLAD' : name.startsWith('TBoGT') ? 'TBOGT' : 'IV'
    warnings.push(`Ismeretlen script-méret (${globals}); epizód a mentés neve alapján: ${episode}.`)
  }

  // Walk the BLOCK chain. Console saves have an extra header, so start at the first "BLOCK".
  let pos = HEADER_SIZE
  if (ascii(v, pos, 5) !== 'BLOCK') {
    const bytes = new Uint8Array(buf)
    pos = -1
    for (let i = 0; i < Math.min(bytes.length - 5, 0x10000); i++) {
      if (bytes[i] === 0x42 && ascii(v, i, 5) === 'BLOCK') { pos = i; break }
    }
    if (pos < 0) throw new Error('Nem találhatók "BLOCK" szekciók – ez nem GTA IV mentés.')
  }
  const sections: { at: number; size: number }[] = []
  while (pos + 9 <= buf.byteLength && ascii(v, pos, 5) === 'BLOCK') {
    const size = v.getUint32(pos + 5, le)
    if (size < 9 || pos + size > buf.byteLength) break
    sections.push({ at: pos, size })
    pos += size
  }
  if (sections.length <= SECTION_PICKUPS) throw new Error(`Csak ${sections.length} szekció olvasható – sérült vagy nem támogatott mentés.`)

  // ---- pickups
  const pk = sections[SECTION_PICKUPS]
  const body = pk.at + 9
  const payload = pk.size - 9
  let stride = PICKUP_SIZE
  if (payload !== 4 + MAX_PICKUPS * PICKUP_SIZE + 5) {
    const guess = (payload - 9) / MAX_PICKUPS
    if (Number.isInteger(guess) && guess >= 0x40 && guess <= 0x80) {
      stride = guess
      warnings.push(`Szokatlan pickup-rekordméret (${stride} bájt) – ellenőrizd az eredményt.`)
    } else throw new Error(`A pickup szekció mérete váratlan (${payload} bájt).`)
  }
  const model = COLLECTIBLE_MODEL[episode]
  const remaining: SaveResult['remainingCollectibles'] = []
  for (let i = 0; i < MAX_PICKUPS; i++) {
    const at = body + 4 + i * stride
    const index = v.getInt32(at, le)
    if (index === -1) continue
    const objectId = v.getInt16(at + 0x44, le)
    const type = v.getUint8(at + 0x48)
    if (objectId === model && type === PICKUP_ONCE) {
      const x = v.getFloat32(at + 0x20, le)
      const y = v.getFloat32(at + 0x24, le)
      const z = v.getFloat32(at + 0x28, le)
      if (Number.isFinite(x) && Number.isFinite(y)) remaining.push({ x, y, z })
    }
  }

  // ---- stunt jumps (layout verified for PC saves only)
  let stuntJumps: SaveResult['stuntJumps'] = null
  let stuntJumpError: string | undefined
  if (sections.length > SECTION_STUNT_JUMPS && le) {
    try {
      stuntJumps = readStuntJumps(v, sections[SECTION_STUNT_JUMPS])
    } catch (e) {
      stuntJumpError = (e as Error).message
    }
  } else stuntJumpError = le ? 'Nincs stunt jump szekció.' : 'Konzolos mentésnél a stunt jump blokk nincs ellenőrizve.'

  return { name, episode, bigEndian: !le, remainingCollectibles: remaining, stuntJumps, stuntJumpError, warnings }
}

function readStuntJumps(v: DataView, sec: { at: number; size: number }) {
  const base = sec.at + 5 // offsets are relative to the size field
  const completedCount = v.getUint32(base + 0x05, true)
  const entries = base + 0x11
  const out: { slot: number; completed: boolean; found: boolean; pool: number }[] = []
  for (let slot = 0; slot < 64; slot++) {
    const at = entries + slot * 0x64
    if (at + 0x64 > sec.at + sec.size) break
    const pool = v.getUint32(at, true)
    if (pool === 0) continue
    out.push({ slot, pool, completed: v.getUint8(at + 0x58) !== 0, found: v.getUint8(at + 0x59) !== 0 })
  }
  for (let i = 1; i < out.length; i++) {
    const d = out[i].pool - out[i - 1].pool
    if (d !== 256 && d !== 255) throw new Error('A stunt jump rekordok elrendezése váratlan.')
  }
  const flagged = out.filter(j => j.completed).length
  if (flagged !== completedCount) throw new Error(`A mentés ${completedCount} kész ugrást jelez, de ${flagged} van jelölve.`)
  return out.map(({ slot, completed, found }) => ({ slot, completed, found }))
}
