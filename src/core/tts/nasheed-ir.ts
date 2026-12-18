import { STITCH_RATE_HZ as rate } from './postprocess'

export interface DiffuseRoom {
  seedOffset: number
  rt60: number
  delay: number
  rise: number
  shared: number
}

// Wet-only stereo f32le. A common diffuse field anchors the mono sum.
// No discrete wall taps: a slow attack blends consecutive sung notes.
export function nasheedImpulse({ seedOffset, rt60, delay, rise, shared }: DiffuseRoom) {
  const n = Math.round(rate * (delay + rise + rt60))
  function noise(seed: number) {
    const field = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      const t = i / rate - delay
      const envelope =
        t < 0
          ? 0
          : t < rise
            ? Math.sin(((t / rise) * Math.PI) / 2) ** 2
            : 10 ** ((-3 * (t - rise)) / rt60)
      field[i] = (seed / 2147483648 - 1) * envelope
    }
    return field
  }
  const common = noise(177 + seedOffset)
  const out = Buffer.alloc(n * 8)
  for (const [channel, seed] of [76123, 91573].entries()) {
    const independent = noise(seed + seedOffset)
    const v = new Float64Array(n)
    let energy = 0
    for (let i = 0; i < n; i++) {
      const x = Math.sqrt(shared) * common[i]! + Math.sqrt(1 - shared) * independent[i]!
      v[i] = x
      energy += x * x
    }
    const norm = Math.sqrt(energy)
    for (let i = 0; i < n; i++) out.writeFloatLE(v[i]! / norm, i * 8 + channel * 4)
  }
  return out
}
