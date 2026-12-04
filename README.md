# Chord Timer

Lines up a chord chart's chords with the lyrics the way the artist actually plays the song, and copies the result (chords over lyrics, with `¦` bar lines) for OnSong.

Everything runs in the browser. The recording, chart, taps and settings are kept on the device (IndexedDB and localStorage), so each device remembers its own last session.

## How it works

1. **The song** – choose the recording and paste the chart (chords over lyrics or ChordPro). The page finds the beat, tempo, key and chord changes, and suggests a piano rhythm.
2. **Tap along** – hold a button while each lyric line is sung, or fill the timings in automatically (see below).
3. **Check it, nudge it, copy it** – bar lines, repeated-chord handling, half-step nudges onto words or into the gaps between them, then Copy chart.
4. **Fine-tune the chord changes** (optional) – tap each chord change while the song plays; chords move as you tap.

## Automatic timings from Claude

Claude can prepare timings for a song with:

- **Pepys** – when each line is sung
- **Cardboard** – when each word is sung
- **madmom** – chord changes and downbeats

They are saved as `data/<song>.json` and listed in `data/index.json`. Each file holds times, chord names and a signature of the chart's chord sequence, never lyrics. When the chart on the page matches a file's chord signature, the page applies it, without replacing any chord times the user tapped. The same codes (`CTL1`, `CTW1`, `CTC1`, `CTB1`) can also be pasted into step 2.

`tools/` holds the Node scripts Claude uses to build these files from the transcripts and madmom output.

## Deploy

Static site on Render, from `render.yaml`. No build step. Every push to `main` redeploys.
