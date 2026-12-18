import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { runFfmpeg } from '../ffmpeg/runner'
import { STITCH_RATE_HZ as rate, parseAudioMetricsLogs } from './postprocess'
import { nasheedImpulse } from './nasheed-ir'
import { validateIntensity } from './voice-fx'

export const nasheedTones = {
  'nasheed-shimmer-mercy': {
    description: 'Harmoni tinggi lembut untuk doa dan rahmat',
    speed: 1.045,
    room: { seedOffset: 622, rt60: 4.05, delay: 0.027, rise: 0.14, shared: 0.16 },
    wet: 0.61,
    lo: 180,
    hi: 6000,
    mid: 3.5,
    side: 0.86,
    tone: 'highpass=f=100,treble=f=1450:g=3.5,acompressor=threshold=-22dB:ratio=2:attack=8:release=240'
  },
  'nasheed-deep-awe': {
    description: 'Ruang gelap dan sub-oktaf halus',
    speed: 0.84,
    room: { seedOffset: 311, rt60: 4.65, delay: 0.039, rise: 0.11, shared: 0.27 },
    wet: 0.49,
    lo: 95,
    hi: 2700,
    mid: 4,
    side: 0.96,
    tone: 'bass=f=180:g=2,lowpass=f=4900,acompressor=threshold=-21dB:ratio=2:attack=16:release=350'
  },
  'nasheed-ethereal-halo': {
    description: 'Humming melayang dengan pantulan stereo luas',
    speed: 0.9,
    room: { seedOffset: 0, rt60: 4.25, delay: 0.028, rise: 0.33, shared: 0.38 },
    wet: 0.745,
    lo: 154,
    hi: 5800,
    mid: 3.8,
    side: 0.83,
    tone: 'equalizer=f=245:t=q:w=1:g=-1.6,treble=f=810:g=6,acompressor=threshold=-23dB:ratio=2.4:attack=6:release=340'
  }
} as const
export type NasheedPreset = keyof typeof nasheedTones
export const nasheedPresets = Object.keys(nasheedTones) as NasheedPreset[]
export function isNasheedPreset(value: string): value is NasheedPreset {
  return Object.hasOwn(nasheedTones, value)
}

const mix = (a: number, b: number) =>
  "amix=inputs=2:duration=first:normalize=0:weights='" + a + ' ' + b + "'"
const speed = (factor: number) =>
  'asetrate=' + Math.round(rate * factor) + ',aresample=48000:filter_size=64'

function graph(preset: NasheedPreset, modern: boolean) {
  const p = nasheedTones[preset]
  const shimmer = preset === 'nasheed-shimmer-mercy'
  // The lower octave supports the direct sound. Upper octaves feed only the room.
  const layer =
    preset === 'nasheed-deep-awe'
      ? ',asplit[a][b];[b]atempo=2,' +
        speed(0.5) +
        ',highpass=f=54,lowpass=f=148,lowpass=f=178[down];[a][down]' +
        mix(1, 0.31) +
        ',asplit[direct][send];'
      : ',asplit=3[direct][a][b];[b]atempo=0.5,' +
        speed(2) +
        ',highpass=f=350,lowpass=f=2350,adelay=185:all=1' +
        (shimmer ? ",volume='0.96-0.31*cos(2*PI*t/32)':eval=frame" : '') +
        '[up];[a][up]' +
        mix(1, shimmer ? 0.57 : 0.29) +
        '[send];'
  return (
    '[0:a]pan=stereo|c0=0.5*c0+0.5*c1|c1=0.5*c0+0.5*c1,highpass=f=55,equalizer=f=470:t=q:w=1.1:g=-2.2,' +
    p.tone +
    layer +
    '[send][1:a]afir=dry=1:wet=1:' +
    (modern ? 'irnorm=-1' : 'gtype=none') +
    ':minp=1024,highpass=f=' +
    p.lo +
    ',lowpass=f=' +
    p.hi +
    '[wet];[direct][wet]' +
    mix(1 - p.wet, p.wet) +
    ',asplit[m][s];[m]pan=mono|c0=0.5*c0+0.5*c1,equalizer=f=390:t=q:w=1.25:g=-' +
    p.mid +
    ',equalizer=f=1760:t=q:w=0.86:g=-5.5,pan=stereo|c0=c0|c1=c0[mm];' +
    '[s]pan=mono|c0=0.5*c0-0.5*c1,highpass=f=150,pan=stereo|c0=c0|c1=-1*c0[ss];[mm][ss]' +
    mix(1, p.side)
  )
}

// Keep the first attack, then repeat the middle followed by the tail/head crossfade.
function loopGraph(n: number, total: number) {
  if (total <= n) return 'atrim=end_sample=' + total
  const fade = Math.min(Math.floor(n / 4), rate * 3)
  return (
    'asplit=3[body][tail][head];[tail]atrim=start_sample=' +
    (n - fade) +
    ',asetpts=PTS-STARTPTS[t];[head]atrim=end_sample=' +
    fade +
    '[h];[t][h]acrossfade=ns=' +
    fade +
    ':c1=qsin:c2=qsin[join];[body]atrim=end_sample=' +
    (n - fade) +
    '[main];[main][join]concat=n=2:v=0:a=1,aloop=loop=-1:start=' +
    fade +
    ':size=' +
    (n - fade) +
    ',atrim=end_sample=' +
    total +
    ',asetpts=N/SR/TB'
  )
}

const meter = 'ebur128=peak=true:framelog=verbose'
function measure(log: string) {
  const { integratedLufs } = parseAudioMetricsLogs(log, '')
  const truePeakDbtp = Number(/True peak:\s*Peak:\s*(-?[\d.]+) dBFS/.exec(log)?.[1])
  if (integratedLufs === null || integratedLufs <= -70 || !Number.isFinite(truePeakDbtp))
    throw new Error('Cannot measure nasheed audio. Check duration or silence.')
  return { integratedLufs, truePeakDbtp }
}

export interface NasheedFxInput {
  ffmpegPath: string
  source: string
  output: string
  preset: NasheedPreset
  intensity?: number
  start?: number
  duration?: number
  targetLufs?: number
  loopSec?: number
  signal?: AbortSignal
}

export async function renderNasheedFx(input: NasheedFxInput) {
  const {
    source,
    output,
    preset,
    ffmpegPath,
    start = 0,
    duration,
    loopSec,
    targetLufs = -18,
    signal
  } = input
  const intensity = validateIntensity(input.intensity ?? 1)
  if (!isNasheedPreset(preset) || !output.match(/\.mp3$/i))
    throw new Error('Expected a nasheed preset and MP3 output')
  if (
    !Number.isFinite(start) ||
    start < 0 ||
    [duration, loopSec].some((x) => x !== undefined && (!Number.isFinite(x) || x < 0.4))
  )
    throw new Error('Expected start >= 0 and duration/loop >= 0.4 seconds')
  if (!Number.isFinite(targetLufs) || targetLufs < -60 || targetLufs > -5)
    throw new Error('--target-lufs must be between -60 and -5')
  const pcm = ['-f', 'f32le', '-ar', String(rate), '-ac', '2']
  async function run(args: string[]) {
    signal?.throwIfAborted()
    const result = await runFfmpeg({
      ffmpegPath,
      args: ['-hide_banner', '-y', '-filter_threads', '1', '-filter_complex_threads', '1', ...args],
      durationSec: 0,
      signal,
      stderrTailLines: 120
    })
    signal?.throwIfAborted()
    const log = result.stderrTail.join('\n')
    if (result.code !== 0 || result.stalled) throw new Error(log || 'Nasheed FX failed')
    return log
  }
  const dir = await fs.mkdtemp(path.join(path.dirname(output), '.shortz-nasheed-'))
  const dry = path.join(dir, 'dry.raw'),
    wet = path.join(dir, 'wet.raw'),
    ir = path.join(dir, 'ir.raw'),
    bed = path.join(dir, 'bed.raw'),
    candidate = path.join(dir, 'candidate.mp3')
  try {
    const p = nasheedTones[preset]
    const dryLog = await run([
      ...(start ? ['-ss', String(start)] : []),
      ...(duration ? ['-t', String(duration)] : []),
      '-i',
      source,
      '-map',
      '0:a:0',
      '-af',
      'aresample=48000:filter_size=64,aformat=sample_fmts=fltp:channel_layouts=stereo,' +
        speed(intensity === 0 ? 1 : p.speed) +
        ',' +
        meter,
      ...pcm,
      dry
    ])
    const n = (await fs.stat(dry)).size / 8
    if (n < 0.4 * rate) throw new Error('Need at least 400 ms after playback speed adjustment')
    let track = dry
    if (intensity > 0) {
      const modern = (
        await promisify(execFile)(ffmpegPath, ['-hide_banner', '-h', 'filter=afir'], {
          windowsHide: true,
          signal
        })
      ).stdout.includes('irnorm')
      await fs.writeFile(ir, nasheedImpulse(p.room))
      const wetLog = await run([
        ...pcm,
        '-i',
        dry,
        ...pcm,
        '-i',
        ir,
        '-filter_complex',
        graph(preset, modern) + ',' + meter,
        ...pcm,
        wet
      ])
      track = wet
      if (intensity < 1) {
        const match = measure(wetLog).integratedLufs - measure(dryLog).integratedLufs
        track = path.join(dir, 'blend.raw')
        await run([
          ...pcm,
          '-i',
          dry,
          ...pcm,
          '-i',
          wet,
          '-filter_complex',
          '[0:a]volume=' + match + 'dB[d];[d][1:a]' + mix(1 - intensity, intensity),
          ...pcm,
          track
        ])
      }
    }
    const total = loopSec === undefined ? n : Math.round(loopSec * rate)
    const log = await run([
      ...pcm,
      '-i',
      track,
      '-filter_complex',
      loopGraph(n, total) + ',' + meter,
      ...pcm,
      bed
    ])
    let gain = targetLufs - measure(log).integratedLufs,
      ceiling = -2.55
    for (let attempt = 0; attempt < 8; attempt++) {
      const master =
        'volume=' +
        gain +
        'dB,alimiter=limit=' +
        10 ** (ceiling / 20) +
        ':level=0:latency=1:attack=5:release=70,atrim=end_sample=' +
        total
      await run([
        ...pcm,
        '-i',
        bed,
        '-af',
        master,
        '-map_metadata',
        '-1',
        '-fflags',
        '+bitexact',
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
      if (Number(/Number of samples:\s*(\d+)/.exec(check)?.[1]) !== total)
        throw new Error('Nasheed sample count changed')
      const metrics = measure(check)
      const delta = targetLufs - metrics.integratedLufs
      if (Math.abs(delta) < (attempt < 6 ? 0.051 : 0.15) && metrics.truePeakDbtp <= -2.1) {
        await fs.link(candidate, output)
        return { preset, ...metrics }
      }
      gain += delta * (attempt ? 0.65 : 1)
      if (metrics.truePeakDbtp > -2.1) ceiling -= metrics.truePeakDbtp + 2.35
    }
    throw new Error('Cannot reach target LUFS within nasheed true peak limit')
  } finally {
    await fs.rm(dir, { recursive: true, force: true })
  }
}
