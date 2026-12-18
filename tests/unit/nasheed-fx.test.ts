import { expect, it } from 'vitest'
import { isNasheedPreset, nasheedPresets, nasheedTones } from '../../src/core/tts/nasheed-fx'
import { nasheedImpulse } from '../../src/core/tts/nasheed-ir'
import { fxPresets, parseFxPreset } from '../../src/core/tts/voice-fx'

it('keeps the three music presets outside TTS', () => {
  expect(nasheedPresets).toEqual([
    'nasheed-shimmer-mercy',
    'nasheed-deep-awe',
    'nasheed-ethereal-halo'
  ])
  for (const p of nasheedPresets) expect(() => parseFxPreset(p)).toThrow()
  for (const p of [...fxPresets, 'constructor', 'nasheed-unknown'])
    expect(isNasheedPreset(p)).toBe(false)
})
it('normalizes seeded diffuse reflections per channel', () => {
  const room = nasheedTones['nasheed-shimmer-mercy'].room
  const ir = nasheedImpulse(room)
  expect(ir.equals(nasheedImpulse(room))).toBe(true)
  for (const start of [0, 4]) {
    let energy = 0
    for (let i = start; i < ir.length; i += 8) energy += ir.readFloatLE(i) ** 2
    expect(energy).toBeCloseTo(1, 6)
  }
})
