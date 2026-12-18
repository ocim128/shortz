import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { expect, it } from 'vitest'
import { nasheedPresets, renderNasheedFx } from '../../src/core/tts/nasheed-fx'
import { resolveFfmpegBinariesCached } from '../../src/core/ffmpeg/resolve-bin'
import { makeScratchDir, removeScratchDir } from '../helpers/env'
import { runFxCommand } from '../../src/cli/fx'

it.each(nasheedPresets)(
  'masters repeatable mono-compatible %s',
  async (preset) => {
    const dir = await makeScratchDir(preset)
    try {
      const { ffmpegPath } = await resolveFfmpegBinariesCached()
      const source = path.join(dir, 'source.mp3')
      execFileSync(ffmpegPath, [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'anoisesrc=r=44100:seed=13:d=3:color=pink',
        source
      ])
      const original = await readFile(source)
      const file = path.join(dir, 'first.mp3')
      const render = async (output: string) => {
        const m = await renderNasheedFx({ preset, source, output, ffmpegPath })
        expect(m.truePeakDbtp).toBeLessThanOrEqual(-2)
        expect(m.integratedLufs).toBeCloseTo(-18, 0)
        return createHash('sha256')
          .update(await readFile(output))
          .digest('hex')
      }
      expect(await render(file)).toBe(await render(path.join(dir, 'again.mp3')))
      const decode = (f: string) =>
        execFileSync(ffmpegPath, ['-v', 'error', '-i', f, '-f', 'f32le', '-'], {
          maxBuffer: 5000000
        })
      const pcm = decode(file)
      let mid = 0,
        side = 0
      for (let i = 0; i < pcm.length; i += 8) {
        const l = pcm.readFloatLE(i),
          r = pcm.readFloatLE(i + 4)
        mid += (l + r) ** 2
        side += (l - r) ** 2
      }
      expect(mid).toBeGreaterThan(side)
      expect(side / mid).toBeGreaterThan(0.01)
      if (preset === 'nasheed-shimmer-mercy') {
        const loop = path.join(dir, 'loop.mp3')
        expect(
          await runFxCommand([
            source,
            '--preset',
            preset,
            '--duration',
            '2',
            '--intensity',
            '0.6',
            '--loop-sec',
            '5.5',
            '--target-lufs',
            '-19',
            '--out',
            loop
          ])
        ).toBe(0)
        expect(decode(loop).length).toBe(48000 * 5.5 * 8)
        expect(await runFxCommand([source, '--preset', preset, '--out', source])).toBe(1)
        expect(original.equals(await readFile(source))).toBe(true)
      }
    } finally {
      await removeScratchDir(dir)
    }
  },
  60000
)
