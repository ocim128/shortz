# Arunika Yumna voice

Arunika Yumna is a Google Cloud designed voice for the **Arunika Yumna (18–19yo urban young woman)** character in `@arunikayumna` dialogues — selected from Audition **Candidate A (Santai Polos Hangat)** to contrast naturally against the deep, slow, stoic male narrator voice (`archipelago`) — synthesized with **Gemini 3.8 Flash TTS** through Agent Platform. Speech plays a local preview from the selected audition and generates with the same identity.

- Cloud project number: `241089263319` (the voice is available only in its owning project).
- Voice ID: `voice_29144ee6-642e-45b7-8065-ea9abc570e6e`; CLI alias: `yumna` with `--provider gemini-cloud`.
- Language: Indonesian (`id-ID`); model: `gemini-3.8-flash-tts`; location: `global`.
- Created: 2026-12-06 UTC.
- Voice-design prompt: “A relaxed, genuine 18-to-19-year-old Indonesian urban young woman with a soft, naturally innocent and unhurried conversational voice (neutral Bandung/Jakarta accent). Warm, clean medium-bright timbre with an earnest, slightly naive everyday charm—like a close friend casually asking sincere late-night questions over warm tea. Relaxed natural cadence, gentle micro-pauses, spontaneous honest reactions, close-mic clarity—NOT formal, NOT podcast-host polished, NOT newsreader, and NOT fake high-pitched anime.”
- Preview: `resources/tts/yumna-preview.mp3`.

## Delivery styles

- `hook`: Relaxed, genuinely curious, slightly innocent 18-19yo Indonesian urban young woman asking a candid question casually like chatting with a close friend—unhurried natural everyday intonation, warm clean timbre, never stiff, dramatic, or anime-cutesy.
- `tactical`: Laid-back, sincerely puzzled and gently thoughtful 18-19yo Indonesian urban young woman thinking out loud in an honest, unpolished everyday conversational tone—soft natural pacing with genuine innocent curiosity, never newsreader-like or preachy.
- `twist`: Casual, candid, softly amused and warm 18-19yo Indonesian urban young woman sharing an honest realization with a gentle smile in her voice—unhurried, sincere, close-mic clarity with zero preachiness.

## Usage

Select **Arunika Yumna** in ShortZ Speech, or run:

```powershell
pnpm cli tts --provider gemini-cloud --voice yumna --text-file path/to/narasi.txt --output path/to/narration.mp3
```
