# Chord Timer

Lines up a chord chart's chords with the lyrics the way the artist actually plays the song, and copies the result (chords over lyrics, with `¦` bar lines) for OnSong.

The audio analysis runs in the browser. A small Node server keeps each user's songs in Postgres: the chart, every tap and nudge, settings and the recording. Every change saves automatically, so a refresh, an app update or a different device picks up exactly where you left off.

- **Accounts:** free sign-up with a name and password (open to anyone; set `INVITE_CODE` to require a code).
- **My songs:** history of every song, newest first, with search by title or file name; open, rename or delete.
- **Daily limit:** each user can start up to `DAILY_SONG_LIMIT` (10) new songs per day, counted in `LIMIT_TIMEZONE` (America/Chicago). Existing songs can always be edited.
- **Billing later:** `users.plan` (all `free` now), `stripe_customer_id` and `plan_renews_at` are in place for adding Stripe subscriptions (monthly or annual).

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

Render Blueprint (`render.yaml`): a Node web service plus a Postgres database. Every push to `main` redeploys.

- Web service: `free` plan (sleeps after 15 idle minutes; the first visit after that takes about a minute). Switch to `starter` to keep it awake.
- Database: `basic-256mb`, because Render's free Postgres is deleted 30 days after creation.

Local run: `npm install`, then `DATABASE_URL=postgres://... node server.js`.
