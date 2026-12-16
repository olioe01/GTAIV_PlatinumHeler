import type { Affine, CalibrationPoint } from './types'

export function apply(m: Affine, x: number, y: number): [number, number] {
  return [m.a * x + m.b * y + m.c, m.d * x + m.e * y + m.f]
}

export function invert(m: Affine): Affine {
  const det = m.a * m.e - m.b * m.d
  if (Math.abs(det) < 1e-12) throw new Error('A transzformáció nem invertálható')
  const a = m.e / det
  const b = -m.b / det
  const d = -m.d / det
  const e = m.a / det
  return { a, b, c: -(a * m.c + b * m.f), d, e, f: -(d * m.c + e * m.f) }
}

/** Solve a 3x3 linear system with Gaussian elimination (partial pivoting). */
function solve3(A: number[][], v: number[]): number[] {
  const M = A.map((row, i) => [...row, v[i]])
  for (let col = 0; col < 3; col++) {
    let piv = col
    for (let r = col + 1; r < 3; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r
    if (Math.abs(M[piv][col]) < 1e-12) throw new Error('A referenciapontok egy egyenesre esnek – válassz szétszórtabb pontokat')
    ;[M[col], M[piv]] = [M[piv], M[col]]
    for (let r = 0; r < 3; r++) {
      if (r === col) continue
      const k = M[r][col] / M[col][col]
      for (let c = col; c < 4; c++) M[r][c] -= k * M[col][c]
    }
  }
  return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]]
}

/**
 * Least-squares affine fit world (x, y) -> pixel (px, py).
 * Needs >= 3 non-collinear points; more points average out click errors.
 */
export function fitAffine(points: CalibrationPoint[]): Affine {
  if (points.length < 3) throw new Error('Legalább 3 referenciapont kell')
  // normal equations: (X^T X) p = X^T t, X rows = [x, y, 1]
  const XtX = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  const Xtpx = [0, 0, 0]
  const Xtpy = [0, 0, 0]
  for (const p of points) {
    const row = [p.worldX, p.worldY, 1]
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) XtX[i][j] += row[i] * row[j]
      Xtpx[i] += row[i] * p.px
      Xtpy[i] += row[i] * p.py
    }
  }
  const [a, b, c] = solve3(XtX, Xtpx)
  const [d, e, f] = solve3(XtX, Xtpy)
  return { a, b, c, d, e, f }
}

/** Pixel error of every reference point under the given matrix. */
export function residuals(m: Affine, points: CalibrationPoint[]): number[] {
  return points.map((p) => {
    const [x, y] = apply(m, p.worldX, p.worldY)
    return Math.hypot(x - p.px, y - p.py)
  })
}

/**
 * Starting guess taken from whampson/pigeon-locator (PigeonLocatorForm.cs):
 * its 3072x2304 map uses 500/256 world units per pixel, centred on world (500, 750).
 * Scaled to the size of the user's image. Only correct for a map with the same framing –
 * use the calibration mode for anything else.
 */
export function pigeonLocatorPreset(width: number, height: number): Affine {
  const sx = (256 / 500) * (width / 3072)
  const sy = (256 / 500) * (height / 2304)
  return { a: sx, b: 0, c: width / 2 - 500 * sx, d: 0, e: -sy, f: height / 2 + 750 * sy }
}
