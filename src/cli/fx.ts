import fs from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { resolveFfmpegBinariesCached } from '../core/ffmpeg/resolve-bin'
import { readImpulse } from '../core/tts/impulse-response'
import {
  fxPresets,
  parseFxPreset,
  renderVoiceFx,
  tones,
  validateIntensity,
  worldPresets
} from '../core/tts/voice-fx'

const usage = `Usage:
  shortz fx <input.mp3|wav> --preset <name> --out <output.mp3>
  shortz fx <input.mp3|wav> --audition-all [--out tmp/fx-audition-worldize-v2]
  --ir <room.wav>         Replace room reflections on presets with a room
  --speaker-ir <cab.wav>  Replace radio, PA or intercom speaker response
  Optional --start <seconds> --duration <seconds> (default full file, 20s for auditions)
  --intensity <0..1>  Dry to full effect (default 1). Loudness matching always applies.
  Local stereo 48 kHz MP3. Existing files are never replaced.
  Audition renders the first six presets.
${fxPresets.map((p) => p + '  ' + tones[p].description).join('\n')}
`

export async function runFxCommand(args: string[]): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        preset: { type: 'string' },
        out: { type: 'string', short: 'o' },
        'audition-all': { type: 'boolean' },
        start: { type: 'string' },
        duration: { type: 'string' },
        intensity: { type: 'string' },
        ir: { type: 'string' },
        'speaker-ir': { type: 'string' },
        help: { type: 'boolean', short: 'h' }
      }
    })
    if (values.help || !args.length) {
      process.stdout.write(usage)
      return 0
    }
    const all = values['audition-all'] ?? false
    const source = positionals[0]
    if (
      positionals.length !== 1 ||
      !source ||
      !/\.(wav|mp3)$/i.test(source) ||
      all === (values.preset !== undefined)
    )
      throw new Error(usage)
    const start = Number(values.start ?? 0)
    const duration =
      values.duration === undefined ? (all ? 20 : undefined) : Number(values.duration)
    if (
      !Number.isFinite(start) ||
      start < 0 ||
      values.start?.trim() === '' ||
      (duration !== undefined && (!Number.isFinite(duration) || duration <= 0))
    )
      throw new Error('Expected --start >= 0 and --duration > 0 in seconds')
    const intensity = validateIntensity(
      values.intensity?.trim() === '' ? NaN : Number(values.intensity ?? 1)
    )
    const presets = all ? worldPresets : [parseFxPreset(values.preset!)]
    if (!all && !values.out?.match(/\.mp3$/i)) throw new Error('--out must be an MP3 path')
    const roomIr = values.ir === undefined ? undefined : await readImpulse(values.ir, '--ir')
    const speakerIr =
      values['speaker-ir'] === undefined
        ? undefined
        : await readImpulse(values['speaker-ir'], '--speaker-ir')
    if (roomIr && !presets.some((p) => 'room' in tones[p]))
      throw new Error('--ir requires a room preset')
    if (speakerIr && !presets.some((p) => 'device' in tones[p]))
      throw new Error('--speaker-ir requires radio-am, stage-ceramah or phone-intercom')
    const dest = path.resolve(values.out ?? 'tmp/fx-audition-worldize-v2')
    const dir = all ? dest : path.dirname(dest)
    const outputs = presets.map((preset) => ({
      preset,
      file: all ? path.join(dir, preset + '.mp3') : dest
    }))
    const index = path.join(dir, 'audition-index.txt')
    await fs.access(source)
    await fs.mkdir(dir, { recursive: true })
    for (const file of [...outputs.map((o) => o.file), ...(all ? [index] : [])]) {
      const exists = await fs.lstat(file).catch((e: NodeJS.ErrnoException) => {
        if (e.code !== 'ENOENT') throw e
      })
      if (exists) throw new Error('Output already exists: ' + file)
    }
    const { ffmpegPath } = await resolveFfmpegBinariesCached()
    const results = await renderVoiceFx({
      ffmpegPath,
      source: path.resolve(source),
      outputs,
      stereo: true,
      roomIr,
      speakerIr,
      intensity,
      start,
      duration
    })
    const lines = results.map(
      ({ preset, integratedLufs, truePeakDbtp }) =>
        `${all ? preset + '.mp3' : path.basename(dest)}  ${integratedLufs.toFixed(1)} LUFS  ${truePeakDbtp.toFixed(1)} dBTP  ${tones[preset].description}`
    )
    if (all) await fs.writeFile(index, lines.join('\n') + '\n', { flag: 'wx' })
    console.log(dest + '\n' + lines.join('\n'))
    return 0
  } catch (error) {
    console.error('[fx]', error instanceof Error ? error.message : String(error))
    return 1
  }
}
