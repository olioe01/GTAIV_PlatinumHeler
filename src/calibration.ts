import L from 'leaflet'
import { fitAffine, residuals, apply } from './transform'
import { download } from './storage'
import type { Affine, Calibration, CalibrationPoint, MarkerFile } from './types'

interface Opts {
  map: L.Map
  imageSize: { w: number; h: number }
  data: MarkerFile
  current: Calibration | null
  onApply: (c: Calibration | null) => void
  onPreview: (m: Affine) => void
}

interface RefPoint { label: string; x: number; y: number; hint: string }

const ISLAND_ZONES = ['Happiness Island', 'Charge Island', 'Colony Island', 'Star Junction']

/** Reference candidates: script-exact points first, then a few distinctive districts (box centres, approximate). */
function referenceCandidates(data: MarkerFile, zones: { name: string; minX: number; minY: number; maxX: number; maxY: number }[]): RefPoint[] {
  const pick = (cat: string, hint: string) =>
    data.markers.filter(m => m.categoryId === cat).map(m => ({ label: m.title, x: m.worldX, y: m.worldY, hint }))
  const out: RefPoint[] = [
    ...pick('helitour', 'pontos (script)'),
    ...pick('safehouse', 'pontos (script)'),
    ...pick('hospital', 'pontos (script)'),
    ...pick('police', 'pontos (script)'),
    ...pick('gun-shop', 'pontos (script)'),
  ]
  for (const name of ISLAND_ZONES) {
    const zs = zones.filter(z => z.name === name)
    if (!zs.length) continue
    const minX = Math.min(...zs.map(z => z.minX)); const maxX = Math.max(...zs.map(z => z.maxX))
    const minY = Math.min(...zs.map(z => z.minY)); const maxY = Math.max(...zs.map(z => z.maxY))
    out.push({ label: `${name} (kerület közepe)`, x: (minX + maxX) / 2, y: (minY + maxY) / 2, hint: 'közelítő (info.zon doboz)' })
  }
  out.push(...pick('stunt', 'rámpa (script)'))
  return out
}

let active = false

export async function startCalibration(o: Opts) {
  if (active) return
  active = true
  const zones = (await (await fetch(`${import.meta.env.BASE_URL}data/zones.json`)).json()).zones
  const refs = referenceCandidates(o.data, zones)
  const original = o.current?.matrix
  const points: CalibrationPoint[] = o.current?.source === 'user' ? [...o.current.points] : []
  let fitted: Affine | null = null
  let selected: RefPoint | null = null
  const layer = L.layerGroup().addTo(o.map)

  const panel = document.createElement('div')
  panel.className = 'calib-panel'
  panel.innerHTML = `
    <h3>Kalibrálás</h3>
    <ol class="calib-steps">
      <li>Válassz egy referenciapontot (vagy adj meg saját világkoordinátát).</li>
      <li>Kattints a térképképen arra a helyre, ahol az a pont valójában van.</li>
      <li>Legalább 3, a térkép különböző sarkaiban lévő pont kell; 5-8 pont pontosabb.</li>
    </ol>
    <label>Referenciapont
      <select id="cal-ref"><option value="">— válassz —</option>
        ${refs.map((r, i) => `<option value="${i}">${r.label} · ${r.hint}</option>`).join('')}
        <option value="custom">Saját pont (X, Y megadása)…</option>
      </select>
    </label>
    <div id="cal-custom" class="cal-custom" hidden>
      <input id="cal-x" type="number" step="any" placeholder="világ X"><input id="cal-y" type="number" step="any" placeholder="világ Y">
      <input id="cal-label" type="text" placeholder="megnevezés">
    </div>
    <div id="cal-status" class="muted">Válassz pontot…</div>
    <ul id="cal-points" class="cal-points"></ul>
    <div id="cal-fit" class="muted"></div>
    <div class="cal-buttons">
      <button id="cal-save" class="primary" disabled>Mentés</button>
      <button id="cal-download" disabled title="Tedd a public/data/ mappába, és alapértelmezett lesz">calibration.json ⤓</button>
      <button id="cal-reset" title="Mentett kalibráció törlése, vissza a pigeon-locator alapbeállításra">Alaphelyzet</button>
      <button id="cal-cancel">Bezár</button>
    </div>`
  document.body.append(panel)
  const q = <T extends HTMLElement>(s: string) => panel.querySelector(s) as T
  o.map.getContainer().classList.add('calibrating')

  const drawPoints = () => {
    layer.clearLayers()
    points.forEach((p, i) => {
      L.marker(L.latLng(-p.py, p.px), {
        icon: L.divIcon({ className: 'cal-pin', html: `<span>${i + 1}</span>`, iconSize: [22, 22], iconAnchor: [11, 11] }),
        interactive: false,
      }).addTo(layer)
      if (fitted) {
        const [x, y] = apply(fitted, p.worldX, p.worldY)
        L.polyline([L.latLng(-p.py, p.px), L.latLng(-y, x)], { color: '#ff5252', weight: 2, interactive: false }).addTo(layer)
      }
    })
    if (selected && (fitted || original)) {
      const [x, y] = apply(fitted ?? original!, selected.x, selected.y)
      L.circleMarker(L.latLng(-y, x), { radius: 9, color: '#ffd54f', weight: 2, dashArray: '3 3', fill: false, interactive: false })
        .bindTooltip('jelenlegi becslés', { permanent: false }).addTo(layer)
    }
  }

  const render = () => {
    fitted = null
    let res: number[] = []
    if (points.length >= 3) {
      try {
        fitted = fitAffine(points)
        res = residuals(fitted, points)
        o.onPreview(fitted)
      } catch (e) {
        q('#cal-fit').textContent = (e as Error).message
      }
    }
    q('#cal-points').innerHTML = points.map((p, i) => `<li><b>${i + 1}.</b> ${p.label}
      <span class="muted">(${p.worldX.toFixed(0)}, ${p.worldY.toFixed(0)}) → px ${p.px.toFixed(0)}, ${p.py.toFixed(0)}${res[i] !== undefined ? ` · hiba ${res[i].toFixed(1)} px` : ''}</span>
      <button data-i="${i}" title="törlés">✕</button></li>`).join('')
    q('#cal-points').querySelectorAll<HTMLButtonElement>('button').forEach(b => (b.onclick = () => { points.splice(+b.dataset.i!, 1); render() }))
    if (fitted) {
      const rms = Math.sqrt(res.reduce((s, r) => s + r * r, 0) / res.length)
      const scale = Math.sqrt(Math.abs(fitted.a * fitted.e - fitted.b * fitted.d))
      q('#cal-fit').innerHTML = `Illesztés kész · átlagos hiba (RMS): <b>${rms.toFixed(1)} px</b> · ${(1 / scale).toFixed(2)} világegység / px` +
        (points.length === 3 ? '<br>3 pontnál a hiba mindig ~0 – adj hozzá egy 4.-et az ellenőrzéshez.' : '')
    } else if (points.length < 3) q('#cal-fit').textContent = `Még ${3 - points.length} pont kell.`
    ;(q('#cal-save') as HTMLButtonElement).disabled = !fitted
    ;(q('#cal-download') as HTMLButtonElement).disabled = !fitted
    drawPoints()
  }

  q('#cal-ref').onchange = (e) => {
    const v = (e.target as HTMLSelectElement).value
    q('#cal-custom').hidden = v !== 'custom'
    selected = v === '' || v === 'custom' ? null : refs[+v]
    q('#cal-status').textContent = v === '' ? 'Válassz pontot…' : 'Most kattints a térképen a pont valódi helyére.'
    drawPoints()
  }

  const onClick = (e: L.LeafletMouseEvent) => {
    let ref = selected
    if (!ref && (q('#cal-ref') as HTMLSelectElement).value === 'custom') {
      const x = parseFloat((q('#cal-x') as HTMLInputElement).value)
      const y = parseFloat((q('#cal-y') as HTMLInputElement).value)
      if (!Number.isFinite(x) || !Number.isFinite(y)) { q('#cal-status').textContent = 'Adj meg érvényes X és Y értéket!'; return }
      ref = { label: (q('#cal-label') as HTMLInputElement).value || `Saját (${x}, ${y})`, x, y, hint: 'saját' }
    }
    if (!ref) { q('#cal-status').textContent = 'Előbb válassz referenciapontot!'; return }
    const px = e.latlng.lng
    const py = -e.latlng.lat
    const existing = points.findIndex(p => p.label === ref!.label)
    const pt = { label: ref.label, worldX: ref.x, worldY: ref.y, px, py }
    if (existing >= 0) points[existing] = pt
    else points.push(pt)
    ;(q('#cal-ref') as HTMLSelectElement).value = ''
    selected = null
    q('#cal-status').textContent = `Hozzáadva: ${ref.label}. Válaszd a következő pontot.`
    render()
  }
  o.map.on('click', onClick)

  const close = () => {
    o.map.off('click', onClick)
    o.map.removeLayer(layer)
    o.map.getContainer().classList.remove('calibrating')
    panel.remove()
    active = false
  }
  const build = (): Calibration => ({
    imageWidth: o.imageSize.w, imageHeight: o.imageSize.h, matrix: fitted!, points, source: 'user', savedAt: new Date().toISOString(),
  })
  q('#cal-save').onclick = () => { o.onApply(build()); close() }
  q('#cal-download').onclick = () => download('calibration.json', { ...build(), source: 'file' })
  q('#cal-reset').onclick = () => {
    if (!confirm('Törlöd a mentett kalibrációt?')) return
    o.onApply(null)
    close()
  }
  q('#cal-cancel').onclick = () => {
    if (original) o.onPreview(original)
    close()
  }
  render()
}
