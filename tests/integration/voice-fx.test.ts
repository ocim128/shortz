import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { expect, it } from 'vitest'
import { resolveFfmpegBinariesCached } from '../../src/core/ffmpeg/resolve-bin'
import { renderVoiceFx } from '../../src/core/tts/voice-fx'
import { makeScratchDir, removeScratchDir } from '../helpers/env'

it('renders stereo reflections from mono and repeatable partial-intensity texture', async () => {
  const dir = await makeScratchDir('worldizing')
  try {
    const { ffmpegPath } = await resolveFfmpegBinariesCached()
    const source = path.join(dir, 'mono.wav')
    execFileSync(ffmpegPath, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'anoisesrc=r=44100:seed=13:d=1.23:color=pink',
      source
    ])
    const file = path.join(dir, 'room.mp3')
    const [room] = await renderVoiceFx({
      ffmpegPath,
      source,
      outputs: [{ preset: 'stage-ceramah', file }]
    })
    expect(room!.truePeakDbtp).toBeLessThanOrEqual(-1.5)
    expect(Math.abs(room!.integratedLufs + 14)).toBeLessThanOrEqual(0.5)
    const pcm = execFileSync(ffmpegPath, ['-v', 'error', '-i', file, '-f', 'f32le', '-'])
    expect(pcm.length).toBe(48000 * 1.23 * 8)
    let side = 0,
      mid = 0
    for (let i = 0; i < pcm.length; i += 8) {
      const left = pcm.readFloatLE(i),
        right = pcm.readFloatLE(i + 4)
      side += (left - right) ** 2
      mid += (left + right) ** 2
    }
    expect(side / mid).toBeGreaterThan(0.01)
    const render = async (name: string, intensity: number) => {
      const file = path.join(dir, name + '.mp3')
      await renderVoiceFx({
        ffmpegPath,
        source,
        intensity,
        outputs: [{ preset: 'cassette-archive', file }]
      })
      return readFile(file)
    }
    const half = await render('half', 0.5)
    expect(half.equals(await render('repeat', 0.5))).toBe(true)
    expect(half.equals(await render('dry', 0))).toBe(false)
    expect(half.equals(await render('full', 1))).toBe(false)
  } finally {
    await removeScratchDir(dir)
  }
})
