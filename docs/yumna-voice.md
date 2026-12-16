# Arunika Yumna voice

Arunika Yumna is a Google Cloud designed voice for the **Arunika Yumna (21–24yo urban Indonesian Muslim woman — intelligent, confident, subtle Jakarta-Bandung cadence, dry humor, minimal breathiness)** character in `@arunikayumna` dialogues — selected from Audition v6 **Candidate G (Agile Melodic Urban)** to contrast naturally against the deep, measured male narrator voice (`archipelago`) — synthesized with **Gemini 3.8 Flash TTS** through Agent Platform. Speech plays a local preview from the selected audition and generates with the same identity.

- Cloud project number: `241089263319` (the voice is available only in its owning project).
- Voice ID: `voice_8d0af324-0f91-4987-b681-bfd7804ca0a6`; CLI alias: `yumna` with `--provider gemini-cloud`.
- Language: Indonesian (`id-ID`); model: `gemini-3.8-flash-tts`; location: `global`.
- Created: 2026-12-14 UTC.
- Voice-design prompt: “A quick-witted, naturally charismatic 22-year-old modern Indonesian woman speaking urban Jakarta Indonesian with a subtle, lively Sundanese-Bandung melodic contour. Compact, agile, clear medium-high voice with light dry texture, minimal breathiness, and nimble expressive timing that still lands on confident downward sentence endings. Playfully stubborn, comfortable challenging assumptions with understated dry humor, then naturally grounded and sincere. Never soft-timid, never overly cute, never theatrical.”
- Preview: `resources/tts/yumna-preview.mp3`.

## Delivery styles

- `hook`: `confident, candid, slightly cheeky, natural conversational Indonesian, downward sentence endings`
- `tactical`: `matter-of-fact, understated dry humor, composed conviction, natural real-life conversation`
- `twist`: `quietly thoughtful, composed, sincere understated realization, grounded humility`

## Usage

Select **Arunika Yumna** in ShortZ Speech, or run:

```powershell
pnpm cli tts --provider gemini-cloud --voice yumna --text-file path/to/narasi.txt --output path/to/narration.mp3
```

## Archived backups

### `yumna-v2` (Audition v4 Candidate B — Manis Airy 18yo, created 2026-12-11 UTC)

- Voice ID: `voice_fef2baf6-72cd-468a-b244-6853ac469e4c`; CLI alias: `yumna-v2` with `--provider gemini-cloud`.
- Preview: `resources/tts/yumna-v2-preview.mp3`.
- Voice-design prompt: “A very young 18-year-old Indonesian female college freshman with a delicate, soft, noticeably breathy and feather-light high-mid voice. Sweet, tender, gentle girlish timbre with an ultra-innocent younger-sister softness and unhurried lilting phrasing, making her bold naive confidence sound adorably harmless and charming.”

### `yumna-v1` (Audition v2 Candidate A — Santai Polos Hangat, created 2026-12-06 UTC)

- Voice ID: `voice_29144ee6-642e-45b7-8065-ea9abc570e6e`; CLI alias: `yumna-v1` with `--provider gemini-cloud`.
- Preview: `resources/tts/yumna-v1-preview.mp3`.
- Voice-design prompt: “A relaxed, genuine 18-to-19-year-old Indonesian urban young woman with a soft, naturally innocent and unhurried conversational voice (neutral Bandung/Jakarta accent). Warm, clean medium-bright timbre with an earnest, slightly naive everyday charm—like a close friend casually asking sincere late-night questions over warm tea. Relaxed natural cadence, gentle micro-pauses, spontaneous honest reactions, close-mic clarity—NOT formal, NOT podcast-host polished, NOT newsreader, and NOT fake high-pitched anime.”
