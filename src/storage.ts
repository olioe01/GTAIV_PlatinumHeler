import type { Calibration } from './types'

const KEY_FOUND = 'gtaiv-map.found.v1'
const KEY_SETTINGS = 'gtaiv-map.settings.v1'
const KEY_CALIBRATION = 'gtaiv-map.calibration.v1'

export interface Settings {
  hiddenCategories: string[]
  hideFound: boolean
  showZones: boolean
}

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback
  } catch {
    return fallback
  }
}

export const store = {
  found: new Set<string>(load<{ ids: string[] }>(KEY_FOUND, { ids: [] }).ids),
  settings: load<Settings>(KEY_SETTINGS, { hiddenCategories: [], hideFound: false, showZones: false }),

  saveFound() {
    localStorage.setItem(KEY_FOUND, JSON.stringify({ ids: [...this.found] }))
  },
  saveSettings() {
    localStorage.setItem(KEY_SETTINGS, JSON.stringify(this.settings))
  },
  loadCalibration(): Calibration | null {
    try {
      const raw = localStorage.getItem(KEY_CALIBRATION)
      return raw ? (JSON.parse(raw) as Calibration) : null
    } catch {
      return null
    }
  },
  saveCalibration(c: Calibration | null) {
    if (c) localStorage.setItem(KEY_CALIBRATION, JSON.stringify(c))
    else localStorage.removeItem(KEY_CALIBRATION)
  },
}

export interface ProgressExport {
  app: 'gtaiv-platinum-helper'
  version: 1
  exportedAt: string
  found: string[]
  settings: Settings
  calibration: Calibration | null
}

export function exportProgress(): ProgressExport {
  return {
    app: 'gtaiv-platinum-helper',
    version: 1,
    exportedAt: new Date().toISOString(),
    found: [...store.found].sort(),
    settings: store.settings,
    calibration: store.loadCalibration(),
  }
}

export function importProgress(data: unknown): number {
  const d = data as Partial<ProgressExport>
  if (!d || d.app !== 'gtaiv-platinum-helper' || !Array.isArray(d.found)) {
    throw new Error('Ez nem a térkép által exportált JSON fájl')
  }
  store.found = new Set(d.found.filter((x): x is string => typeof x === 'string'))
  store.saveFound()
  if (d.settings) {
    store.settings = { ...store.settings, ...d.settings }
    store.saveSettings()
  }
  if (d.calibration) store.saveCalibration(d.calibration)
  return store.found.size
}

export function download(filename: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
