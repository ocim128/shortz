import { describe, expect, it } from 'vitest'
import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import { readImpulse } from '../../src/core/tts/impulse-response'
import { makeScratchDir, removeScratchDir } from '../helpers/env'
import {
  fxPresets,
  parseFxPreset,
  roomImpulse,
  toneGraph,
  validateIntensity,
  worldPresets,
  tones
} from '../../src/core/tts/voice-fx'

describe('voice tone presets', () => {
  it.each(['radio-am', 'stage-ceramah', 'phone-intercom'] as const)(
    'routes %s through the device, air and stereo space in order',
    (preset) => {
      const response = { file: 'custom.wav', gain: 2 }
      const graph = toneGraph(preset, 0, true, { speakerIr: response, roomIr: response })
      let offset = 0
      for (const token of [
        'pan=mono|c0=0.5*c0+0.5*c1',
        'acompressor',
        'asoftclip=type=tanh',
        '[2:a]aresample=48000',
        '[amp][cab]afir=dry=1:wet=1:irnorm=1',
        'anoisesrc',
        '[device][air]amix',
        'asplit[direct][send]',
        '[1:a]aresample=48000',
        '[send][space]afir=irnorm=1',
        'lowpass=f=3500',
        '[direct][wet]amix'
      ]) {
        const at = graph.indexOf(token, offset)
        expect(at, token).toBeGreaterThanOrEqual(offset)
        offset = at + token.length
      }
      expect(graph).not.toContain(tones[preset].filters)
      const native = toneGraph(preset)
      expect(native.indexOf(tones[preset].filters)).toBeGreaterThan(native.indexOf('asoftclip'))
      expect(native.indexOf('anoisesrc')).toBeGreaterThan(native.indexOf(tones[preset].filters))
      expect(native.indexOf('afir=')).toBeGreaterThan(native.indexOf('anoisesrc'))
    }
  )

  it.each(['--ir', '--speaker-ir'] as const)('checks %s before rendering', async (flag) => {
    const dir = await makeScratchDir('ir-validation')
    try {
      const file = path.join(dir, 'response.wav')
      await expect(readImpulse(file + '.mp3', flag)).rejects.toThrow(flag)
      await expect(readImpulse(file, flag)).rejects.toThrow('not found')
      await writeFile(file, 'RIFF')
      await expect(readImpulse(file, flag)).rejects.toThrow('invalid')
      const wav = Buffer.from(
        '524946462600000057415645666d7420100000000100010044ac0000885801000200100064617461020000000000',
        'hex'
      )
      await writeFile(file, wav)
      await expect(readImpulse(file, flag)).rejects.toThrow('silent')
      wav.writeInt16LE(16000, 44)
      await writeFile(file, wav)
      await expect(readImpulse(file, flag)).resolves.toMatchObject({ gain: 1 })
    } finally {
      await removeScratchDir(dir)
    }
  })
  it('auditions six media while accepting the older voice names', () => {
    expect(worldPresets).toEqual([
      'radio-am',
      'stage-ceramah',
      'cassette-archive',
      'gramophone-vinyl',
      'majlis-room',
      'phone-intercom'
    ])
    expect(fxPresets).toHaveLength(12)
    for (const name of fxPresets) expect(parseFxPreset(name)).toBe(name)
    for (const name of ['', 'constructor', '__proto__', 'wise-sage,volume=2']) {
      expect(() => parseFxPreset(name)).toThrow('Unknown FX preset')
    }
  })

  it('accepts a finite dry/wet fraction including both endpoints', () => {
    for (const v of [0, 0.42, 1]) expect(validateIntensity(v)).toBe(v)
    for (const v of [-0.1, 1.01, Infinity, NaN])
      expect(() => validateIntensity(v)).toThrow('--intensity')
  })

  it('disables automatic IR normalization on old and new FFmpeg', () => {
    expect(toneGraph('stage-ceramah')).toContain('afir=irnorm=-1')
    expect(toneGraph('stage-ceramah', 0, false)).toContain('afir=gtype=none')
    expect(roomImpulse(1.15).equals(roomImpulse(1.15, true))).toBe(false)
    expect(toneGraph('cassette-archive')).toContain('vibrato=f=0.63')
    expect(toneGraph('radio-am')).toContain('highpass=f=320')
  })

  it('keeps the direct timeline and filters only the wet return at 3.5 kHz', () => {
    for (const name of fxPresets) {
      const graph = toneGraph(name)
      expect(graph).not.toMatch(/aecho|atempo|asetrate/)
      if (graph.includes('adelay')) {
        expect(graph).toContain('adelay=4800S:all=1')
        expect(graph).toContain('atrim=start_sample=4800')
      }
      if ('room' in tones[name]) {
        expect(graph).toContain('[send][1:a]afir=')
        expect(graph).toContain('lowpass=f=3500[wet]')
        expect(graph).toContain('amix=inputs=2:duration=first')
      } else {
        expect(graph).not.toContain('afir')
      }
    }
    expect(toneGraph('wise-sage')).toContain('asoftclip')
    expect(toneGraph('intimate-studio')).toContain('deesser')
    expect(toneGraph('vintage-radio')).toContain('lowpass=f=5800')
  })

  it('generates repeatable unit-energy reflections without a direct impulse', () => {
    const { rt60 } = tones['stage-intimate'].room
    const bytes = roomImpulse(rt60)
    expect(bytes.equals(roomImpulse(rt60))).toBe(true)
    const ir = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4)
    expect(ir.length).toBe(23040)
    expect(ir.findIndex((v) => v !== 0)).toBe(624)
    expect(ir.reduce((sum, x) => sum + x * x, 0)).toBeCloseTo(1, 6)
  })
})
