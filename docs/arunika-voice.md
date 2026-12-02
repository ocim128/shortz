# Arunika voice

Arunika is a Google Cloud designed voice for **Arunika Yumna** (`@arunikayumna`) Indonesian Islamic reflective video-essays, synthesized with **Gemini 3.8 Flash TTS** through Agent Platform. Speech plays a local preview from the selected audition and generates with the same identity.

- Cloud project number: `241089263319` (the voice is available only in its owning project).
- Voice ID: `voice_bee55d99-b2e0-4f08-8c72-449d27b53991`; CLI alias: `arunika` with `--provider gemini-cloud`.
- Language: Indonesian (`id-ID`); model: `gemini-3.8-flash-tts`; location: `global`.
- Created: 2026-12-02 UTC.
- Voice-design prompt: “A native Indonesian female intellectual video-essayist in her early thirties with a crisp, clear, poised mezzo-alto close-mic voice. Clean precise articulation, steady confident rhythm, sharp rhetorical emphasis, and calm contemplative authority that still feels warm, modern, and directly conversational to urban adults — never robotic like a news anchor, never whispery or spooky, and never preachy or shrill. Speaks natural educated Bahasa Indonesia with smooth, authentic pronunciation of Arabic-Indonesian Islamic terms.”
- Preview: `resources/tts/arunika-preview.mp3`.

The voice is project-scoped. Voice design is nondeterministic, so the prompt cannot guarantee recreating the same identity. Google documents a one-year retention period after a stored voice's last use; generating speech or remixing the voice resets it. See [Google voice design](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/text-to-speech/voice-design).

## Delivery styles

- `hook`: Sharp, clear, confident Indonesian intellectual video-essayist with crisp articulation, engaging conversational energy, and firm opening presence.
- `tactical`: Clear, crisp, grounded Indonesian intellectual essayist and video-blogger, authoritative yet conversational with steady confident pacing, sharp rhetorical pauses, and clean pronunciation.
- `twist`: Poised, incisive, warm yet firm Indonesian video-essay conclusion with deliberate rhetorical weight and reflective clarity, speaking cleanly at normal volume without whispering.

These styles apply to this voice ID; Investigator and Archipelago retain their own existing styles. Delivery tags also control existing pauses and level shaping in the narration pipeline.

## Setup and use

Use the same Google Cloud project, billing and Application Default Credentials setup described in [Investigator voice and setup](investigator-voice.md). Select Arunika in Speech, or run:

```powershell
pnpm cli tts --provider gemini-cloud --voice arunika --text-file path/to/narasi.txt --output path/to/narration.mp3
```

Generation sends the script to Google and can incur charges. The output includes an MP3, a verification report and timestamps; local preview does not call the API. Keep credentials out of Git and this document.
