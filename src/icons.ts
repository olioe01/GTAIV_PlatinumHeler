import L from 'leaflet'

/** White glyphs on a 24x24 canvas, drawn inside the teardrop pin. All hand-made for this project. */
const GLYPHS: Record<string, string> = {
  pigeon:
    '<path d="M4 15c2-5 6-7 10-7l2-3 3 1-1 2c2 1 3 3 3 5-3 0-5 2-8 3-3 1-6 1-9-1z" fill="#fff"/><circle cx="17.2" cy="7.2" r=".9" fill="currentColor"/><path d="M9 18l-1 3M12 18l0 3" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>',
  seagull: '<path d="M3 11c3-3 6-3 9 1 3-4 6-4 9-1" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  stunt: '<path d="M3 19h18L3 11z" fill="#fff"/><path d="M12 9c2-4 5-5 8-5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-dasharray="2 2.5"/>',
  question: '<text x="12" y="18" text-anchor="middle" font-size="17" font-weight="900" font-family="Arial,sans-serif" fill="#fff">?</text>',
  wanted: '<text x="12" y="18" text-anchor="middle" font-size="15" font-weight="900" font-family="Arial,sans-serif" fill="#fff">M</text>',
  car: '<path d="M4 16v-3l2-4h12l2 4v3z" fill="#fff"/><circle cx="7.5" cy="16.5" r="2" fill="#fff" stroke="currentColor" stroke-width="1"/><circle cx="16.5" cy="16.5" r="2" fill="#fff" stroke="currentColor" stroke-width="1"/><path d="M7.5 12l1-2h7l1 2z" fill="currentColor"/>',
  heli: '<path d="M3 6h18" stroke="#fff" stroke-width="2" stroke-linecap="round"/><path d="M12 6v3" stroke="#fff" stroke-width="2"/><path d="M6 13a5 4 0 0 1 10 0v2H6z" fill="#fff"/><path d="M16 13h5l1-2" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M7 19h8" stroke="#fff" stroke-width="2" stroke-linecap="round"/>',
  house: '<path d="M12 4l9 8h-3v8h-4v-5h-4v5H6v-8H3z" fill="#fff"/>',
  gun: '<path d="M3 8h17v4h-8l-1 2h-2l-1 6H5l1-6H3z" fill="#fff"/><path d="M12 12v2" stroke="currentColor" stroke-width="1.2"/>',
  cross: '<path d="M9 4h6v5h5v6h-5v5H9v-5H4V9h5z" fill="#fff"/>',
  badge: '<path d="M12 3l2.6 5.6 6.1.6-4.6 4.1 1.3 6L12 16.3 6.6 19.3l1.3-6L3.3 9.2l6.1-.6z" fill="#fff"/>',
  skull: '<path d="M12 3c5 0 8 3 8 7 0 3-2 4-3 5v3H7v-3c-1-1-3-2-3-5 0-4 3-7 8-7z" fill="#fff"/><circle cx="9" cy="11" r="2" fill="currentColor"/><circle cx="15" cy="11" r="2" fill="currentColor"/><path d="M10 18v3M14 18v3" stroke="#fff" stroke-width="1.6"/>',
  flag: '<path d="M5 3v18" stroke="#fff" stroke-width="2" stroke-linecap="round"/><path d="M6 4h13v9H6z" fill="#fff"/><path d="M6 4h3v3H6zM12 4h3v3h-3zM9 7h3v3H9zM15 7h4v3h-4zM6 10h3v3H6zM12 10h3v3h-3z" fill="currentColor"/>',
  parachute: '<path d="M3 11a9 7 0 0 1 18 0z" fill="#fff"/><path d="M3 11l9 8 9-8M8 11l4 8 4-8" fill="none" stroke="#fff" stroke-width="1.3"/><circle cx="12" cy="20" r="1.6" fill="#fff"/>',
  pill: '<g transform="rotate(-45 12 12)"><rect x="4" y="8.5" width="16" height="7" rx="3.5" fill="#fff"/><rect x="12" y="8.5" width="8" height="7" rx="3.5" fill="currentColor" opacity=".55"/></g>',
}

export function glyph(icon: string, color: string, size = 24): string {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" style="color:${color}" aria-hidden="true">${GLYPHS[icon] ?? GLYPHS.question}</svg>`
}

/** Teardrop pin, category colour, glyph inside; found markers get a check badge (and CSS fades them). */
export function pinHtml(icon: string, color: string, found: boolean): string {
  return `<div class="pin${found ? ' found' : ''}">
  <svg viewBox="0 0 36 48" width="30" height="40" class="pin-body">
    <path d="M18 1C8.6 1 1 8.4 1 17.6 1 29.8 18 47 18 47s17-17.2 17-29.4C35 8.4 27.4 1 18 1z" fill="${color}" stroke="rgba(0,0,0,.55)" stroke-width="1.5"/>
    <circle cx="18" cy="17.5" r="12.5" fill="rgba(0,0,0,.22)"/>
  </svg>
  <div class="pin-glyph">${glyph(icon, color, 19)}</div>
  ${found ? '<div class="pin-check">✓</div>' : ''}
</div>`
}

const cache = new Map<string, L.DivIcon>()
export function pinIcon(icon: string, color: string, found: boolean): L.DivIcon {
  const key = `${icon}|${color}|${found}`
  let i = cache.get(key)
  if (!i) {
    i = L.divIcon({ html: pinHtml(icon, color, found), className: 'pin-wrap', iconSize: [30, 40], iconAnchor: [15, 39], popupAnchor: [0, -36] })
    cache.set(key, i)
  }
  return i
}
