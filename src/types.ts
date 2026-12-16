export type Game = 'IV' | 'TLAD' | 'TBOGT' | 'ALL'

export interface Category {
  id: string
  title: string
  game: Game
  color: string
  icon: string
  total: number
}

export interface MarkerData {
  id: string
  categoryId: string
  worldX: number
  worldY: number
  worldZ?: number
  title: string
  description: string
  source: string
  /** Pickup position (pigeons/seagulls) or array slot (stunt jumps) used by the savegame importer. */
  saveKey?: { x?: number; y?: number; z?: number; slot?: number }
  /** e.g. Stevie's garage: shown, but not counted in progress. */
  notCollectible?: boolean
}

export interface MarkerFile {
  generatedAt: string
  sources: Record<string, { url: string; commit: string; license: string }>
  missing: { category: string; reason: string }[]
  categories: Category[]
  markers: MarkerData[]
}

export interface Zone {
  id: string
  key: string
  name: string
  minX: number
  minY: number
  maxX: number
  maxY: number
}

/** px = a*x + b*y + c ; py = d*x + e*y + f  (image pixels, y grows downwards) */
export interface Affine {
  a: number
  b: number
  c: number
  d: number
  e: number
  f: number
}

export interface CalibrationPoint {
  label: string
  worldX: number
  worldY: number
  px: number
  py: number
}

export interface Calibration {
  imageWidth: number
  imageHeight: number
  matrix: Affine
  points: CalibrationPoint[]
  source: 'user' | 'file' | 'preset'
  savedAt?: string
}
