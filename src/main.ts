import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import 'leaflet.markercluster'
import 'leaflet.markercluster/dist/MarkerCluster.css'
import './styles.css'

import { startCalibration } from './calibration'
import { glyph, pinIcon } from './icons'
import { parseSave } from './savegame'
import { download, exportProgress, importProgress, store } from './storage'
import { apply, invert, pigeonLocatorPreset } from './transform'
import type { Affine, Calibration, Category, MarkerData, MarkerFile, Zone } from './types'

const BASE = import.meta.env.BASE_URL
const MAP_URL = `${BASE}map/liberty-city.jpg`

// ------------------------------------------------------------------ state
let data: MarkerFile
let zones: Zone[] = []
let categories = new Map<string, Category>()
let matrix: Affine
let calibration: Calibration | null = null
let imageSize: { w: number; h: number } | null = null
let searchTerm = ''

const leafletMarkers = new Map<string, L.Marker>()
let map: L.Map
let cluster: L.MarkerClusterGroup
let zoneLayer: L.LayerGroup | null = null

// ------------------------------------------------------------------ helpers
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

/** world -> Leaflet LatLng (CRS.Simple: lat = -pixelY, lng = pixelX) */
function toLatLng(x: number, y: number): L.LatLng {
  const [px, py] = apply(matrix, x, y)
  return L.latLng(-py, px)
}
export function latLngToPixel(ll: L.LatLng): [number, number] {
  return [ll.lng, -ll.lat]
}
export function pixelToWorld(px: number, py: number): [number, number] {
  return apply(invert(matrix), px, py)
}

function toast(msg: string, ms = 4000) {
  const t = document.createElement('div')
  t.className = 'toast'
  t.innerHTML = msg
  $('#toasts').append(t)
  setTimeout(() => t.remove(), ms)
}

const collectible = (m: MarkerData) => !m.notCollectible

// ------------------------------------------------------------------ boot
async function boot() {
  data = await (await fetch(`${BASE}data/markers.json`)).json()
  zones = (await (await fetch(`${BASE}data/zones.json`)).json()).zones
  categories = new Map(data.categories.map(c => [c.id, c]))
  // drop found ids that no longer exist (e.g. after re-running the collector)
  const ids = new Set(data.markers.map(m => m.id))
  for (const id of store.found) if (!ids.has(id)) store.found.delete(id)

  map = L.map('map', { crs: L.CRS.Simple, minZoom: -4, maxZoom: 3, zoomSnap: 0.25, zoomDelta: 0.5, attributionControl: false })
  imageSize = await loadImage(MAP_URL)

  if (imageSize) {
    const { w, h } = imageSize
    const bounds = L.latLngBounds([[-h, 0], [0, w]])
    L.imageOverlay(MAP_URL, bounds).addTo(map)
    matchBackground(MAP_URL)
    map.fitBounds(bounds)
    map.setMaxBounds(bounds.pad(0.5))
    calibration = store.loadCalibration() ?? (await loadCalibrationFile())
    if (calibration && (calibration.imageWidth !== w || calibration.imageHeight !== h)) {
      toast(`A mentett kalibráció ${calibration.imageWidth}×${calibration.imageHeight} képhez készült, a mostani ${w}×${h}. Kalibráld újra!`, 9000)
      calibration = null
    }
    if (!calibration) {
      calibration = { imageWidth: w, imageHeight: h, matrix: pigeonLocatorPreset(w, h), points: [], source: 'preset' }
      $('#calib-warning').hidden = isPigeonLocatorMap()
    }
    matrix = calibration.matrix
  } else {
    // No image: draw a schematic map from the game's own district boxes (1 px = 1 world unit).
    const minX = Math.min(...zones.map(z => z.minX)) - 200
    const maxY = Math.max(...zones.map(z => z.maxY)) + 200
    matrix = { a: 1, b: 0, c: -minX, d: 0, e: -1, f: maxY }
    $('#no-image').hidden = false
    store.settings.showZones = true
    $('#calibrate').setAttribute('disabled', '')
    const all = zones.flatMap(z => [toLatLng(z.minX, z.minY), toLatLng(z.maxX, z.maxY)])
    map.fitBounds(L.latLngBounds(all))
  }

  cluster = L.markerClusterGroup({
    maxClusterRadius: 38,
    disableClusteringAtZoom: 0,
    showCoverageOnHover: false,
    spiderfyOnMaxZoom: true,
    chunkedLoading: true,
    iconCreateFunction: c => L.divIcon({ html: `<div>${c.getChildCount()}</div>`, className: 'cluster', iconSize: [34, 34] }),
  })
  map.addLayer(cluster)

  buildMarkers()
  buildSidebar()
  refresh()
  if (store.settings.showZones) toggleZones(true)
  bindToolbar()

  map.on('popupopen', (e) => {
    bindPopup(e.popup)
    const id = e.popup.getElement()?.querySelector<HTMLElement>('.popup')?.dataset.id
    if (id) history.replaceState(null, '', `#m=${id}`)
  })
  map.on('popupclose', () => history.replaceState(null, '', location.pathname + location.search))
  // deep link: #m=<marker id>
  const deep = location.hash.match(/^#m=([\w-]+)$/)?.[1]
  if (deep && leafletMarkers.has(deep)) focusMarker(deep)
  map.on('mousemove', (e: L.LeafletMouseEvent) => {
    const [px, py] = latLngToPixel(e.latlng)
    const [wx, wy] = pixelToWorld(px, py)
    $('#coords').textContent = `X ${wx.toFixed(0)}  Y ${wy.toFixed(0)}`
  })
}

/** The pigeon-locator map (npm run map) – its preset transform is exact, no calibration needed. */
function isPigeonLocatorMap() {
  return imageSize?.w === 3072 && imageSize?.h === 2304
}

/** Paint the area around the image with its corner colour (the sea), so panning past the edge looks seamless. */
function matchBackground(url: string) {
  const img = new Image()
  img.onload = () => {
    const c = document.createElement('canvas')
    c.width = c.height = 1
    const ctx = c.getContext('2d')!
    ctx.drawImage(img, 2, 2, 1, 1, 0, 0, 1, 1)
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    $('#map').style.background = `rgb(${r},${g},${b})`
  }
  img.src = url
}

function loadImage(url: string): Promise<{ w: number; h: number } | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
    img.onerror = () => resolve(null)
    img.src = url
  })
}

async function loadCalibrationFile(): Promise<Calibration | null> {
  try {
    const r = await fetch(`${BASE}data/calibration.json`, { cache: 'no-store' })
    if (!r.ok || !r.headers.get('content-type')?.includes('json')) return null
    const c = (await r.json()) as Calibration
    return c?.matrix ? { ...c, source: 'file' } : null
  } catch {
    return null
  }
}

// ------------------------------------------------------------------ markers
function buildMarkers() {
  cluster.clearLayers()
  leafletMarkers.clear()
  for (const m of data.markers) {
    const cat = categories.get(m.categoryId)!
    const lm = L.marker(toLatLng(m.worldX, m.worldY), {
      icon: pinIcon(cat.icon, cat.color, store.found.has(m.id)),
      title: m.title,
      riseOnHover: true,
    })
    lm.bindPopup(() => popupHtml(m), { maxWidth: 340, className: 'dark-popup' })
    leafletMarkers.set(m.id, lm)
  }
}

export function reproject(newMatrix: Affine) {
  matrix = newMatrix
  for (const m of data.markers) leafletMarkers.get(m.id)!.setLatLng(toLatLng(m.worldX, m.worldY))
  refresh()
  if (zoneLayer) { toggleZones(false); toggleZones(true) }
}

export function setCalibration(c: Calibration | null) {
  calibration = c
  store.saveCalibration(c && c.source === 'user' ? c : null)
  $('#calib-warning').hidden = (!!c && c.source !== 'preset') || isPigeonLocatorMap()
  reproject(c ? c.matrix : pigeonLocatorPreset(imageSize!.w, imageSize!.h))
}

function isVisible(m: MarkerData) {
  if (store.settings.hiddenCategories.includes(m.categoryId)) return false
  if (store.settings.hideFound && store.found.has(m.id)) return false
  if (searchTerm && !`${m.title} ${m.description}`.toLowerCase().includes(searchTerm)) return false
  return true
}

function refresh() {
  const want: L.Marker[] = []
  const drop: L.Marker[] = []
  for (const m of data.markers) {
    const lm = leafletMarkers.get(m.id)!
    if (isVisible(m)) want.push(lm)
    else drop.push(lm)
  }
  cluster.removeLayers(drop.filter(l => cluster.hasLayer(l)))
  cluster.addLayers(want.filter(l => !cluster.hasLayer(l)))
  updateCounts()
  renderSearchResults()
}

function setFound(id: string, found: boolean, silent = false) {
  if (found) store.found.add(id)
  else store.found.delete(id)
  const m = data.markers.find(x => x.id === id)!
  const cat = categories.get(m.categoryId)!
  leafletMarkers.get(id)!.setIcon(pinIcon(cat.icon, cat.color, found))
  if (!silent) {
    store.saveFound()
    refresh()
  }
}

// ------------------------------------------------------------------ popup
function popupHtml(m: MarkerData) {
  const cat = categories.get(m.categoryId)!
  const found = store.found.has(m.id)
  const src = m.source.replace(/^https:\/\/github\.com\//, '').replace(/\/blob\/[0-9a-f]{40}\//, ' › ')
  return `<div class="popup" data-id="${m.id}">
    <div class="popup-cat" style="--c:${cat.color}">${glyph(cat.icon, cat.color, 16)}<span>${esc(cat.title)}</span></div>
    <h3>${esc(m.title)}</h3>
    ${m.description ? `<p>${esc(m.description).replace(/\n/g, '<br>')}</p>` : ''}
    <div class="popup-meta">Világ: X ${m.worldX}, Y ${m.worldY}${m.worldZ !== undefined ? `, Z ${m.worldZ}` : ''}</div>
    <div class="popup-meta">Forrás: <a href="${esc(m.source)}" target="_blank" rel="noopener">${esc(src)}</a></div>
    ${m.notCollectible ? '' : `<label class="found-toggle"><input type="checkbox" ${found ? 'checked' : ''}> Found / megvan</label>`}
  </div>`
}

function bindPopup(p: L.Popup) {
  const el = p.getElement()?.querySelector<HTMLElement>('.popup')
  const box = el?.querySelector<HTMLInputElement>('input[type=checkbox]')
  if (!el || !box) return
  box.onchange = () => {
    setFound(el.dataset.id!, box.checked)
    if (box.checked && store.settings.hideFound) map.closePopup()
  }
}

// ------------------------------------------------------------------ sidebar
const GAME_TITLES: Record<string, string> = { IV: 'GTA IV', TLAD: 'The Lost and Damned', TBOGT: 'The Ballad of Gay Tony', ALL: 'Szolgáltatások (minden epizód)' }

function buildSidebar() {
  const root = $('#categories')
  root.innerHTML = ''
  for (const game of ['IV', 'TLAD', 'TBOGT', 'ALL']) {
    const cats = data.categories.filter(c => c.game === game)
    if (!cats.length) continue
    const g = document.createElement('section')
    g.className = 'group'
    g.innerHTML = `<h2>${GAME_TITLES[game]}</h2>`
    for (const c of cats) {
      const row = document.createElement('button')
      row.className = 'cat'
      row.dataset.cat = c.id
      row.title = 'Kattints a megjelenítéshez / elrejtéshez'
      row.innerHTML = `<span class="cat-icon" style="background:${c.color}">${glyph(c.icon, c.color, 18)}</span>
        <span class="cat-body"><span class="cat-title">${esc(c.title)}</span>
        <span class="bar"><span class="bar-fill" style="background:${c.color}"></span></span></span>
        <span class="cat-count"></span>`
      row.onclick = () => {
        const h = store.settings.hiddenCategories
        store.settings.hiddenCategories = h.includes(c.id) ? h.filter(x => x !== c.id) : [...h, c.id]
        store.saveSettings()
        refresh()
      }
      g.append(row)
    }
    root.append(g)
  }
}

function updateCounts() {
  let all = 0
  let done = 0
  for (const c of data.categories) {
    const ms = data.markers.filter(m => m.categoryId === c.id && collectible(m))
    const f = ms.filter(m => store.found.has(m.id)).length
    all += ms.length
    done += f
    const row = document.querySelector<HTMLElement>(`.cat[data-cat="${c.id}"]`)!
    row.classList.toggle('off', store.settings.hiddenCategories.includes(c.id))
    row.querySelector('.cat-count')!.textContent = `${f}/${ms.length}`
    ;(row.querySelector('.bar-fill') as HTMLElement).style.width = `${ms.length ? (100 * f) / ms.length : 0}%`
  }
  $('#total-count').textContent = `${done}/${all}`
  $('#total-pct').textContent = `${all ? ((100 * done) / all).toFixed(1) : 0}%`
  ;($('#total-bar') as HTMLElement).style.width = `${all ? (100 * done) / all : 0}%`
  ;($('#hide-found') as HTMLInputElement).checked = store.settings.hideFound
  ;($('#show-zones') as HTMLInputElement).checked = store.settings.showZones
}

function renderSearchResults() {
  const box = $('#search-results')
  if (!searchTerm) { box.hidden = true; return }
  const hits = data.markers.filter(isVisible).slice(0, 60)
  box.hidden = false
  box.innerHTML = hits.length
    ? hits.map(m => {
      const c = categories.get(m.categoryId)!
      return `<button class="hit${store.found.has(m.id) ? ' is-found' : ''}" data-id="${m.id}">${glyph(c.icon, c.color, 14)}<span style="color:${c.color}">●</span> ${esc(m.title)}</button>`
    }).join('')
    : '<div class="muted">Nincs találat (rejtett kategóriák nem számítanak).</div>'
  box.querySelectorAll<HTMLElement>('.hit').forEach(b => (b.onclick = () => focusMarker(b.dataset.id!)))
}

function focusMarker(id: string) {
  const lm = leafletMarkers.get(id)!
  if (!cluster.hasLayer(lm)) {
    // make sure a hidden category / "hide found" does not swallow the marker
    const m = data.markers.find(x => x.id === id)!
    store.settings.hiddenCategories = store.settings.hiddenCategories.filter(c => c !== m.categoryId)
    cluster.addLayer(lm)
    updateCounts()
  }
  cluster.zoomToShowLayer(lm, () => lm.openPopup())
}

// ------------------------------------------------------------------ zones overlay
function toggleZones(on: boolean) {
  if (zoneLayer) { map.removeLayer(zoneLayer); zoneLayer = null }
  if (!on) return
  zoneLayer = L.layerGroup()
  const labelled = new Set<string>()
  for (const z of zones) {
    const corners = [[z.minX, z.minY], [z.maxX, z.minY], [z.maxX, z.maxY], [z.minX, z.maxY]].map(([x, y]) => toLatLng(x, y))
    L.polygon(corners, { color: '#5b8def', weight: 1, opacity: 0.55, fillOpacity: imageSize ? 0 : 0.06, interactive: false }).addTo(zoneLayer)
    if (!labelled.has(z.name)) {
      labelled.add(z.name)
      // label the largest box of each district
      const biggest = zones.filter(o => o.name === z.name).sort((a, b) => (b.maxX - b.minX) * (b.maxY - b.minY) - (a.maxX - a.minX) * (a.maxY - a.minY))[0]
      L.marker(toLatLng((biggest.minX + biggest.maxX) / 2, (biggest.minY + biggest.maxY) / 2), {
        icon: L.divIcon({ className: 'zone-label', html: esc(z.name), iconSize: [120, 16], iconAnchor: [60, 8] }),
        interactive: false,
      }).addTo(zoneLayer)
    }
  }
  zoneLayer.addTo(map)
}

// ------------------------------------------------------------------ toolbar
function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const i = document.createElement('input')
    i.type = 'file'
    i.accept = accept
    i.onchange = () => resolve(i.files?.[0] ?? null)
    i.click()
  })
}

function bindToolbar() {
  $('#search').oninput = (e) => {
    searchTerm = (e.target as HTMLInputElement).value.trim().toLowerCase()
    refresh()
  }
  $('#show-all').onclick = () => { store.settings.hiddenCategories = []; store.saveSettings(); refresh() }
  $('#hide-all').onclick = () => { store.settings.hiddenCategories = data.categories.map(c => c.id); store.saveSettings(); refresh() }
  $('#hide-found').onchange = (e) => {
    store.settings.hideFound = (e.target as HTMLInputElement).checked
    store.saveSettings()
    refresh()
  }
  $('#show-zones').onchange = (e) => {
    store.settings.showZones = (e.target as HTMLInputElement).checked
    store.saveSettings()
    toggleZones(store.settings.showZones)
  }
  $('#export').onclick = () => download(`gtaiv-progress-${new Date().toISOString().slice(0, 10)}.json`, exportProgress())
  $('#import').onclick = async () => {
    const f = await pickFile('.json,application/json')
    if (!f) return
    try {
      const n = importProgress(JSON.parse(await f.text()))
      buildMarkers()
      refresh()
      const c = store.loadCalibration()
      if (c && imageSize && c.imageWidth === imageSize.w) setCalibration(c)
      toast(`Importálva: ${n} megtalált marker.`)
    } catch (e) {
      toast(`Import hiba: ${esc((e as Error).message)}`, 7000)
    }
  }
  $('#reset').onclick = () => {
    if (!confirm('Biztosan törlöd az összes "megvan" jelölést?')) return
    store.found.clear()
    store.saveFound()
    buildMarkers()
    refresh()
  }
  $('#import-save').onclick = importSavegame
  bindDragDrop()
  $('#calibrate').onclick = () => {
    if (!imageSize) return
    startCalibration({ map, imageSize, data, current: calibration, onApply: setCalibration, onPreview: reproject })
  }
}

// ------------------------------------------------------------------ savegame import
async function importSavegame() {
  const f = await pickFile('')
  if (f) await importSaveFile(f)
}

/** Drag & drop anywhere: a .json is a progress export, anything else is treated as an SGTA4xx savegame. */
function bindDragDrop() {
  const overlay = $('#drop-overlay')
  let depth = 0
  window.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; overlay.hidden = false })
  window.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; overlay.hidden = true } })
  window.addEventListener('dragover', e => e.preventDefault())
  window.addEventListener('drop', async (e) => {
    e.preventDefault()
    depth = 0
    overlay.hidden = true
    const f = e.dataTransfer?.files?.[0]
    if (!f) return
    if (f.name.toLowerCase().endsWith('.json')) {
      try {
        const n = importProgress(JSON.parse(await f.text()))
        buildMarkers()
        refresh()
        toast(`Importálva: ${n} megtalált marker.`)
      } catch (err) {
        toast(`Import hiba: ${esc((err as Error).message)}`, 7000)
      }
    } else await importSaveFile(f)
  })
}

async function importSaveFile(f: File) {
  let res
  try {
    res = parseSave(await f.arrayBuffer())
  } catch (e) {
    toast(`Mentés hiba: ${esc((e as Error).message)}`, 8000)
    return
  }
  const catId = res.episode === 'IV' ? 'pigeon' : res.episode === 'TLAD' ? 'tlad-seagull' : 'tbogt-seagull'
  const birds = data.markers.filter(m => m.categoryId === catId)
  let alive = 0
  let unmatched = 0
  const aliveIds = new Set<string>()
  for (const p of res.remainingCollectibles) {
    let best: MarkerData | null = null
    let bd = Infinity
    for (const b of birds) {
      const d = Math.hypot(b.saveKey!.x! - p.x, b.saveKey!.y! - p.y)
      if (d < bd) { bd = d; best = b }
    }
    if (best && bd < 5) { aliveIds.add(best.id); alive++ } else unmatched++
  }
  for (const b of birds) setFound(b.id, !aliveIds.has(b.id), true)

  const lines = [`<b>${esc(res.name || f.name)}</b> (${res.episode}${res.bigEndian ? ', konzol' : ''})`,
    `${birds.length - alive}/${birds.length} ${res.episode === 'IV' ? 'galamb' : 'sirály'} megvan.`]
  if (unmatched) lines.push(`⚠ ${unmatched} élő pickup nem illeszkedett ismert pozícióhoz.`)

  if (res.episode === 'IV') {
    if (res.stuntJumps) {
      let done = 0
      for (const j of res.stuntJumps) {
        const m = data.markers.find(x => x.categoryId === 'stunt' && x.saveKey?.slot === j.slot)
        if (m) { setFound(m.id, j.completed, true); if (j.completed) done++ }
      }
      lines.push(`${done}/${res.stuntJumps.length} stunt jump kész.`)
    } else lines.push(`Stunt jumpok nem olvashatók: ${esc(res.stuntJumpError ?? '?')}`)
  }
  for (const w of res.warnings) lines.push(`⚠ ${esc(w)}`)
  store.saveFound()
  refresh()
  toast(lines.join('<br>'), 12000)
}

boot().catch((e) => {
  console.error(e)
  document.body.insertAdjacentHTML('beforeend', `<div class="fatal">Hiba betöltéskor: ${esc(String(e))}<br>Futtattad a <code>npm run collect</code>-ot?</div>`)
})
