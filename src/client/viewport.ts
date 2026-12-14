import * as THREE from 'three'

const view = new THREE.Matrix4()
let ready = false

/** The 3D view calls this every frame, so the HUD can pin labels to places. */
export function captureView(camera: THREE.Camera) {
  view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  ready = true
}

/**
 * Where a spot in the world sits on screen, from 0 to 1 across and down.
 * Null when it is behind the viewer.
 */
export function toScreen(x: number, y: number, z: number): { x: number; y: number } | null {
  if (!ready) return null
  const m = view.elements
  const depth = m[3] * x + m[7] * y + m[11] * z + m[15]
  if (depth <= 0.01) return null
  return {
    x: 0.5 + (0.5 * (m[0] * x + m[4] * y + m[8] * z + m[12])) / depth,
    y: 0.5 - (0.5 * (m[1] * x + m[5] * y + m[9] * z + m[13])) / depth,
  }
}
