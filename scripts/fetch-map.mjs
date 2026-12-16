#!/usr/bin/env node
/**
 * Downloads the Liberty City map image used by whampson/pigeon-locator (MIT repo)
 * to public/map/liberty-city.jpg – only for local use, the file is git-ignored.
 * The pigeon-locator world->pixel transform is exact for this 3072x2304 image,
 * so no calibration is needed with it.
 *
 * Runs automatically before `npm run dev` / `npm run build`; skips if the file exists.
 * Use --force to overwrite a map you placed there yourself.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const COMMIT = 'de21b7df7ec8b10dfe5abe7290d894efbfc1bd11'
const URL = `https://raw.githubusercontent.com/whampson/pigeon-locator/${COMMIT}/PigeonLocator/Resources/Map_Blue_3072x2304.jpg`
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'map', 'liberty-city.jpg')

if (existsSync(OUT) && !process.argv.includes('--force')) process.exit(0)

try {
  const res = await fetch(URL)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  mkdirSync(dirname(OUT), { recursive: true })
  writeFileSync(OUT, buf)
  console.log(`map: downloaded ${(buf.length / 1024).toFixed(0)} KiB -> public/map/liberty-city.jpg`)
} catch (e) {
  // never block the dev server – the app falls back to the schematic district map
  console.warn(`map: download failed (${e.message}); the app will use the schematic map`)
}
