import fs from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import type { ImpulseResponse } from './impulse-response'
import { runFfmpeg } from '../ffmpeg/runner'
import { parseAudioMetricsLogs, STITCH_RATE_HZ as rate } from './postprocess'

interface Room {
  rt60: number
  wet: number
}

interface Tone {
  description: string
  filters: string
  room?: Room
  texture?: string
  device?: { drive: string; air: string }
}

// Fixed seeds keep both the noise floor and sparse stylus ticks reproducible.
const noise = 'anoisesrc=r=48000:seed=1987'
const world = {
  'radio-am': {
    description: 'Radio transistor, kabinet kecil dan desis AM',
    filters:
      'highpass=f=320,highpass=f=320,equalizer=f=860:w=2.1:g=8,equalizer=f=1360:w=3:g=3,' +
      'lowpass=f=3600,lowpass=f=3600',
    device: {
      drive:
        'acompressor=threshold=-24dB:ratio=3:attack=4:release=105:makeup=2.4,asoftclip=type=tanh:param=2',
      air: noise + ',highpass=f=1050,lowpass=f=4100,volume=0.0025'
    },
    room: { rt60: 0.32, wet: 0.19 }
  },
  'stage-ceramah': {
    description: 'Horn PA, aula lebar dan pantulan dinding jauh',
    filters:
      'highpass=f=125,highpass=f=120,equalizer=f=420:w=1:g=-4,' +
      'equalizer=f=1650:w=1.1:g=6,equalizer=f=2750:w=2:g=3,lowpass=f=8500',
    device: {
      drive:
        'acompressor=threshold=-21dB:ratio=2.6:attack=8:release=125,asoftclip=type=tanh:param=1.5',
      air: noise + ',highpass=f=95,lowpass=f=2300,volume=0.0018'
    },
    room: { rt60: 1.15, wet: 0.33 }
  },
  'cassette-archive': {
    description: 'Kaset tua, bass tebal, putaran pita dan desis tipis',
    filters:
      'highpass=f=42,equalizer=f=115:w=1.25:g=5,treble=f=3300:g=-4,' +
      'volume=7dB,asoftclip=type=tanh:param=1.75,lowpass=f=6900,lowpass=f=7000,' +
      // Prime both delay lines with silence. Some FFmpeg builds emit
      // non-repeatable samples at startup. Discard exactly the preroll.
      'adelay=4800S:all=1,vibrato=f=0.63:d=0.24,vibrato=f=6.7:d=0.022,' +
      'atrim=start_sample=4800,asetpts=PTS-STARTPTS',
    texture: noise + ',highpass=f=3300,lowpass=f=11500,volume=0.002'
  },
  'gramophone-vinyl': {
    description: 'Corong kayu, resonansi hangat dan letupan jarum',
    filters:
      'highpass=f=195,equalizer=f=395:w=1.8:g=7,equalizer=f=950:w=1:g=-3,' +
      'equalizer=f=1820:w=2.5:g=4,volume=5dB,asoftclip=type=atan:param=2,' +
      'lowpass=f=4850,lowpass=f=4850,stereotools=slev=0.48',
    texture:
      noise +
      ",aeval='if(gt(abs(val(0)),0.9996),val(0)*0.095,val(0)*0.001)',highpass=f=500,lowpass=f=6800"
  },
  'majlis-room': {
    description: 'Ruang kayu dekat, pantulan hangat dan pendek',
    filters:
      'highpass=f=78,equalizer=f=240:w=1.1:g=4,equalizer=f=750:w=1:g=-2.5,' +
      'treble=f=4400:g=-3,lowpass=f=9800',
    room: { rt60: 0.66, wet: 0.23 }
  },
  'phone-intercom': {
    description: 'Interkom sempit, transmisi padat dan sedikit kasar',
    filters:
      'highpass=f=380,highpass=f=380,highpass=f=380,' +
      'equalizer=f=720:w=1:g=-5,equalizer=f=2350:w=1.5:g=8,' +
      'acrusher=bits=9:mix=0.4,lowpass=f=3100,lowpass=f=3100,lowpass=f=3100',
    device: {
      drive:
        'acompressor=threshold=-30dB:ratio=9:attack=1:release=55:makeup=7,asoftclip=type=tanh:param=2.5',
      air: noise + ',highpass=f=450,lowpass=f=3100,volume=0.0016'
    },
    room: { rt60: 0.24, wet: 0.16 }
  }
} satisfies Record<string, Tone>

export const worldPresets = Object.keys(world) as (keyof typeof world)[]

export const tones = {
  ...world,
  'clean-broadcast': {
    description: 'Jernih dan netral, acuan A/B',
    filters:
      'highpass=f=85,equalizer=f=140:w=1.2:g=1,equalizer=f=450:w=1.5:g=-1,equalizer=f=3200:w=1.2:g=1'
  },
  'intimate-studio': {
    description: 'Mikrofon dekat, hangat dengan artikulasi lembut',
    filters:
      'highpass=f=68,equalizer=f=125:w=1:g=2.5,equalizer=f=420:w=1.4:g=-2,' +
      'deesser=i=0.16:m=0.25:f=0.55,equalizer=f=3200:w=1:g=1.2,' +
      'acompressor=threshold=-18dB:ratio=2:attack=22:release=190:knee=5',
    room: { rt60: 0.15, wet: 0.05 }
  },
  'wise-sage': {
    description: 'Bariton hangat, tenang dan berwibawa',
    filters:
      'highpass=f=58,bass=f=110:g=2.8,equalizer=f=350:w=1.3:g=-1,' +
      'asoftclip=type=tanh:param=0.85,lowpass=f=11000'
  },
  'warm-tape': {
    description: 'Pita analog, mid sedikit maju dan ruang tipis',
    filters:
      'highpass=f=72,bass=f=165:g=2,equalizer=f=1450:w=0.85:g=1.4,' +
      'acompressor=threshold=-19dB:ratio=2.8:attack=9:release=115:knee=6,' +
      'volume=3dB,asoftclip=type=tanh:param=1.3,treble=f=7200:g=-2.5',
    room: { rt60: 0.12, wet: 0.03 }
  },
  'stage-intimate': {
    description: 'Panggung kayu, pantulan awal dan ekor hangat',
    filters: 'highpass=f=80,bass=f=150:g=1.5,equalizer=f=380:w=1:g=-2,equalizer=f=2800:w=1:g=1.6',
    room: { rt60: 0.48, wet: 0.12 }
  },
  'vintage-radio': {
    description: 'Radio tabung, padat dan dramatis',
    filters:
      'highpass=f=180,equalizer=f=270:w=1:g=2,equalizer=f=2350:w=1:g=2,' +
      'acompressor=threshold=-21dB:ratio=4:attack=5:release=85:knee=5,' +
      'volume=5dB,asoftclip=type=atan:param=1.6,lowpass=f=5800'
  }
} satisfies Record<string, Tone>

export type FxPreset = keyof typeof tones
export const fxPresets = Object.keys(tones) as FxPreset[]

export function parseFxPreset(value: string): FxPreset {
  if (!Object.hasOwn(tones, value))
    throw new Error(`Unknown FX preset: ${value}. Choose ${fxPresets.join(', ')}`)
  return value as FxPreset
}

// Wet-only, unit-energy IR: signed wall reflections followed by seeded
// diffuse noise. At RT60 the amplitude envelope has fallen by 60 dB.
export function roomImpulse(rt60: number, right = false): Buffer {
  const ir = new Float32Array(Math.round(rate * rt60))
  const scale = rt60 / 0.48
  for (const [ms, gain] of [
    [13, 0.52],
    [21, -0.37],
    [28, 0.31],
    [36, 0.24],
    [43, -0.19]
  ] as const) {
    const delay = ms * scale + (right ? (ms % 5) - 1.3 : 0)
    ir[Math.round((delay * rate) / 1000)] = gain
  }
  // One discrete rear wall reflection precedes the late field of the PA.
  if (rt60 > 1) ir[Math.round(rate * (right ? 0.124 : 0.112))] = 0.48
  let seed = right ? 91573 : 76123
  const start = Math.round(Math.min(0.04 * scale, 0.056) * rate)
  for (let i = start; i < ir.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    ir[i] =
      ir[i]! +
      (((seed / 2147483648 - 1) * 0.035) / Math.sqrt(scale)) *
        10 ** ((-3 * (i - start)) / ir.length)
  }
  const norm = Math.sqrt(ir.reduce((sum, x) => sum + x * x, 0))
  return Buffer.from(ir.map((x) => x / norm).buffer)
}

function stereoImpulse(rt60: number) {
  const left = roomImpulse(rt60)
  const right = roomImpulse(rt60, true)
  const out = Buffer.alloc(left.length * 2)
  for (let i = 0; i < left.length; i += 4) {
    out.writeFloatLE(left.readFloatLE(i), i * 2)
    out.writeFloatLE(right.readFloatLE(i), i * 2 + 4)
  }
  return out
}

export interface FxImpulses {
  roomIr?: ImpulseResponse
  speakerIr?: ImpulseResponse
}

export function toneGraph(
  preset: FxPreset,
  driveDb = 0,
  modernAfir = true,
  custom: FxImpulses = {}
): string {
  const { filters, room, device }: Tone = tones[preset]
  const { roomIr, speakerIr } = custom
  const norm = modernAfir ? 'irnorm=1' : 'gtype=peak'
  const stereo = 'aresample=48000,aformat=channel_layouts=stereo'
  let dry = `[0:a]aformat=sample_fmts=fltp,volume=${driveDb}dB,`
  if (device) {
    dry += 'pan=mono|c0=0.5*c0+0.5*c1,' + device.drive + ',pan=stereo|c0=c0|c1=c0'
    // afir "dry" is input gain, not a parallel bypass. Setting it to zero
    // mutes the convolution. No direct path around the speaker is mixed.
    dry += speakerIr
      ? `[amp];[2:a]${stereo}[cab];[amp][cab]afir=dry=1:wet=1:${norm}:minp=256,volume=${speakerIr.gain}`
      : ',' + filters
    dry += `[device];${device.air},aformat=channel_layouts=stereo[air];[device][air]amix=inputs=2:duration=first:normalize=0`
  } else dry += filters
  if (!room) return dry
  const convolution = roomIr
    ? `[1:a]${stereo}[space];[send][space]afir=${norm}:minp=256,volume=${roomIr.gain}`
    : `[send][1:a]afir=${modernAfir ? 'irnorm=-1' : 'gtype=none'}:minp=256`
  return (
    dry +
    `,asplit[direct][send];${convolution},` +
    'highpass=f=140,lowpass=f=3500[wet];' +
    `[direct][wet]amix=inputs=2:duration=first:normalize=0:weights='${1 - room.wet} ${room.wet}'`
  )
}

export interface FxMeasurement {
  preset: FxPreset
  integratedLufs: number
  truePeakDbtp: number
}

const meter = 'ebur128=peak=true:framelog=verbose'

function measure(log: string) {
  const { integratedLufs } = parseAudioMetricsLogs(log, '')
  const truePeakDbtp = Number(/True peak:\s*Peak:\s*(-?[\d.]+) dBFS/.exec(log)?.[1])
  if (integratedLufs === null || integratedLufs <= -70 || !Number.isFinite(truePeakDbtp))
    throw new Error('Cannot measure audio. Check for silence or a clip shorter than 400 ms.')
  return { integratedLufs, truePeakDbtp }
}

export function validateIntensity(value: number) {
  if (!Number.isFinite(value) || value < 0 || value > 1)
    throw new Error('--intensity must be between 0 and 1')
  return value
}

// Mix at equal integrated levels so a narrow passband does not disappear
// behind the original. The texture references the same -14 LUFS signal.
function blendGraph(texture: string | undefined, intensity: number, dryDb: number, wetDb: number) {
  const wet = `[0:a]volume=${wetDb}dB`
  let graph = texture
    ? `${wet}[medium];${texture},aformat=channel_layouts=stereo[bed];[medium][bed]amix=inputs=2:duration=first:normalize=0`
    : wet
  if (intensity < 1)
    graph += `[effect];[1:a]volume=${dryDb}dB[original];[original][effect]amix=inputs=2:duration=first:normalize=0:weights='${1 - intensity} ${intensity}'`
  return graph
}

export async function renderVoiceFx(
  input: FxImpulses & {
    ffmpegPath: string
    source: string
    outputs: { preset: FxPreset; file: string }[]
    start?: number
    duration?: number
    intensity?: number
    stereo?: boolean
    signal?: AbortSignal
  }
): Promise<FxMeasurement[]> {
  const intensity = validateIntensity(input.intensity ?? 1)
  const channels =
    input.stereo || input.roomIr || input.outputs.some(({ preset }) => Object.hasOwn(world, preset))
      ? 2
      : 1
  const pcm = ['-f', 'f32le', '-ar', String(rate), '-ac', String(channels)]
  const run = async (args: string[]) => {
    input.signal?.throwIfAborted()
    const result = await runFfmpeg({
      ffmpegPath: input.ffmpegPath,
      args: ['-hide_banner', '-filter_complex_threads', '1', ...args],
      durationSec: 0,
      signal: input.signal,
      stderrTailLines: 120
    })
    input.signal?.throwIfAborted()
    const log = result.stderrTail.join('\n')
    if (result.code !== 0 || result.stalled) throw new Error(log || 'FFmpeg FX failed')
    return log
  }
  const dir = await fs.mkdtemp(path.join(path.dirname(input.outputs[0]!.file), '.shortz-fx-'))
  const source = path.join(dir, 'source.raw')
  const published: string[] = []
  try {
    const decoded = await run([
      ...(input.start ? ['-ss', String(input.start)] : []),
      ...(input.duration ? ['-t', String(input.duration)] : []),
      '-i',
      input.source,
      '-map',
      '0:a:0',
      '-af',
      `aformat=sample_rates=48000:channel_layouts=${channels === 2 ? 'stereo' : 'mono'},${meter}`,
      ...pcm,
      source
    ])
    const samples = (await fs.stat(source)).size / (4 * channels)
    if (samples < rate * 0.4)
      throw new Error('Need at least 400 ms of audio in the selected interval')
    const results: FxMeasurement[] = []
    const dryDb = -14 - measure(decoded).integratedLufs
    // Newer afir accepts the deprecated gtype flag but still L1-normalizes
    // dense IRs. Probe once so both native and bundled FFmpeg use unit energy.
    const needsIr = intensity > 0 && input.outputs.some(({ preset }) => 'room' in tones[preset])
    const modernAfir =
      needsIr &&
      (
        await promisify(execFile)(input.ffmpegPath, ['-hide_banner', '-h', 'filter=afir'], {
          windowsHide: true,
          signal: input.signal
        })
      ).stdout.includes('irnorm')
    for (const { preset, file } of input.outputs) {
      const { room, texture, device }: Tone = tones[preset]
      const roomIr = room ? input.roomIr : undefined
      const speakerIr = device ? input.speakerIr : undefined
      const ir = path.join(dir, 'ir.raw')
      let tone = source
      let gain = dryDb
      if (intensity > 0) {
        if (room && !roomIr)
          await fs.writeFile(ir, channels === 2 ? stereoImpulse(room.rt60) : roomImpulse(room.rt60))
        tone = path.join(dir, 'tone.raw')
        const log = await run([
          '-y',
          ...pcm,
          '-i',
          source,
          ...(roomIr ? ['-i', roomIr.file] : room ? [...pcm, '-i', ir] : []),
          ...(speakerIr ? ['-i', speakerIr.file] : []),
          '-filter_complex',
          toneGraph(preset, Object.hasOwn(world, preset) ? dryDb - 4 : 0, modernAfir, {
            roomIr,
            speakerIr
          }) +
            ',' +
            meter,
          ...pcm,
          tone
        ])
        gain = -14 - measure(log).integratedLufs
        if (texture || intensity < 1) {
          const blend = path.join(dir, 'blend.raw')
          const mixed = await run([
            '-y',
            ...pcm,
            '-i',
            tone,
            ...(intensity < 1 ? [...pcm, '-i', source] : []),
            '-filter_complex',
            blendGraph(texture, intensity, dryDb, gain) + ',' + meter,
            ...pcm,
            blend
          ])
          tone = blend
          gain = -14 - measure(mixed).integratedLufs
        }
      }
      const candidate = path.join(dir, preset + '.mp3')
      let ceiling = -2.3
      // Measure the decoded MP3, including codec overshoot. Always retry
      // from float PCM, never cascade lossy encodes or change the timebase.
      for (let attempt = 0; attempt < 8; attempt++) {
        const master = `volume=${gain}dB,alimiter=limit=${10 ** (ceiling / 20)}:level=0:latency=1:attack=5:release=25,atrim=end_sample=${samples}`
        await run([
          '-y',
          ...pcm,
          '-i',
          tone,
          '-af',
          master,
          '-c:a',
          'libmp3lame',
          '-b:a',
          '192k',
          candidate
        ])
        const check = await run([
          '-i',
          candidate,
          '-af',
          'astats=measure_perchannel=none:measure_overall=Number_of_samples,' + meter,
          '-f',
          'null',
          '-'
        ])
        if (Number(/Number of samples:\s*(\d+)/.exec(check)?.[1]) !== samples)
          throw new Error(`${preset}: decoded sample count changed`)
        const metrics = measure(check)
        const delta = -14 - metrics.integratedLufs
        if (Math.abs(delta) < (attempt < 5 ? 0.15 : 0.35) && metrics.truePeakDbtp <= -1.6) {
          await fs.link(candidate, file)
          published.push(file)
          results.push({ preset, ...metrics })
          break
        }
        if (attempt === 7)
          throw new Error(
            `${preset}: outside target (${metrics.integratedLufs} LUFS, ${metrics.truePeakDbtp} dBTP)`
          )
        gain += delta * 1.25
        if (metrics.truePeakDbtp > -1.6) ceiling -= metrics.truePeakDbtp + 2
      }
    }
    return results
  } catch (error) {
    for (const file of published) await fs.unlink(file).catch(() => undefined)
    throw error
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
}
