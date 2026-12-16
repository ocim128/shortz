import fs from 'node:fs/promises'
import path from 'node:path'

export interface ImpulseResponse {
  file: string
  gain: number
}

// Inspect local WAV chunks before launching any FFmpeg process. Accept PCM,
// IEEE float and their extensible variants, including files with metadata.
export async function readImpulse(
  file: string,
  flag: '--ir' | '--speaker-ir'
): Promise<ImpulseResponse> {
  const fail = (reason: string): never => {
    throw new Error(`${flag}: ${reason} (${file})`)
  }
  if (path.extname(file).toLowerCase() !== '.wav') fail('expected a .wav file')
  const stat = await fs.stat(file).catch(() => undefined)
  if (!stat?.isFile()) return fail('file not found')
  if (stat.size > 128 * 1024 * 1024) fail('IR exceeds 128 MiB')
  const wav = await fs.readFile(file)
  const tag = (at: number) => wav.toString('ascii', at, at + 4)
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE' || wav.readUInt32LE(4) + 8 !== wav.length)
    fail('invalid or truncated WAV')
  let fmt: Buffer | undefined, data: Buffer | undefined
  for (let i = 12; i + 8 <= wav.length;) {
    const size = wav.readUInt32LE(i + 4)
    const end = i + 8 + size
    if (end > wav.length) fail('truncated WAV chunk')
    if (tag(i) === 'fmt ') fmt = wav.subarray(i + 8, end)
    if (tag(i) === 'data') data = wav.subarray(i + 8, end)
    i = end + (size % 2)
  }
  if (!fmt || fmt.length < 16 || !data?.length) return fail('missing WAV format or samples')
  const format = fmt.readUInt16LE(0)
  const codec = format === 65534 && fmt.length >= 40 ? fmt.readUInt32LE(24) : format
  const channels = fmt.readUInt16LE(2)
  const rate = fmt.readUInt32LE(4)
  const bytes = fmt.readUInt16LE(14) / 8
  const frame = bytes * channels
  if (
    !((codec === 1 && [1, 2, 3, 4].includes(bytes)) || (codec === 3 && [4, 8].includes(bytes))) ||
    ![1, 2].includes(channels) ||
    !rate ||
    fmt.readUInt16LE(12) !== frame ||
    data.length % frame
  )
    fail('expected mono/stereo PCM or float WAV')
  if (data.length / frame > rate * 30) fail('maximum IR duration is 30 seconds')
  // irnorm=1 divides by the absolute sum. Restore approximate unit energy
  // after convolution so dense field recordings remain audible in the mix.
  let gain = 0
  for (let c = 0; c < channels; c++) {
    let sum = 0,
      energy = 0
    for (let i = c * bytes; i < data.length; i += frame) {
      const x =
        codec === 3
          ? bytes === 4
            ? data.readFloatLE(i)
            : data.readDoubleLE(i)
          : bytes === 1
            ? data[i]! - 128
            : data.readIntLE(i, bytes)
      sum += Math.abs(x)
      energy += x * x
    }
    if (!Number.isFinite(energy) || energy === 0) fail('silent or invalid IR channel')
    gain = Math.max(gain, sum / Math.sqrt(energy))
  }
  return { file: path.resolve(file), gain }
}
