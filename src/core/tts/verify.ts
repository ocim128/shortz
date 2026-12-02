import type { AsrResult } from './asr'
import { stripDeliveryTags } from './chunks'

/** Strict normalized word verification plus pace and boundary checks. */

/** Indonesian narration target; VoxCPM sits near this before pacing. */
export const BASE_WPM = 130
/** All normalized words must match; recognizer errors conservatively fail. */
export const WORD_ACCEPT = 1
/** Char ratio at/above this accepts (observed whisper noise floor ≈0.94). */
export const CHAR_ACCEPT = 0.94
/** Best-of-N below word 0.75 or char 0.88 marks the chunk failed outright. */
export const WORD_FLOOR = 0.75
export const SIMILARITY_FLOOR = 0.88
/** A chunk faster/slower than ±25% of target WPM is a misgeneration. */
export const WPM_TOLERANCE = 0.25
/** Relaxed WPM window for deliberate documentary delivery ([twist] / gemini-cloud). */
export const RELAXED_WPM_MIN = 80
export const RELAXED_WPM_MAX = 170
/** Onsets closer than this to t=0 are reported (whisper-base floors word
 * starts at 0.0, so this is a warning, never a rejection). */
export const LEAD_CLIP_MS = 25

/**
 * Normalize for comparison the way the ASR hears it: lowercase, tags and
 * punctuation out, '%' spoken as "persen", and Indonesian number words
 * folded to digits — whisper freely swaps "enam puluh" ↔ "60".
 */
const NUM_UNITS: Record<string, number> = {
  nol: 0, satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7,
  delapan: 8, sembilan: 9, sepuluh: 10, sebelas: 11, seratus: 100, seribu: 1000
}

/** "enam puluh dua" → ["62"]; bare "tiga" → ["3"]. */
function numberizeTokens(tokens: string[]): string[] {
  const out: string[] = []
  let i = 0
  while (i < tokens.length) {
    const token = tokens[i]!
    if (/^\d+$/.test(token)) {
      out.push(token)
      i += 1
      continue
    }
    const unit = NUM_UNITS[token]
    if (unit === undefined) {
      out.push(token)
      i += 1
      continue
    }
    if (unit >= 10 || unit === 0) {
      out.push(String(unit))
      i += 1
      continue
    }
    const next = tokens[i + 1]
    if (next === 'puluh' || next === 'belas') {
      const after = tokens[i + 2]
      let value = next === 'puluh' ? unit * 10 : unit + 10
      if (next === 'puluh' && after !== undefined && NUM_UNITS[after] !== undefined && NUM_UNITS[after]! > 0 && NUM_UNITS[after]! < 10) {
        value += NUM_UNITS[after]!
        i += 3
      } else {
        i += 2
      }
      out.push(String(value))
      continue
    }
    out.push(String(unit))
    i += 1
  }
  return out
}

const EN_SMALL: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19
}

const EN_TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90
}

function parseEnUnder100(tokens: string[], start: number): { value: number; next: number } | undefined {
  const token = tokens[start]
  if (!token) return undefined
  const tens = EN_TENS[token]
  if (tens !== undefined) {
    const unit = tokens[start + 1] ? EN_SMALL[tokens[start + 1]!] : undefined
    if (unit !== undefined && unit > 0 && unit < 10) return { value: tens + unit, next: start + 2 }
    return { value: tens, next: start + 1 }
  }
  const small = EN_SMALL[token]
  if (small !== undefined) return { value: small, next: start + 1 }
  return undefined
}

function parseEnUnder1000(tokens: string[], start: number): { value: number; next: number } | undefined {
  const head = parseEnUnder100(tokens, start)
  if (!head) return undefined
  if (head.value > 0 && head.value < 10 && tokens[head.next] === 'hundred') {
    let cursor = head.next + 1
    const afterAnd = tokens[cursor] === 'and' ? parseEnUnder100(tokens, cursor + 1) : undefined
    if (afterAnd && afterAnd.value > 0) return { value: head.value * 100 + afterAnd.value, next: afterAnd.next }
    const rem = parseEnUnder100(tokens, cursor)
    if (rem && rem.value > 0) return { value: head.value * 100 + rem.value, next: rem.next }
    return { value: head.value * 100, next: cursor }
  }
  return head
}

/** "six hundred" → ["600"]; "twenty five" → ["25"]; "fifteen eleven" → ["15", "11"]. */
function numberizeEnglishTokens(tokens: string[]): string[] {
  const out: string[] = []
  let i = 0
  while (i < tokens.length) {
    const token = tokens[i]!
    if (/^\d+$/.test(token)) {
      out.push(token)
      i += 1
      continue
    }
    const group = parseEnUnder1000(tokens, i)
    if (!group) {
      out.push(token)
      i += 1
      continue
    }
    if (group.value > 0 && tokens[group.next] === 'thousand') {
      const cursor = group.next + 1
      const afterAnd = tokens[cursor] === 'and' ? parseEnUnder1000(tokens, cursor + 1) : undefined
      if (afterAnd && afterAnd.value > 0) {
        out.push(String(group.value * 1000 + afterAnd.value))
        i = afterAnd.next
        continue
      }
      const rem = parseEnUnder1000(tokens, cursor)
      if (rem && rem.value > 0) {
        out.push(String(group.value * 1000 + rem.value))
        i = rem.next
        continue
      }
      out.push(String(group.value * 1000))
      i = cursor
      continue
    }
    out.push(String(group.value))
    i = group.next
  }
  return out
}

export function normalizeForAsr(text: string, language = 'id'): string {
  const isEnglish = language === 'en'
  const cleaned = stripDeliveryTags(text).toLowerCase()
  const prepared = isEnglish
    ? cleaned.replace(/(?<=\d),(?=\d{3}\b)/g, '').replace(/%/g, ' percent ')
    : cleaned.replace(/%/g, ' persen ')
  const tokens = prepared.replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean)
  return (isEnglish ? numberizeEnglishTokens(tokens) : numberizeTokens(tokens)).join(' ')
}

/** Longest-common-subsequence length between two token sequences. */
function tokenLcs(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0
  let prev = new Array<number>(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i += 1) {
    const row = new Array<number>(b.length + 1).fill(0)
    const token = a[i - 1]!
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = token === b[j - 1] ? prev[j - 1]! + 1 : Math.max(prev[j]!, row[j - 1]!)
    }
    prev = row
  }
  return prev[b.length]!
}

/**
 * Fold whisper's tokenization artifacts back together: adjacent tokens whose
 * concatenation exists on the other side count as that one word
 * ("menyembunyikan mu" → "menyembunyikanmu"; "di samping" ↔ "disamping").
 */
function mergeSplits(tokens: string[], other: ReadonlySet<string>): string[] {
  const out: string[] = []
  let i = 0
  while (i < tokens.length) {
    const current = tokens[i]!
    const next = tokens[i + 1]
    if (next !== undefined && other.has(current + next)) {
      out.push(current + next)
      i += 2
      continue
    }
    out.push(current)
    i += 1
  }
  return out
}

/** Word-sequence ratio (2·LCS / total tokens): 1 = exact, no damage. */
export function wordSequenceRatio(expected: string, heard: string, language = 'id'): number {
  let a = normalizeForAsr(expected, language).split(' ').filter(Boolean)
  let b = normalizeForAsr(heard, language).split(' ').filter(Boolean)
  if (a.length === 0 && b.length === 0) return 1
  if (a.length === 0 || b.length === 0) return 0
  a = mergeSplits(a, new Set(b))
  b = mergeSplits(b, new Set(a))
  return (2 * tokenLcs(a, b)) / (a.length + b.length)
}

/** difflib-style character ratio (2·M / (lenA+lenB)) over an LCS match. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1
  if (a.length === 0 || b.length === 0) return 0
  // Rolling-row LCS over characters; inputs here are a few hundred chars.
  let prev = new Array<number>(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i += 1) {
    const row = new Array<number>(b.length + 1).fill(0)
    const ca = a[i - 1]!
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = ca === b[j - 1] ? prev[j - 1]! + 1 : Math.max(prev[j]!, row[j - 1]!)
    }
    prev = row
  }
  return (2 * prev[b.length]!) / (a.length + b.length)
}

export interface ChunkAttempt {
  seed: number
  /** Word-sequence ratio: 1 means the ASR heard the exact word sequence. */
  wordRatio: number
  similarity: number
  wpm: number
  expectedWpm: number
  durationOk: boolean
  leadClip: boolean
  stutter: boolean
  passed: boolean
  /** Blocking failures — each one forces a retry. */
  reasons: string[]
  /** Non-blocking notes surfaced in the report (whisper artifacts etc.). */
  warnings: string[]
  transcript: string
  mismatches: Array<{ expected: string | null; heard: string | null }>
  endTruncated: boolean
  rawTranscript?: string
  rawMismatches?: Array<{ expected: string | null; heard: string | null }>
  rawEndTruncated?: boolean
  rawReasons?: string[]
}

/** Minimum-edit word alignment, used to report every insertion, deletion and substitution. */
export function wordMismatches(expected: string, heard: string, language = 'id'): ChunkAttempt['mismatches'] {
  let a = normalizeForAsr(expected, language).split(' ').filter(Boolean)
  let b = normalizeForAsr(heard, language).split(' ').filter(Boolean)
  a = mergeSplits(a, new Set(b))
  b = mergeSplits(b, new Set(a))
  const dp = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = 0; i <= a.length; i++) dp[i]![0] = i
  for (let j = 0; j <= b.length; j++) dp[0]![j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
  }
  const errors: ChunkAttempt['mismatches'] = []
  let i = a.length, j = b.length
  while (i || j) {
    if (i && j && dp[i]![j] === dp[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)) {
      if (a[i - 1] !== b[j - 1]) errors.push({ expected: a[i - 1]!, heard: b[j - 1]! })
      i--; j--
    } else if (i && dp[i]![j] === dp[i - 1]![j]! + 1) {
      errors.push({ expected: a[--i]!, heard: null })
    } else {
      errors.push({ expected: null, heard: b[--j]! })
    }
  }
  return errors.reverse()
}

export interface ChunkVerification {
  attempts: ChunkAttempt[]
  /** Index of the selected take, including failed takes retained for review. */
  accepted: number
  retries: number
  /** Failed takes are kept for review and never count as verified. */
  status: 'verified' | 'failed'
}

function stuttered(transcript: string, language = 'id'): boolean {
  const tokens = normalizeForAsr(transcript, language).split(' ').filter(Boolean)
  const head = tokens.slice(0, 3)
  for (let i = 1; i < head.length; i += 1) {
    if (head[i] === head[i - 1]) return true
    // A clipped first syllable often survives as a fragment: "per pertama".
    if (head[i]!.length > 2 && head[i]!.startsWith(head[i - 1]!)) return true
  }
  return false
}

/** Score one synthesis attempt of `expected` against what the ASR heard. */
export function checkAttempt(input: {
  expected: string
  seed: number
  asr: AsrResult
  baseWpm?: number
  minWpm?: number
  maxWpm?: number
  language?: string
}): ChunkAttempt {
  const language = input.language ?? 'id'
  const baseWpm = input.baseWpm ?? BASE_WPM
  const target = normalizeForAsr(input.expected, language)
  const heard = normalizeForAsr(input.asr.transcript, language)
  const wordRatio = wordSequenceRatio(target, heard, language)
  const ratio = similarity(target, heard)
  const wordCount = Math.max(1, target.split(' ').filter(Boolean).length)
  const durationSec = Math.max(0.001, input.asr.durationSec)
  const wpm = (wordCount / durationSec) * 60
  const expectedWpm = baseWpm
  const customRange = input.minWpm !== undefined || input.maxWpm !== undefined
  const minWpm = input.minWpm ?? expectedWpm * (1 - WPM_TOLERANCE)
  const maxWpm = input.maxWpm ?? expectedWpm * (1 + WPM_TOLERANCE)
  const durationOk = wpm >= minWpm && wpm <= maxWpm
  const firstWord = input.asr.words[0]
  const leadClip = firstWord !== undefined && firstWord.start * 1000 < LEAD_CLIP_MS
  const stutter = stuttered(input.asr.transcript, language) && !stuttered(input.expected, language)
  const mismatches = wordMismatches(input.expected, input.asr.transcript, language)
  const lastWord = input.asr.words[input.asr.words.length - 1]
  const expectedLast = target.split(' ').filter(Boolean).at(-1)
  const heardLast = normalizeForAsr(input.asr.words.map((word) => word.word).join(' '), language).split(' ').filter(Boolean).at(-1)
  const endTruncated = !lastWord || !expectedLast || heardLast !== expectedLast ||
    lastWord.end >= input.asr.durationSec - 0.01 || lastWord.end <= lastWord.start

  const reasons: string[] = []
  if (mismatches.length)
    reasons.push(`word mismatch (ratio ${wordRatio.toFixed(2)}): heard "${heard.slice(0, 80)}"`)
  if (endTruncated) reasons.push('last word missing, truncated, or has invalid timestamps')
  if (ratio < CHAR_ACCEPT)
    reasons.push(`char similarity ${ratio.toFixed(2)} < ${CHAR_ACCEPT}`)
  if (!durationOk) {
    reasons.push(
      customRange
        ? `${wpm.toFixed(0)} wpm outside ${Math.round(minWpm)}–${Math.round(maxWpm)} wpm`
        : `${wpm.toFixed(0)} wpm outside ${expectedWpm}±${WPM_TOLERANCE * 100}%`
    )
  }
  if (stutter) reasons.push('leading stutter detected')

  const warnings: string[] = []
  if (leadClip) warnings.push('speech starts at 0ms — onset may be clipped (whisper floors word starts)')

  return {
    seed: input.seed,
    wordRatio: Math.round(wordRatio * 1000) / 1000,
    similarity: Math.round(ratio * 1000) / 1000,
    wpm: Math.round(wpm),
    expectedWpm,
    durationOk,
    leadClip,
    stutter,
    passed: reasons.length === 0,
    reasons,
    warnings,
    transcript: input.asr.transcript,
    mismatches,
    endTruncated
  }
}

/**
 * Rank attempts: fully passing beats everything; then word ratio, then char
 * similarity (both rounded to keep stable ordering on ties).
 */
function rank(a: ChunkAttempt): number {
  return (a.passed ? 1e9 : 0) + a.wordRatio * 1e6 + a.similarity
}

/** Fold attempts (best rank wins) into the chunk's verification record. */
export function summarizeVerification(attempts: ChunkAttempt[]): ChunkVerification {
  if (attempts.length === 0) throw new Error('No verification attempts recorded')
  let accepted = 0
  for (let i = 1; i < attempts.length; i += 1) {
    if (rank(attempts[i]!) > rank(attempts[accepted]!)) accepted = i
  }
  const passedIndex = attempts.findIndex((a) => a.passed)
  const status: ChunkVerification['status'] = passedIndex >= 0 ? 'verified' : 'failed'
  // When any attempt passed, the used take is that one (rank puts it first).
  if (passedIndex >= 0) accepted = passedIndex
  return { attempts, accepted, retries: attempts.length - 1, status }
}
