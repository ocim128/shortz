import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { it, expect } from 'vitest'
import { runFxCommand } from '../../src/cli/fx'
import { resolveFfmpegBinariesCached } from '../../src/core/ffmpeg/resolve-bin'
import { makeScratchDir, removeScratchDir } from '../helpers/env'

it('uses a mono 32 kHz speaker and stereo 44.1 kHz room without leaking direct sound', async () => {
  const dir = await makeScratchDir('ir-render')
  try {
    const { ffmpegPath } = await resolveFfmpegBinariesCached()
    const speaker = path.join(dir, 'speaker impulse.wav')
    const room = path.join(dir, 'room.wav')
    const source = path.join(dir, 'source.wav')
    const file = path.join(dir, 'out.mp3')
    for (const [wav, signal] of [
      [speaker, "aevalsrc='eq(n,1600)':s=32000:d=0.12"],
      [room, "aevalsrc='eq(n,300)|eq(n,500)':s=44100:d=0.2"],
      [source, 'sine=f=1000:r=48000:d=1']
    ] as const)
      execFileSync(ffmpegPath, ['-v', 'error', '-f', 'lavfi', '-i', signal, wav])
    expect(
      await runFxCommand([
        source,
        '--preset',
        'radio-am',
        '--speaker-ir',
        speaker,
        '--ir',
        room,
        '--out',
        file
      ])
    ).toBe(0)
    const pcm = execFileSync(ffmpegPath, ['-v', 'error', '-i', file, '-f', 'f32le', '-'])
    expect(pcm.length).toBe(48000 * 8)
    // An intentionally delayed cabinet should leave only the quiet air bed for 50 ms.
    let before = 0,
      after = 0,
      side = 0
    for (let i = 0; i < pcm.length; i += 8) {
      const l = pcm.readFloatLE(i),
        r = pcm.readFloatLE(i + 4)
      if (i < 0.04 * pcm.length) before += l * l
      if (i > 0.2 * pcm.length) {
        after += l * l
        side += (l - r) ** 2
      }
    }
    expect(after).toBeGreaterThan(50)
    expect(before).toBeLessThan(after * 0.0001)
    expect(side / after).toBeGreaterThan(0.002)
  } finally {
    await removeScratchDir(dir)
  }
})
