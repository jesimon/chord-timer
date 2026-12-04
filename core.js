// ===== Chord Timer core (no DOM) =====
const CT = (() => {
  const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  const QUAL_RE = /^(?:maj|ma|M|Δ|min|mi|m|-|dim|°|o|aug|\+|sus|add|ø)?(?:(?:maj|M|sus|add|b|#|no|\+|-)?\d{1,2})*(?:sus[24]?)?(?:\((?:[#b]?\d{1,2}[ ,]?)+\))?$/;
  const CHORD_RE = /^([A-G])([#b♯♭]?)([^/\s]*)(?:\/([A-G])([#b♯♭]?))?$/;

  function acc(a) { return a === '#' || a === '♯' ? 1 : a === 'b' || a === '♭' ? -1 : 0; }

  function parseChord(sym) {
    const s = sym.trim();
    const m = CHORD_RE.exec(s);
    if (!m) return null;
    const q = m[3] || '';
    if (!QUAL_RE.test(q)) return null;
    const root = (NOTE[m[1]] + acc(m[2]) + 12) % 12;
    const bass = m[4] ? (NOTE[m[4]] + acc(m[5]) + 12) % 12 : null;
    const w = new Array(12).fill(0);
    const add = (iv, wt) => { const k = (root + iv) % 12; w[k] = Math.max(w[k], wt); };
    const lower = q.toLowerCase();
    const isMaj7 = /^(maj|ma(?!j)|Δ)/.test(q) || /^M/.test(q) || /maj7|maj9|maj13|M7/.test(q);
    const isMin = !isMaj7 && (/^(min|mi|m)(?!aj)/.test(q) || /^-/.test(q));
    const isDim = /^(dim|°|o)/.test(q);
    const isHalfDim = /^ø/.test(q) || /m7b5|min7b5/.test(lower);
    const isAug = /^(aug|\+)/.test(q) || /#5/.test(q);
    const sus2 = /sus2/.test(lower), sus4 = /sus(4)?(?!2)/.test(lower);
    const power = q === '5';
    add(0, 1);
    if (power) { add(7, 0.9); }
    else if (sus2) { add(2, 0.8); add(7, 0.8); }
    else if (sus4) { add(5, 0.8); add(7, 0.8); }
    else if (isDim || isHalfDim) { add(3, 1); add(6, 0.8); }
    else if (isAug) { add(4, 1); add(8, 0.8); }
    else if (isMin) { add(3, 1); add(7, 0.8); }
    else { add(4, 1); add(7, 0.8); }
    if (/b5/.test(q) && !isHalfDim) { w[(root + 7) % 12] = 0; add(6, 0.8); }
    const ext = q.replace(/^(maj|ma|M|Δ|min|mi|m|-|dim|°|o|aug|\+|ø)/, '');
    const has = (re) => re.test(ext);
    const ext7 = ext.replace(/add\d+|sus\d?|[b#]\d+/g, '');
    if (isHalfDim) add(10, 0.6);
    else if (isDim && /7/.test(ext7)) add(9, 0.6);
    else if (isMaj7 && /7|9|11|13/.test(q)) add(11, 0.6);
    else if (/7|9|11|13/.test(ext7)) add(10, 0.6);
    if (has(/6/) && !has(/b6/)) add(9, 0.6);
    if (has(/9|add2/)) add(2, 0.5);
    if (has(/11|add4/)) add(5, 0.45);
    if (has(/13/)) add(9, 0.45);
    if (has(/b9/)) { w[(root + 2) % 12] = 0; add(1, 0.5); }
    if (has(/#9/)) add(3, 0.5);
    if (bass !== null) w[bass] = Math.max(w[bass], 0.7);
    return { sym: s, root, bass, w };
  }

  const isChordToken = (t) => /^(N\.?C\.?|[|¦┃‖│]+|\/|-|x\d+|\(x\d+\)|%)$/i.test(t) || !!parseChord(t.replace(/^\(|\)$/g, ''));
  const isRealChord = (t) => !!parseChord(t);

  const HEADER_RE = /^\s*(?:\[\s*)?(intro|verse|chorus|pre[- ]?chorus|bridge|outro|tag|interlude|instrumental|ending|coda|refrain|solo|break|turnaround|vamp|hook|post[- ]?chorus)\b[^\]]*\]?\s*:?\s*$/i;

  function splitWords(text) {
    const words = []; const re = /\S+/g; let m;
    while ((m = re.exec(text))) words.push({ i: m.index, w: m[0] });
    return words;
  }

  function countSyl(word) {
    const raw = word.toLowerCase();
    let w = raw.replace(/[^a-z']/g, '').replace(/'/g, '');
    if (!w) {
      const letters = word.replace(/[\s\p{P}\p{S}]/gu, '');
      return letters.length ? Math.max(1, Math.round(letters.length / 3)) : 0;
    }
    if (w.length <= 3) return 1;
    w = w.replace(/(?:[^laeiouy]es|[^laeiouy]ed|[^laeiouy]e)$/, (s) => s[0]).replace(/^y/, '');
    const m = w.match(/[aeiouy]{1,2}/g);
    return Math.max(1, m ? m.length : 1);
  }

  // Parse a chart: ChordPro ([C]word) or chords-over-lyrics.
  function parseChart(text) {
    const src = text.replace(/\r/g, '').replace(/[¦┃‖│]/g, ' ').replace(/\[\s*\]/g, '').split('\n');
    const lines = [];
    const chordPro = src.some((l) => /\[([^\]\s]+)\]/.test(l) && [...l.matchAll(/\[([^\]\s]+)\]/g)].some((m) => isRealChord(m[1])));
    for (let k = 0; k < src.length; k++) {
      const l = src[k];
      if (!l.trim()) { lines.push({ type: 'blank' }); continue; }
      if (/^\s*\{.*\}\s*$/.test(l)) { lines.push({ type: 'header', text: l }); continue; }
      if (HEADER_RE.test(l) && !(chordPro && /\[[^\]]+\]/.test(l) && [...l.matchAll(/\[([^\]]+)\]/g)].some((m) => isRealChord(m[1])))) { lines.push({ type: 'header', text: l.trim() }); continue; }
      if (chordPro && /\[[^\]]+\]/.test(l)) {
        let lyric = ''; const chords = []; let last = 0; const re = /\[([^\]]+)\]/g; let m;
        while ((m = re.exec(l))) {
          lyric += l.slice(last, m.index); last = m.index + m[0].length;
          if (isRealChord(m[1])) chords.push({ sym: m[1], pos: lyric.length });
        }
        lyric += l.slice(last);
        if (lyric.trim()) lines.push({ type: 'lyric', text: lyric.replace(/\s+$/, ''), chords });
        else lines.push({ type: 'chords', chords });
        continue;
      }
      const toks = l.trim().split(/\s+/);
      if (toks.every(isChordToken) && toks.some(isRealChord)) {
        const chords = []; const re = /\S+/g; let m;
        while ((m = re.exec(l))) if (isRealChord(m[0])) chords.push({ sym: m[0], pos: m.index });
        const next = src[k + 1];
        if (next !== undefined && next.trim() && !HEADER_RE.test(next) && !/^\s*\{/.test(next) && !/\[[^\]\s]+\]/.test(next)) {
          const ntoks = next.trim().split(/\s+/);
          if (!(ntoks.every(isChordToken) && ntoks.some(isRealChord))) {
            lines.push({ type: 'lyric', text: next.replace(/\s+$/, ''), chords });
            k++; continue;
          }
        }
        lines.push({ type: 'chords', chords });
        continue;
      }
      lines.push({ type: 'lyric', text: l.replace(/\s+$/, ''), chords: [] });
    }
    // Remember where each chord sat in the pasted chart (on a word, or in the gap before/between/after words),
    // then tidy the lyric: one space between words, no leading spaces (a pasted chart from an earlier run
    // has gaps widened to fit chords; this keeps re-pasting from piling up spaces).
    lines.forEach((ln) => {
      if (ln.type !== 'lyric') return;
      const ws = splitWords(ln.text);
      ln.chords.forEach((ch) => {
        const p = ch.pos;
        if (!ws.length) { ch.wpos = -0.5; return; }
        if (p < ws[0].i) { ch.wpos = ws[0].i - p > 1 ? -0.5 : 0; return; }
        let j = 0; ws.forEach((w, k) => { if (w.i <= p) j = k; });
        const endJ = ws[j].i + ws[j].w.length;
        if (p > endJ) ch.wpos = j + 1 < ws.length ? (ws[j + 1].i - p <= 0 ? j + 1 : j + 0.5) : ws.length - 0.5;
        else ch.wpos = j;
      });
      ln.text = ws.map((w) => w.w).join(' ');
      const nw = splitWords(ln.text);
      ln.chords.forEach((ch) => { const w = nw[Math.max(0, Math.min(nw.length - 1, Math.round(ch.wpos)))]; ch.pos = w ? w.i : 0; });
    });
    // chord sequence in order
    const seq = [];
    lines.forEach((ln, li) => {
      if (ln.type === 'lyric' || ln.type === 'chords') ln.chords.forEach((c, ci) => seq.push({ sym: c.sym, li, ci, pos: c.pos, wpos: c.wpos }));
      if (ln.type === 'lyric') {
        ln.words = splitWords(ln.text).map((x) => ({ ...x, syl: countSyl(x.w) || 0.3 }));
        ln.syl = ln.words.reduce((a, b) => a + b.syl, 0);
      }
    });
    return { lines, seq, format: chordPro ? 'chordpro' : 'over' };
  }

  // ---------- DSP ----------
  function makeFFT(n) {
    const lev = Math.log2(n) | 0;
    const rev = new Uint32Array(n);
    for (let i = 0; i < n; i++) { let x = i, r = 0; for (let j = 0; j < lev; j++) { r = (r << 1) | (x & 1); x >>= 1; } rev[i] = r; }
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
    return (re, im) => {
      for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (let size = 2; size <= n; size <<= 1) {
        const half = size >> 1, step = n / size;
        for (let i = 0; i < n; i += size) for (let j = i, k = 0; j < i + half; j++, k += step) {
          const l = j + half;
          const tre = re[l] * cos[k] + im[l] * sin[k];
          const tim = -re[l] * sin[k] + im[l] * cos[k];
          re[l] = re[j] - tre; im[l] = im[j] - tim; re[j] += tre; im[j] += tim;
        }
      }
    };
  }

  // samples: Float32Array mono at sr (11025 recommended)
  async function analyze(samples, sr, onProgress = () => {}) {
    const N = 2048, H = 256, fft = makeFFT(N);
    const win = new Float64Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
    const nF = Math.max(1, Math.floor((samples.length - N) / H) + 1);
    const kMin = Math.ceil(65 * N / sr), kMax = Math.min(N / 2 - 2, Math.floor(2400 * N / sr));
    const kTop = Math.min(N / 2 - 1, Math.floor(4500 * N / sr));
    const re = new Float64Array(N), im = new Float64Array(N);
    const mag = new Float64Array(N / 2);
    const spec = (f) => {
      const o = f * H; let e = 0;
      for (let i = 0; i < N; i++) { const v = samples[o + i] || 0; re[i] = v * win[i]; im[i] = 0; e += v * v; }
      fft(re, im);
      for (let k = 1; k < N / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
      return Math.sqrt(e / N);
    };
    const peaks = (cb) => {
      let mx = 0; for (let k = kMin; k <= kMax; k++) mx = Math.max(mx, mag[k]);
      const th = mx * 0.02;
      for (let k = kMin; k <= kMax; k++) {
        const b = mag[k];
        if (b > th && b > mag[k - 1] && b >= mag[k + 1]) {
          const a = Math.log(mag[k - 1] + 1e-12), lb = Math.log(b), c = Math.log(mag[k + 1] + 1e-12);
          const den = a - 2 * lb + c; const p = den < 0 ? 0.5 * (a - c) / den : 0;
          cb(69 + 12 * Math.log2(((k + p) * sr / N) / 440), b);
        }
      }
    };
    // pass 1: tuning estimate
    const tuneHist = new Float64Array(40);
    for (let f = 0; f < nF; f += 12) {
      spec(f);
      peaks((midi, m) => { const frac = midi - Math.round(midi); tuneHist[Math.min(39, Math.max(0, Math.floor((frac + 0.5) * 40)))] += Math.sqrt(m); });
    }
    const sm = tuneHist.map((_, i) => tuneHist[(i + 39) % 40] + 2 * tuneHist[i] + tuneHist[(i + 1) % 40]);
    let best = 0; for (let i = 1; i < 40; i++) if (sm[i] > sm[best]) best = i;
    const tuning = (best + 0.5) / 40 - 0.5;
    onProgress(0.1);
    // pass 2: chroma, flux, energy
    const chroma = new Float32Array(nF * 12);
    const flux = new Float32Array(nF), fluxLow = new Float32Array(nF);
    const kLow = Math.floor(220 * N / sr), kHi0 = Math.floor(2500 * N / sr), kHi1 = N / 2 - 2;
    const hiFlat = new Float32Array(nF), hiFlux = new Float32Array(nF);
    const NB = 96, bandOf = new Int16Array(N / 2).fill(-1);
    for (let k = 1; k < N / 2; k++) { const fq = k * sr / N; if (fq >= 60) bandOf[k] = Math.min(NB - 1, Math.floor(NB * Math.log(fq / 60) / Math.log((sr / 2) / 60))); }
    const BS = 2, nFB = Math.ceil(nF / BS), bands = new Float32Array(nFB * NB);
    const energy = new Float32Array(nF);
    let prev = new Float32Array(N / 2), cur = new Float32Array(N / 2);
    for (let f = 0; f < nF; f++) {
      energy[f] = spec(f);
      let fl = 0;
      for (let k = 1; k <= kTop; k++) { cur[k] = Math.log(1 + 100 * mag[k]); const d = cur[k] - prev[k]; if (d > 0) fl += d; }
      flux[f] = fl;
      let fll = 0; for (let k = 1; k <= kLow; k++) { const d = cur[k] - prev[k]; if (d > 0) fll += d; } fluxLow[f] = fll;
      { let lg = 0, ar = 0, hf = 0; for (let k = kHi0; k <= kHi1; k++) { const m2 = mag[k] + 1e-9; lg += Math.log(m2); ar += m2; const d = cur[k] - prev[k]; if (d > 0) hf += d; } const nb = kHi1 - kHi0 + 1; hiFlat[f] = Math.exp(lg / nb) / (ar / nb); hiFlux[f] = hf; }
      { const row = Math.floor(f / BS) * NB; for (let k = 1; k < N / 2; k++) if (bandOf[k] >= 0) bands[row + bandOf[k]] += mag[k]; }
      peaks((midi, m) => {
        const x = midi - tuning, r = Math.round(x), pc = ((r % 12) + 12) % 12;
        const wt = Math.sqrt(m) * (1 - Math.min(1, Math.abs(x - r) * 1.6));
        if (wt > 0) chroma[f * 12 + pc] += wt;
      });
      const t = prev; prev = cur; cur = t;
      if (f % 400 === 0) { onProgress(0.1 + f / nF * 0.75); await new Promise((r) => setTimeout(r, 0)); }
    }
    onProgress(0.85);
    // onset envelope
    const fr = sr / H;
    const on = new Float64Array(nF);
    const W = Math.round(fr * 0.5);
    let acc = 0; const q = [];
    for (let f = 0; f < nF; f++) {
      acc += flux[f]; q.push(flux[f]); if (q.length > 2 * W + 1) acc -= q.shift();
    }
    // local mean removal (centered)
    const cs = new Float64Array(nF + 1); for (let f = 0; f < nF; f++) cs[f + 1] = cs[f] + flux[f];
    for (let f = 0; f < nF; f++) { const a = Math.max(0, f - W), b = Math.min(nF, f + W + 1); on[f] = Math.max(0, flux[f] - (cs[b] - cs[a]) / (b - a)); }
    let mean = 0; for (const v of on) mean += v; mean /= nF;
    let sd = 0; for (const v of on) sd += (v - mean) ** 2; sd = Math.sqrt(sd / nF) || 1;
    for (let f = 0; f < nF; f++) on[f] /= sd;
    const onLow = new Float64Array(nF);
    { const c2 = new Float64Array(nF + 1); for (let f = 0; f < nF; f++) c2[f + 1] = c2[f] + fluxLow[f];
      let m = 0; for (let f = 0; f < nF; f++) { const a = Math.max(0, f - W), b = Math.min(nF, f + W + 1); onLow[f] = Math.max(0, fluxLow[f] - (c2[b] - c2[a]) / (b - a)); m += onLow[f]; }
      m /= nF; let sd2 = 0; for (const v of onLow) sd2 += (v - m) ** 2; sd2 = Math.sqrt(sd2 / nF) || 1; for (let f = 0; f < nF; f++) onLow[f] /= sd2; }
    // tempo via autocorrelation
    const lagMin = Math.floor(fr * 60 / 200), lagMax = Math.ceil(fr * 60 / 50);
    const L = Math.min(nF, Math.round(fr * 90));
    const startF = Math.max(0, Math.floor(nF / 2 - L / 2));
    let bestLag = lagMin, bestV = -Infinity; const acv = new Float64Array(lagMax + 2);
    for (let lag = lagMin; lag <= lagMax + 1; lag++) {
      let s = 0; for (let f = startF; f < Math.min(nF, startF + L) - lag; f++) s += on[f] * on[f + lag];
      acv[lag] = s;
    }
    for (let lag = lagMin; lag <= lagMax; lag++) {
      const bpm = 60 * fr / lag;
      const wgt = Math.exp(-0.5 * (Math.log2(bpm / 110) / 0.9) ** 2);
      // add half/double-lag support
      const v = (acv[lag] + 0.5 * (acv[2 * lag] || 0)) * wgt;
      if (v > bestV) { bestV = v; bestLag = lag; }
    }
    let period = bestLag;
    { const a = acv[bestLag - 1], b = acv[bestLag], c = acv[bestLag + 1]; const d = a - 2 * b + c; if (d < 0) period = bestLag + 0.5 * (a - c) / d; }
    // local tempo curve (12 s windows, near the global tempo to avoid octave jumps)
    const local = [];
    { const win = Math.round(fr * 12), hopW = Math.round(fr * 4);
      for (let s0 = 0; s0 + win <= nF; s0 += hopW) {
        let z = 0; for (let f = s0; f < s0 + win; f++) z += on[f] * on[f];
        let bl = 0, bv = -Infinity;
        for (let lag = Math.floor(period * 0.7); lag <= Math.ceil(period * 1.4); lag++) { let v = 0; for (let f = s0; f < s0 + win - lag; f++) v += on[f] * on[f + lag]; if (v > bv) { bv = v; bl = lag; } }
        const ac = (lag) => { let v = 0; for (let f = s0; f < s0 + win - lag; f++) v += on[f] * on[f + lag]; return v; };
        const a1 = ac(bl - 1), c1 = ac(bl + 1), dd = a1 - 2 * bv + c1; const lagF = dd < 0 ? bl + 0.5 * (a1 - c1) / dd : bl;
        local.push({ t: (s0 + win / 2) / fr, bpm: 60 * fr / lagF, clarity: z ? bv / z : 0 });
      } }
    // harmonic/percussive split (median filtering) -> share of percussive energy
    const percShare = (() => {
      const med = (a) => { a.sort((x, y) => x - y); return a[a.length >> 1]; };
      const R = 8; let pe = 0, he = 0; const tmp = [];
      for (let t = R; t < nFB - R; t += 2) for (let b = R; b < NB - R; b++) {
        tmp.length = 0; for (let j = -R; j <= R; j++) tmp.push(bands[(t + j) * NB + b]); const H = med(tmp);
        tmp.length = 0; for (let j = -R; j <= R; j++) tmp.push(bands[t * NB + b + j]); const P = med(tmp);
        const v = bands[t * NB + b] ** 2, den = H * H + P * P || 1e-12;
        pe += v * P * P / den; he += v * H * H / den;
      }
      return pe / (pe + he || 1);
    })();
    // percussion evidence: noisy high-band transients and clear pulse
    const percu = (() => {
      const idx = [...hiFlux.keys()].sort((a, b) => hiFlux[b] - hiFlux[a]).slice(0, Math.max(10, Math.round(nF * 0.03)));
      let fl = 0; idx.forEach((i) => (fl += hiFlat[i])); fl /= idx.length;
      let flAll = 0; for (let i = 0; i < nF; i += 7) flAll += hiFlat[i]; flAll /= Math.ceil(nF / 7);
      const sorted = Float32Array.from(hiFlux).sort(); const med = sorted[sorted.length >> 1] || 1e-9;
      let top = 0; idx.forEach((i) => (top += hiFlux[i])); top /= idx.length;
      const clar = local.length ? local.reduce((a, b) => a + b.clarity, 0) / local.length : 0;
      return { share: percShare, flatOnsets: fl, crest: top / med, clarity: clar };
    })();
    let beats = trackBeats(on, period);
    const medIBI = (bs) => { const d = []; for (let i = 1; i < bs.length; i++) d.push(bs[i] - bs[i - 1]); d.sort((a, b) => a - b); return d.length ? d[d.length >> 1] : period; };
    for (let it = 0; it < 2; it++) { const m = medIBI(beats); if (Math.abs(m - period) / period < 0.02) break; period = m; beats = trackBeats(on, period); }
    period = medIBI(beats);
    onProgress(0.95);
    return { sr, hop: H, fr, nF, chroma, energy, onset: on, onsetLow: onLow, local, percu, period, beats: beats.map((f) => f / fr + 1024 / sr), off: 1024 / sr, duration: samples.length / sr, tuning };
  }

  function trackBeats(on, P, tight = 100) {
    const n = on.length, cum = new Float64Array(n), bp = new Int32Array(n).fill(-1);
    const lo = Math.round(2 * P), hi = Math.round(P / 2);
    for (let t = 0; t < n; t++) {
      let best = -Infinity, bi = -1;
      for (let p = t - lo; p <= t - hi; p++) {
        if (p < 0) continue;
        const v = cum[p] - tight * Math.log((t - p) / P) ** 2;
        if (v > best) { best = v; bi = p; }
      }
      cum[t] = on[t] + (bi >= 0 ? best : 0); bp[t] = bi;
    }
    let end = n - 1, bv = -Infinity;
    for (let t = Math.max(0, n - Math.round(2 * P)); t < n; t++) if (cum[t] > bv) { bv = cum[t]; end = t; }
    const out = []; let t = end; while (t >= 0) { out.push(t); t = bp[t]; }
    return out.reverse();
  }

  // Build analysis segments (sub-beat) with averaged, normalized log-chroma
  function segments(an, sub = 2) {
    const beats = an.beats.slice();
    const per = an.period / an.fr;
    while (beats.length && beats[0] > per) beats.unshift(beats[0] - per);
    beats.unshift(Math.max(0, beats[0] - per));
    if (beats[0] > 0.001) beats.unshift(0);
    while (beats[beats.length - 1] < an.duration - per) beats.push(beats[beats.length - 1] + per);
    beats.push(an.duration);
    const bounds = [];
    for (let i = 0; i < beats.length - 1; i++) for (let s = 0; s < sub; s++) bounds.push(beats[i] + (beats[i + 1] - beats[i]) * s / sub);
    bounds.push(an.duration);
    const segs = [];
    let maxE = 0; for (const v of an.energy) maxE = Math.max(maxE, v);
    for (let i = 0; i < bounds.length - 1; i++) {
      const f0 = Math.max(0, Math.floor((bounds[i] - an.off) * an.fr)), f1 = Math.max(f0 + 1, Math.floor((bounds[i + 1] - an.off) * an.fr));
      const c = new Float64Array(12); let e = 0, cnt = 0;
      for (let f = f0; f < Math.min(f1, an.nF); f++) { for (let p = 0; p < 12; p++) c[p] += an.chroma[f * 12 + p]; e += an.energy[f]; cnt++; }
      if (!cnt) continue;
      // log compress + normalize; subtract mean to sharpen
      let mx = 0; for (let p = 0; p < 12; p++) { c[p] /= cnt; mx = Math.max(mx, c[p]); }
      let nrm = 0; for (let p = 0; p < 12; p++) { c[p] = Math.log(1 + 20 * c[p] / (mx || 1)); nrm += c[p] * c[p]; }
      nrm = Math.sqrt(nrm) || 1; for (let p = 0; p < 12; p++) c[p] /= nrm;
      segs.push({ t0: bounds[i], t1: bounds[i + 1], c, quiet: e / cnt < maxE * 0.06 });
    }
    segs.beats = beats;
    return segs;
  }

  function sim(c, w, shift) {
    let d = 0, n = 0;
    for (let p = 0; p < 12; p++) { const v = w[(p - shift + 12) % 12]; d += c[p] * v; n += v * v; }
    return d / Math.sqrt(n);
  }

  // Align chart chord order to segments. Returns per-chord {t0,t1,sim}
  function align(segs, chords, opts = {}) {
    const minDur = opts.minDur || 2, pAdv = 0.08, pSkip = opts.skipPenalty ?? 2.5;
    const shifts = opts.shift != null ? [opts.shift] : [...Array(12).keys()];
    const N = chords.length, T = segs.length, d = minDur;
    const S = 2 + N * d;
    let bestRes = null;
    for (const sh of shifts) {
      const E = new Float64Array(T * N);
      for (let t = 0; t < T; t++) for (let i = 0; i < N; i++) E[t * N + i] = sim(segs[t].c, chords[i].w, sh);
      const eq = (t) => (segs[t].quiet ? 0.9 : 0.3);
      let V = new Float64Array(S).fill(-Infinity), V2 = new Float64Array(S);
      const bp = new Int32Array(T * S).fill(-1);
      V[0] = eq(0); V[1] = E[0];
      const st = (i, j) => 1 + i * d + j, POST = S - 1;
      for (let t = 1; t < T; t++) {
        V2.fill(-Infinity);
        const set = (s, v, from) => { if (v > V2[s]) { V2[s] = v; bp[t * S + s] = from; } };
        set(0, V[0], 0);
        set(st(0, 0), V[0] - pAdv, 0);
        if (N > 1) set(st(1, 0), V[0] - pSkip, 0);
        for (let i = 0; i < N; i++) {
          for (let j = 0; j < d - 1; j++) set(st(i, j + 1), V[st(i, j)], st(i, j));
          const last = st(i, d - 1), v = V[last];
          if (v === -Infinity) continue;
          set(last, v, last);
          if (i + 1 < N) set(st(i + 1, 0), v - pAdv, last); else set(POST, v - pAdv, last);
          if (i + 2 < N) set(st(i + 2, 0), v - pSkip, last); else if (i + 1 === N - 1) set(POST, v - pSkip, last);
        }
        set(POST, V[POST], POST);
        for (let s = 0; s < S; s++) if (V2[s] !== -Infinity) V2[s] += s === 0 || s === POST ? eq(t) : E[t * N + Math.floor((s - 1) / d)];
        const tmp = V; V = V2; V2 = tmp;
      }
      const endS = V[POST] >= V[st(N - 1, d - 1)] ? POST : st(N - 1, d - 1);
      const score = V[endS];
      if (!bestRes || score > bestRes.score) {
        const path = new Int32Array(T); let s = endS;
        for (let t = T - 1; t >= 0; t--) { path[t] = s; s = t > 0 ? bp[t * S + s] : s; }
        bestRes = { score, shift: sh, path, E };
      }
    }
    const { path, shift, E } = bestRes;
    const out = chords.map(() => ({ t0: null, t1: null, sim: 0, n: 0, margin: 0 }));
    const uniq = [...new Set(chords.map((c) => c.sym))];
    const uw = uniq.map((u) => chords.find((c) => c.sym === u).w);
    for (let t = 0; t < T; t++) {
      const s = path[t]; if (s === 0 || s === S - 1) continue;
      const i = Math.floor((s - 1) / d), o = out[i];
      if (o.t0 === null) o.t0 = segs[t].t0;
      o.t1 = segs[t].t1; o.sim += E[t * N + i]; o.n++;
      let bo = -1; uniq.forEach((u, k) => { if (u !== chords[i].sym) bo = Math.max(bo, sim(segs[t].c, uw[k], shift)); });
      o.margin += E[t * N + i] - (uniq.length > 1 ? bo : 0);
    }
    out.forEach((o) => { if (o.n) { o.sim /= o.n; o.margin /= o.n; } });
    // fill skipped chords with zero-length at neighbour boundary
    for (let i = 0; i < N; i++) if (out[i].t0 === null) {
      const prevEnd = i > 0 && out[i - 1].t1 != null ? out[i - 1].t1 : 0;
      out[i].t0 = out[i].t1 = prevEnd; out[i].skipped = true;
    }
    return { shift, score: bestRes.score / T, chords: out };
  }

  // Place chords on lyric words. lineTimes: map lineIdx -> {start,end}
  function place(chart, aligned, lineTimes, beatSec, barTimes = []) {
    const L = chart.lines, seq = chart.seq;
    const lyricIdx = L.map((l, i) => (l.type === 'lyric' && lineTimes[i] ? i : -1)).filter((i) => i >= 0);
    const tPre = beatSec * 1.0, tPost = beatSec * 1.5;
    // word start times per line
    const wt = {};
    for (const li of lyricIdx) {
      const ln = L[li], tm = lineTimes[li];
      if (tm.words && tm.words.length === ln.words.length) { wt[li] = tm.words.slice(); continue; } // measured word times
      let acc = 0; wt[li] = ln.words.map((w) => { const s = tm.start + (tm.end - tm.start) * acc / (ln.syl || 1); acc += w.syl; return s; });
    }
    // The word being sung at time t. Before the first word -> -1 (lead-in, shown before the line);
    // after the last word has ended -> words.length (shown after the line).
    const EPS = 0.12;
    // Positions: a whole number j = on word j; j + 0.5 = in the gap after word j
    // (-0.5 = before the first word, words.length - 0.5 = after the last word).
    const lineWords = (li) => wt[li].length;
    const wordAt = (li, t) => {
      const ws = wt[li], tm = lineTimes[li], n = ws.length;
      if (tm.ends && tm.ends.length === n && tm.words && tm.words.length === n) { // measured word times: be exact
        if (t < ws[0] - 0.04) return -0.5;
        let j = 0; ws.forEach((s, k) => { if (s <= t + 0.04) j = k; });
        if (t >= tm.ends[j] - 0.05) return j + 0.5; // the word has finished: the change sits after it
        return j;
      }
      if (t < tm.start - EPS) return -0.5;
      if (t > tm.end + EPS) return n - 0.5;
      let j = 0; ws.forEach((s, k) => { if (s <= t + EPS) j = k; });
      if (tm.ends && tm.ends.length === n) { // measured word ends: a change after a word has finished sits in the gap
        if (t > tm.ends[j] + EPS && (j + 1 >= n || t < ws[j + 1] - EPS)) return j + 0.5;
        return j;
      }
      const next = j + 1 < n ? ws[j + 1] : tm.end, dur = next - ws[j];
      // late in a word and clearly before the next one starts: the change falls between the words
      // (for the last word of the line, that means after it)
      if (t - ws[j] > 0.6 * dur && next - t > EPS) return j + 0.5;
      if (j + 1 === n && t - ws[j] > 0.6 * dur) return j + 0.5;
      return j;
    };
    // resolve identical consecutive chords using chart position
    const times = aligned.chords.map((c) => c.t0);
    for (let i = 1; i < seq.length; i++) {
      if (seq[i].sym !== seq[i - 1].sym || aligned.chords[i].tapped) continue;
      const ln = L[seq[i].li], tm = lineTimes[seq[i].li];
      const lo = aligned.chords[i - 1].t0, hi = aligned.chords[i].t1;
      if (ln.type === 'lyric' && tm) {
        const wi = Math.max(0, ln.words.findIndex((w) => w.i + w.w.length > seq[i].pos));
        const t = wt[seq[i].li][wi] ?? tm.start;
        if (t >= lo && t <= hi) times[i] = t; else times[i] = Math.min(hi, Math.max(lo, t));
      }
      aligned.chords[i].repeat = true;
    }
    const placed = {}; lyricIdx.forEach((li) => (placed[li] = []));
    const gaps = {}; // key: index in lyricIdx of next lyric line (or lyricIdx.length for end)
    const untimedPlaced = {}, keptRows = {};
    // a chord-only row with no sung line timed on either side keeps its chords as written
    const timedNear = (li) => { let a = false, b = false;
      for (let x = li - 1; x >= 0; x--) if (L[x].type === 'lyric') { a = !!lineTimes[x]; break; }
      for (let x = li + 1; x < L.length; x++) if (L[x].type === 'lyric') { b = !!lineTimes[x]; break; }
      return a || b; };
    seq.forEach((c, i) => {
      const t = times[i];
      if (L[c.li].type === 'chords' && !timedNear(c.li)) { (keptRows[c.li] = keptRows[c.li] || []).push({ sym: c.sym, t, k: i, sim: aligned.chords[i].sim, margin: aligned.chords[i].margin, repeat: false, skipped: false, tapped: !!aligned.chords[i].tapped }); return; }
      if (L[c.li].type === 'lyric' && !lineTimes[c.li]) { // no timing for this line: keep the chord where the chart had it
        (untimedPlaced[c.li] = untimedPlaced[c.li] || []).push({ sym: c.sym, t, k: i, sim: aligned.chords[i].sim, margin: aligned.chords[i].margin, repeat: false, skipped: false, tapped: !!aligned.chords[i].tapped, fromChart: true, wi: c.wpos ?? 0 });
        return;
      }
      const info = { sym: c.sym, t, k: i, sim: aligned.chords[i].sim, margin: aligned.chords[i].margin, repeat: !!aligned.chords[i].repeat, skipped: !!aligned.chords[i].skipped, tapped: !!aligned.chords[i].tapped };
      let target = -1;
      for (let k = 0; k < lyricIdx.length; k++) {
        const tm = lineTimes[lyricIdx[k]];
        if (t >= tm.start - tPre && t <= tm.end + tPost) {
          target = k;
          // just after this line ends but already in the next line's pickup: it belongs to the next line
          const nx = lineTimes[lyricIdx[k + 1]];
          if (t > tm.end && nx && t >= nx.start - tPre) target = k + 1;
          break;
        }
      }
      if (target >= 0) {
        const li = lyricIdx[target];
        placed[li].push({ ...info, wi: wordAt(li, t) });
      } else {
        let k = lyricIdx.findIndex((li) => lineTimes[li].start > t);
        if (k < 0) k = lyricIdx.length;
        // A short pause between two sung lines (under about two bars) is not an instrumental section:
        // the chord belongs after the previous line, unless it is a pickup within a beat of the next line.
        const prev = k > 0 ? lineTimes[lyricIdx[k - 1]] : null, next = k < lyricIdx.length ? lineTimes[lyricIdx[k]] : null;
        if (prev && next && next.start - prev.end < beatSec * 8) {
          if (next.start - t > beatSec * 1.0) placed[lyricIdx[k - 1]].push({ ...info, wi: lineWords(lyricIdx[k - 1]) - 0.5 });
          else placed[lyricIdx[k]].push({ ...info, wi: -0.5 });
          return;
        }
        (gaps[k] = gaps[k] || []).push(info);
      }
    });
    const nearestWord = wordAt;
    const lineBars = {};
    const win = lyricIdx.map((li) => [lineTimes[li].start - tPre, lineTimes[li].end + tPost]);
    lyricIdx.forEach((li, k) => { lineBars[li] = barTimes.filter((b) => b >= win[k][0] && b <= win[k][1]).map((b) => ({ t: b, wi: nearestWord(li, b) })); });
    const barLen = barTimes.length > 1 ? (barTimes[barTimes.length - 1] - barTimes[0]) / (barTimes.length - 1) : 0;
    const gapItems = (k, chords) => {
      if (!barTimes.length) return chords.map((c) => ({ k: 'chord', c }));
      const g0 = k > 0 ? win[k - 1][1] : -Infinity, g1 = k < lyricIdx.length ? win[k][0] : Infinity;
      const first = chords[0].t, last = chords[chords.length - 1].t;
      const bs = barTimes.filter((b) => b > g0 && b < g1);
      const starts = [Math.min(first, bs[0] ?? first), ...bs.filter((b) => b > first + 1e-3)];
      const items = [];
      starts.forEach((st, i) => {
        const en = starts[i + 1] ?? Math.min(g1, st + barLen);
        const inBar = chords.filter((c) => c.t >= st - 1e-3 && c.t < en - 1e-3);
        if (!inBar.length && (st > last && (k < lyricIdx.length) && en - st < barLen * 0.75)) return;
        if (!inBar.length && st > last && k >= lyricIdx.length) return;
        items.push({ k: 'bar' });
        if (inBar.length) inBar.forEach((c) => items.push({ k: 'chord', c })); else items.push({ k: 'sim' });
      });
      items.push({ k: 'bar' });
      return items;
    };
    // build output lines: keep headers/blank; drop original chord-only lines but reuse as slots
    const out = [];
    const slotsBefore = {}; // k -> list of original chord-line positions between lyric k-1 and k
    let k = 0; const order = [];
    L.forEach((ln, i) => {
      if (ln.type === 'lyric') { if (lineTimes[i]) { order.push({ kind: 'lyric', li: i, k }); k++; } else order.push({ kind: 'lyricUntimed', li: i }); }
      else if (ln.type === 'chords') { order.push({ kind: 'slot', k, li: i }); }
      else order.push({ kind: ln.type, li: i });
    });
    const usedGap = {};
    order.forEach((o, idx) => {
      if (o.kind === 'slot') {
        if (keptRows[o.li]) { out.push({ type: 'chords', chords: keptRows[o.li] }); return; }
        const g = gaps[o.k];
        // fill: first slot for this k gets all chords unless more slots exist; split evenly by count
        const slots = order.filter((x) => x.kind === 'slot' && x.k === o.k && !keptRows[x.li]);
        const si = slots.indexOf(o);
        if (g && g.length) {
          const per = Math.ceil(g.length / slots.length);
          const part = g.slice(si * per, si * per + per);
          if (part.length) out.push({ type: 'chords', chords: part, items: gapItems(o.k, part) });
          usedGap[o.k] = true;
        }
        return;
      }
      if (o.kind === 'lyric') {
        if (gaps[o.k] && gaps[o.k].length && !usedGap[o.k]) { out.push({ type: 'chords', chords: gaps[o.k], items: gapItems(o.k, gaps[o.k]) }); usedGap[o.k] = true; }
        out.push({ type: 'lyric', li: o.li, text: L[o.li].text, words: L[o.li].words, chords: placed[o.li], bars: lineBars[o.li], start: lineTimes[o.li].start, end: lineTimes[o.li].end });
        return;
      }
      if (o.kind === 'lyricUntimed') { out.push({ type: 'lyric', li: o.li, text: L[o.li].text, words: L[o.li].words, chords: untimedPlaced[o.li] || [], untimed: true }); return; }
      if (o.kind === 'header') out.push({ type: 'header', text: L[o.li].text });
      if (o.kind === 'blank') out.push({ type: 'blank' });
    });
    const endK = lyricIdx.length;
    if (gaps[endK] && gaps[endK].length && !usedGap[endK]) out.push({ type: 'chords', chords: gaps[endK], items: gapItems(endK, gaps[endK]) });
    return out;
  }

  // per-word labels: bar marker first, then chords
  function wordLabels(ln, bars) {
    const lab = {};
    if (bars) (ln.bars || []).forEach((b) => { (lab[b.wi] = lab[b.wi] || []).push({ bar: true, t: b.t }); });
    ln.chords.forEach((c) => (lab[c.wi] = lab[c.wi] || []).push({ sym: c.sym, t: c.t }));
    Object.values(lab).forEach((a) => a.sort((x, y) => x.t - y.t || (x.bar ? -1 : 1)));
    return lab;
  }
  function itemsOf(ln, bars) { return bars && ln.items ? ln.items : ln.chords.map((c) => ({ k: 'chord', c })); }
  function toChordPro(model, bars = true, bs = '¦') {
    const tag = (a) => a.map((x) => (x.bar ? `[${bs}]` : `[${x.sym}]`)).join('');
    return model.map((ln) => {
      if (ln.type === 'blank') return '';
      if (ln.type === 'header') return ln.text;
      if (ln.type === 'chords') return itemsOf(ln, bars).map((it) => (it.k === 'bar' ? `[${bs}]` : it.k === 'sim' ? '[%]' : `[${it.c.sym}]`)).join(' ');
      const lab = wordLabels(ln, bars), W = ln.words;
      let s = '', last = 0;
      W.forEach((w, j) => {
        s += ln.text.slice(last, w.i); last = w.i + w.w.length;
        if (lab[j - 0.5]) s += tag(lab[j - 0.5]) + ' ';
        s += (lab[j] ? tag(lab[j]) : '') + w.w;
      });
      s += ln.text.slice(last);
      if (lab[W.length - 0.5]) s += ' ' + tag(lab[W.length - 0.5]);
      return s;
    }).join('\n');
  }

  function toOverLyrics(model, bars = true, bs = '¦') {
    const rows = [];
    const label = (a) => a.map((x) => (x.bar ? bs : x.sym)).join(' ');
    model.forEach((ln) => {
      if (ln.type === 'blank') return rows.push('');
      if (ln.type === 'header') return rows.push(ln.text);
      if (ln.type === 'chords') return rows.push(itemsOf(ln, bars).map((it) => (it.k === 'bar' ? bs : it.k === 'sim' ? '%' : it.c.sym)).join('  '));
      const lab = wordLabels(ln, bars), W = ln.words;
      let chordRow = '', lyricRow = '', last = 0;
      const put = (lb) => { chordRow = chordRow.padEnd(Math.max(chordRow.length, lyricRow.length)) + lb + ' '; };
      W.forEach((w, j) => {
        lyricRow += ln.text.slice(last, w.i); last = w.i + w.w.length;
        if (lab[j - 0.5]) { // chord in the gap before this word: widen the gap so it fits
          if (j > 0 && !/\s$/.test(lyricRow)) lyricRow += ' ';
          put(label(lab[j - 0.5])); lyricRow = lyricRow.padEnd(chordRow.length);
        }
        if (lab[j]) { if (chordRow.length > lyricRow.length) lyricRow = lyricRow.padEnd(chordRow.length); put(label(lab[j])); }
        lyricRow += w.w;
      });
      lyricRow += ln.text.slice(last);
      if (lab[W.length - 0.5]) { chordRow = chordRow.padEnd(lyricRow.length + 1) + label(lab[W.length - 0.5]); }
      if (Object.keys(lab).length) rows.push(chordRow.replace(/\s+$/, ''));
      rows.push(lyricRow);
    });
    return rows.join('\n');
  }

  // ---------- rhythm style suggestion ----------
  function feelFeatures(an, beats0) {
    const on = an.onset, low = an.onsetLow || an.onset, fr = an.fr, off = an.off;
    const at = (arr, t, w) => { const c = (t - off) * fr, r = Math.max(1, Math.round(w * fr)); let m = 0; for (let f = Math.round(c - r); f <= Math.round(c + r); f++) if (f >= 0 && f < arr.length) m = Math.max(m, arr[f]); return m; };
    const d = []; for (let i = 1; i < beats0.length; i++) d.push(beats0[i] - beats0[i - 1]); d.sort((x, y) => x - y);
    const L = d[d.length >> 1] || 0.5, w = Math.min(0.035, L * 0.06);
    // phase: put beats where the kick/bass hits
    let bo = 0, bs = -1;
    for (const o of [0, 0.25, 1 / 3, 0.5, 2 / 3, 0.75]) {
      let s = 0; beats0.forEach((b) => (s += at(low, b + o * L, w) + 0.3 * at(on, b + o * L, w)));
      if (s > bs * 1.08) { bs = s; bo = o; }
    }
    const beats = beats0.map((b) => b + bo * L);
    const fr_ = [0, 0.25, 1 / 3, 0.5, 2 / 3, 0.75], acc = fr_.map(() => 0);
    const strength = [], full = [];
    let n = 0;
    for (let i = 0; i + 1 < beats.length; i++) {
      const b = beats[i], Lb = beats[i + 1] - b; if (Lb <= 0) continue;
      const v = fr_.map((f) => at(on, b + f * Lb, w));
      strength.push(at(low, b, w) + 0.5 * v[0]); full.push(v[0]);
      if (v[0] + v[3] + v[4] < 0.2) continue;
      v.forEach((x, k) => (acc[k] += x)); n++;
    }
    const p = acc.map((x) => x / (n || 1)), ref = Math.max(p[0], 1e-6);
    const [p0, p14, p13, p12, p23, p34] = p.map((x) => x / ref);
    let mean = 0; strength.forEach((s) => (mean += s)); mean /= strength.length || 1;
    const fold = (k, arr = strength) => {
      let best = -1, bph = 0;
      for (let ph = 0; ph < k; ph++) {
        let a = 0, ca = 0, o = 0, co = 0;
        arr.forEach((s, i) => { if ((i - ph + k * 1000) % k === 0) { a += s; ca++; } else { o += s; co++; } });
        const v = a / (ca || 1) - o / (co || 1); if (v > best) { best = v; bph = ph; }
      }
      return { v: best / (mean || 1), ph: bph };
    };
    const g3 = fold(3);
    const q = [0, 0, 0], cq = [0, 0, 0];
    full.forEach((s, i) => { const k = ((i - g3.ph) % 3 + 3) % 3; q[k] += s; cq[k]++; });
    const qn = q.map((x, k) => x / (cq[k] || 1) / (q[0] / (cq[0] || 1) || 1));
    return { p0, p14, p13, p12, p23, p34, m2: fold(2).v, m3: g3.v, m4: fold(4).v, q1: qn[1], q2: qn[2], pulse: 60 / L };
  }

  function decide(kind, bpm, three, busy16, isXmas) {
    const r = Math.round;
    let feel, ts, pick, alt = [], why;
    if (kind === 'compound') {
      ts = '12/8'; feel = 'Triplet feel: each beat splits into three';
      if (bpm <= 78) { pick = '6/8 Slow Rock'; alt = ['Gospel', '8 Beat Ballad']; }
      else if (bpm <= 115) { pick = 'Shuffle 1'; alt = ['6/8 Slow Rock', 'Gospel']; }
      else { pick = '6/8 March'; alt = ['Shuffle 2']; }
      why = `Each beat splits into three even notes, at about ${r(bpm)} beats a minute.`;
    } else if (kind === 'swing') {
      feel = 'Swung: long-short eighth notes';
      if (three) { ts = '3/4'; pick = isXmas ? 'Christmas 3/4' : 'Jazz Waltz'; alt = [isXmas ? 'Jazz Waltz' : 'Christmas 3/4']; why = 'Three beats to a bar, with a swing.'; }
      else {
        ts = '4/4';
        if (bpm < 90) { pick = 'Slow Jazz'; alt = ['Shuffle 1', 'Gospel']; }
        else if (bpm <= 135) { pick = 'Shuffle 2'; alt = ['Swing', 'Shuffle 3']; }
        else if (bpm <= 200) { pick = 'Swing'; alt = ['Fast Jazz', 'Shuffle 3']; }
        else { pick = 'Fast Jazz'; alt = ['Swing']; }
        if (isXmas) { alt.unshift(pick); pick = 'Christmas Swing'; }
        why = `The off-beats land late (long-short), at about ${r(bpm)} BPM.`;
      }
    } else {
      feel = busy16 ? 'Straight, with busy sixteenth notes' : 'Straight eighth notes';
      if (three) { ts = '3/4'; pick = isXmas ? 'Christmas 3/4' : 'Jazz Waltz'; alt = [isXmas ? 'Jazz Waltz' : 'Christmas 3/4']; why = 'Three beats to a bar. Your list has no plain waltz, so this is the closest match.'; }
      else {
        ts = '4/4';
        if (busy16) {
          if (bpm <= 100) { pick = '16 Beat'; alt = ['8 Beat Ballad']; }
          else if (bpm <= 140) { pick = '16 Beat'; alt = ['Bossa Nova', '8 Beat']; }
          else { pick = 'Samba'; alt = ['16 Beat']; }
        } else if (bpm < 80) { pick = '8 Beat Ballad'; alt = ['8 Beat', '16 Beat']; }
        else { pick = '8 Beat'; alt = ['16 Beat', 'Kids Pop']; }
        why = `Even eighth notes at about ${r(bpm)} BPM.`;
      }
    }
    return { pick, alt: [...new Set(alt)].filter((a) => a !== pick).slice(0, 2), ts, feel, why, bpm: r(bpm) };
  }

  function suggestRhythm(an, beats, isXmas, forceThree) {
    const F = feelFeatures(an, beats);
    const subdiv = Math.max(F.p12, F.p13, F.p23, F.p14, F.p34) > 0.3;
    let res;
    if (!subdiv && F.pulse > 140) {
      // the tracker found the fastest notes: group them into the felt beat
      const g = F.m3 > F.m2 * 1.1 && F.m3 > F.m4 * 0.9 ? 3 : 2;
      if (g === 3) res = decide(F.q2 > F.q1 * 1.6 ? 'swing' : 'compound', F.pulse / 3, false, false, isXmas);
      else res = decide('straight', F.pulse / 2, false, false, isXmas);
    } else if (subdiv) {
      const trip = (F.p13 + F.p23) / 2, st = F.p12;
      const three = forceThree ?? (F.m3 > F.m4 * 1.15 && F.m3 > F.m2 * 1.05);
      if (F.p13 > st * 0.9 && F.p23 > st * 0.9 && trip > 0.35) res = decide('compound', F.pulse, false, false, isXmas);
      else if (F.p23 > st * 1.15 && F.p23 > 0.3) res = decide('swing', F.pulse, three, false, isXmas);
      else res = decide('straight', F.pulse, three, (F.p14 + F.p34) / 2 > Math.max(0.3, st * 0.7), isXmas);
    } else {
      const three = forceThree ?? (F.m3 > F.m4 * 1.15 && F.m3 > F.m2 * 1.05);
      res = decide('straight', F.pulse, three, false, isXmas);
    }
    res.F = F; res.pulse = Math.round(F.pulse);
    return res;
  }


  // ---------- bars ----------
  // Bars follow the time signature; chord changes (tapped ones count most) decide where bar 1 starts.
  function barBeatsFor(ts, gridBpm) {
    const fast = gridBpm > 150; // grid is counting eighth notes
    if (ts === '3/4') return fast ? 6 : 3;
    if (ts === '6/8') return fast ? 6 : 2;
    if (ts === '12/8') return fast ? 12 : 4;
    return fast ? 8 : 4;
  }
  function findBars(beats, chordTimes, opts = {}) {
    const d = []; for (let i = 1; i < beats.length; i++) d.push(beats[i] - beats[i - 1]); d.sort((a, b) => a - b);
    const L = d[d.length >> 1] || 0.5, bpm = 60 / L;
    const w = opts.weights || chordTimes.map(() => 1);
    const near = (t) => { let lo = 0, hi = beats.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (beats[m] <= t) lo = m; else hi = m; } const i = Math.abs(beats[lo] - t) <= Math.abs(beats[hi] - t) ? lo : hi; return Math.abs(beats[i] - t) <= 0.3 * L ? i : -1; };
    const idx = chordTimes.map(near);
    let tot = 0; w.forEach((x, k) => { if (idx[k] >= 0) tot += x; });
    const fit = (B) => { let best = -1, ph = 0; for (let p = 0; p < B; p++) { let h = 0; idx.forEach((i, k) => { if (i >= 0 && ((i - p) % B + B) % B === 0) h += w[k]; }); if (h > best) { best = h; ph = p; } } return { B, best, ph, r: tot ? best / tot : 0 }; };
    let F = fit(opts.B || barBeatsFor(opts.ts, bpm)), corrected = false;
    if (!opts.B) {
      // most songs change chord on the first beat of a bar: if the chord changes clearly fit
      // the other common meter better, trust them over the rhythm-based guess
      const ALT = { 4: 3, 3: 4, 8: 6, 6: 8 }, alt = ALT[F.B];
      if (alt && opts.ts !== '6/8' && opts.ts !== '12/8') { const G = fit(alt); if (G.r >= 0.5 && G.r > F.r * 1.2 + 0.05) { F = G; corrected = true; } }
    }
    const B = F.B, best = F.best, ph = F.ph;
    const phase = (((ph + (opts.shift || 0)) % B) + B) % B;
    const times = beats.filter((_, i) => i % B === phase);
    return { B, phase, times, rate: tot ? best / tot : 0, corrected };
  }

  function describeTempo(an, beatBpm) {
    const L = an.local; if (!L.length) return { label: Math.round(beatBpm) + ' BPM', steady: true };
    const cl = L.map((l) => l.clarity).sort((x, y) => x - y);
    if (cl[cl.length >> 1] < 0.15) return { label: 'Free / no steady beat', steady: false };
    const g = beatBpm, P = 60 * an.fr / an.period;
    const fold = (b) => { let x = b; while (x > P * 1.4) x /= 2; while (x < P / 1.4) x *= 2; return x; };
    const raw = L.map((l) => fold(l.bpm));
    const sm = raw.map((_, i) => { const w = raw.slice(Math.max(0, i - 2), i + 3).sort((x, y) => x - y); return w[w.length >> 1]; });
    const q = (arr, p) => { const a = arr.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(p * a.length))]; };
    const n = sm.length, part = (k) => q(sm.slice(Math.floor(n * k / 3), Math.max(Math.floor(n * k / 3) + 1, Math.floor(n * (k + 1) / 3))), 0.5) * g / P;
    const [a, b, c] = [part(0), part(1), part(2)];
    const lo = q(sm, 0.1) * g / P, hi = q(sm, 0.9) * g / P, r = Math.round;
    const trend = Math.max(a, b, c) / Math.min(a, b, c) >= 1.08;
    if (!trend && hi / lo < 1.12) return { label: r(g) + ' BPM', steady: true };
    let shape;
    if (!trend) shape = `drifts between about ${r(lo)} and ${r(hi)}`;
    else if (b > a * 1.05 && b > c * 1.05) shape = `starts around ${r(a)}, builds to about ${r(b)}, then eases back to ${r(c)}`;
    else if (b < a * 0.95 && b < c * 0.95) shape = `starts around ${r(a)}, slows to about ${r(b)} in the middle, ends around ${r(c)}`;
    else if (a < c) shape = `starts around ${r(a)} and speeds up to about ${r(c)}`;
    else shape = `starts around ${r(a)} and slows to about ${r(c)}`;
    return { label: 'Varies', detail: shape + ' BPM', steady: false };
  }

  function hasPercussion(an) { return an.percu.share >= 0.32; }


  // ---------- line timings from a transcript (SRT/VTT) ----------
  function parseSubs(text) {
    const out = [], re = /(\d+):(\d\d):(\d\d)[,.](\d{1,3})\s*-->\s*(\d+):(\d\d):(\d\d)[,.](\d{1,3})[^\n]*\n([\s\S]*?)(?=\n\s*\n|\n\d+\s*\n\d|$)/g;
    const sec = (h, m, s, ms) => +h * 3600 + +m * 60 + +s + +ms.padEnd(3, '0') / 1000;
    let m; while ((m = re.exec(text.replace(/\r/g, '')))) {
      const body = m[9].split('\n').filter((l) => !/^\d+$/.test(l.trim()) && !/-->/.test(l)).join(' ').trim();
      if (body && !/transcribed with/i.test(body)) out.push({ t0: sec(m[1], m[2], m[3], m[4]), t1: sec(m[5], m[6], m[7], m[8]), text: body });
    }
    return out;
  }
  const NUMW = { 0: 'zero', 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 20: 'twenty', 30: 'thirty', 40: 'forty', 50: 'fifty', 60: 'sixty', 70: 'seventy', 80: 'eighty', 90: 'ninety' };
  const spellNum = (n) => { n = +n; if (n <= 10 || (n < 100 && n % 10 === 0)) return NUMW[n] || String(n); if (n < 20) return ['eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'][n - 11]; if (n < 100) return NUMW[n - (n % 10)] + ' ' + NUMW[n % 10]; return String(n); };
  const norm = (w) => w.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '');
  const toks = (s) => s.replace(/\b\d{1,2}\b/g, (d) => spellNum(d)).split(/[\s\-–—]+/).map(norm).filter(Boolean);
  function lev(a, b) { if (a === b) return 0; const d = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { let p = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; } } return d[b.length]; }
  // returns { [lineIdx]: {start, end} } for chart lyric lines that could be matched
  function linesFromTranscript(chart, segs) {
    const T = [];
    segs.forEach((s) => {
      const ws = toks(s.text); if (!ws.length) return;
      const syl = ws.map((w) => countSyl(w) || 1), tot = syl.reduce((a, b) => a + b, 0);
      let acc = 0; ws.forEach((w, i) => { const a = s.t0 + (s.t1 - s.t0) * acc / tot; acc += syl[i]; T.push({ w, t0: a, t1: s.t0 + (s.t1 - s.t0) * acc / tot }); });
    });
    const C = [];
    chart.lines.forEach((ln, li) => { if (ln.type === 'lyric') toks(ln.text).forEach((w, k, arr) => C.push({ w, li, first: k === 0, last: k === arr.length - 1 })); });
    const n = C.length, m = T.length, G = -0.6;
    const sc = (a, b) => { if (a === b) return 2; const d = lev(a, b), L = Math.max(a.length, b.length); return d <= Math.max(1, L * 0.34) ? 1.2 : -1; };
    const S = new Float32Array((n + 1) * (m + 1)), P = new Uint8Array((n + 1) * (m + 1)), ix = (i, j) => i * (m + 1) + j;
    for (let i = 1; i <= n; i++) { S[ix(i, 0)] = i * G; P[ix(i, 0)] = 1; }
    for (let j = 1; j <= m; j++) { S[ix(0, j)] = 0; P[ix(0, j)] = 2; } // transcript may start anywhere
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
      const d = S[ix(i - 1, j - 1)] + sc(C[i - 1].w, T[j - 1].w), u = S[ix(i - 1, j)] + G, l = S[ix(i, j - 1)] + (i === n ? 0 : G);
      if (d >= u && d >= l) { S[ix(i, j)] = d; P[ix(i, j)] = 0; } else if (u >= l) { S[ix(i, j)] = u; P[ix(i, j)] = 1; } else { S[ix(i, j)] = l; P[ix(i, j)] = 2; }
    }
    const match = new Array(n).fill(-1); let i = n, j = m;
    while (i > 0 && j > 0) { const p = P[ix(i, j)]; if (p === 0) { if (sc(C[i - 1].w, T[j - 1].w) > 0) match[i - 1] = j - 1; i--; j--; } else if (p === 1) i--; else j--; }
    const res = {}, perLine = {};
    C.forEach((c, k) => { (perLine[c.li] = perLine[c.li] || []).push(k); });
    let matched = 0;
    Object.entries(perLine).forEach(([li, ks]) => {
      const hit = ks.filter((k) => match[k] >= 0); matched += hit.length;
      if (!hit.length || hit.length < Math.min(2, ks.length) * 0.5) return;
      const f = hit[0], l = hit[hit.length - 1];
      const avg = (T[match[l]].t1 - T[match[f]].t0) / Math.max(1, l - f + 1);
      const start = T[match[f]].t0 - (f - ks[0]) * avg, end = T[match[l]].t1 + (ks[ks.length - 1] - l) * avg;
      res[li] = { start: Math.max(0, start), end: Math.max(end, start + 0.3), conf: hit.length / ks.length };
    });
    return { lines: res, matched, total: n };
  }

  // short fingerprint of a lyric line (no text is stored), used to match timings to an edited chart
  function lineKey(text) {
    const s = text.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
    let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(16).padStart(8, '0');
  }

  // ---------- time a chart's chords from a recognized chord timeline (madmom) ----------
  // heard: [[t0, t1, 'D'|'Dm'], ...]; lineTimes: { lineIdx: {start, end} }. Returns { k: time } for chords it could match.
  function timeChordsFromHeard(chart, heard, lineTimes) {
    const seq = chart.seq, L = chart.lines;
    const isMin = (s) => /^[A-G][#b♯♭]?(m(?!aj)|min|-)/.test(s);
    const H = heard.filter((h) => h[2] && h[2] !== 'N').map(([t0, t1, s]) => ({ t0, t1, s, c: parseChord(s) })).filter((h) => h.c);
    const tri = (c) => new Set(c.w.map((v, i) => (v >= 0.79 ? i : -1)).filter((i) => i >= 0));
    const sc0 = (sym, h) => { const A = parseChord(sym); if (!A) return -1; if (A.root === h.c.root && isMin(sym) === isMin(h.s)) return 2; if (A.root === h.c.root) return 1; let sh = 0; const tb = tri(h.c); tri(A).forEach((x) => { if (tb.has(x)) sh++; }); return sh >= 2 ? 0.2 : -1; };
    const win = seq.map((c) => {
      if (lineTimes[c.li]) return [lineTimes[c.li].start - 1.5, lineTimes[c.li].end + 1.0];
      let lo = -1, hi = 1e9;
      for (let li = c.li - 1; li >= 0; li--) if (lineTimes[li]) { lo = lineTimes[li].end - 0.5; break; }
      for (let li = c.li + 1; li < L.length; li++) if (lineTimes[li]) { hi = lineTimes[li].start + 0.5; break; }
      return [lo, hi];
    });
    const sc = (i, j) => (H[j].t0 < win[i][0] || H[j].t0 > win[i][1] ? -5 : sc0(seq[i].sym, H[j]));
    const n = seq.length, m = H.length, G = -0.7;
    if (!n || !m) return {};
    const S = Array.from({ length: n + 1 }, () => new Float64Array(m + 1)), P = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1));
    for (let i = 1; i <= n; i++) { S[i][0] = i * G; P[i][0] = 1; }
    for (let j = 1; j <= m; j++) { S[0][j] = j * G * 0.5; P[0][j] = 2; }
    for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
      const d = S[i - 1][j - 1] + sc(i - 1, j - 1), u = S[i - 1][j] + G, l = S[i][j - 1] + G * 0.5;
      if (d >= u && d >= l) { S[i][j] = d; P[i][j] = 0; } else if (u >= l) { S[i][j] = u; P[i][j] = 1; } else { S[i][j] = l; P[i][j] = 2; }
    }
    const out = {}; let i = n, j = m;
    while (i > 0 && j > 0) { const p = P[i][j]; if (p === 0) { if (sc(i - 1, j - 1) >= 1) out[i - 1] = H[j - 1].t0; i--; j--; } else if (p === 1) i--; else j--; }
    return out;
  }

  const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  return { timeChordsFromHeard, lineKey, parseSubs, linesFromTranscript, findBars, describeTempo, hasPercussion, suggestRhythm, feelFeatures, parseChord, parseChart, countSyl, analyze, segments, align, place, toChordPro, toOverLyrics, NAMES, trackBeats };
})();
if (typeof module !== 'undefined') module.exports = CT;
