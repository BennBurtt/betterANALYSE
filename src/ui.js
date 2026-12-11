{
  const $ = id => document.getElementById(id);
  const cs = getComputedStyle(document.documentElement);
  const V = n => cs.getPropertyValue(n).trim();
  const COL = { bg: V('--bg'), ink: V('--ink'), dim: V('--dim'), grid: V('--grid'), l: V('--l'), r: V('--r'), m: V('--m'), s: V('--s'), anti: V('--anti'), ok: V('--ok'), warn: V('--warn') };
  const hexRGB = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const BG = hexRGB(COL.bg);
  const FONT = '600 12px "Barlow Semi Condensed", "Arial Narrow", sans-serif';
  const fr = (v, d = 1) => !isFinite(v) ? '−∞' : (v < 0 ? '−' : '') + Math.abs(v).toFixed(d);
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };

  /* spectrogram palette */
  const CMAP = new Uint8ClampedArray(256 * 3);
  {
    const st = [[0, BG], [0.16, [16, 34, 78]], [0.38, [18, 104, 168]], [0.6, [56, 196, 204]], [0.8, [232, 220, 132]], [1, [255, 255, 246]]];
    for (let i = 0; i < 256; i++) {
      const t = i / 255; let j = 0; while (t > st[j + 1][0]) j++;
      const a = st[j], b = st[j + 1], u = (t - a[0]) / (b[0] - a[0]);
      for (let c = 0; c < 3; c++) CMAP[i * 3 + c] = a[1][c] + (b[1][c] - a[1][c]) * u;
    }
  }

  /* extra spectrogram colour maps */
  const mkMap = st => { const m = new Uint8ClampedArray(768); for (let i = 0; i < 256; i++) { const t = i / 255; let j = 0; while (t > st[j + 1][0]) j++; const a = st[j], b = st[j + 1], u = (t - a[0]) / (b[0] - a[0]); for (let c = 0; c < 3; c++) m[i * 3 + c] = a[1][c] + (b[1][c] - a[1][c]) * u; } return m; };
  const SGMAPS = {
    ice: CMAP,
    fire: mkMap([[0, BG], [0.2, [60, 8, 40]], [0.42, [150, 20, 40]], [0.62, [226, 90, 20]], [0.82, [250, 200, 60]], [1, [255, 255, 235]]]),
    spec: mkMap([[0, BG], [0.14, [40, 10, 90]], [0.3, [20, 60, 200]], [0.46, [20, 180, 200]], [0.62, [60, 210, 80]], [0.78, [240, 220, 40]], [0.9, [250, 110, 30]], [1, [255, 40, 40]]]),
    green: mkMap([[0, BG], [0.3, [10, 70, 30]], [0.6, [40, 170, 70]], [0.85, [150, 240, 140]], [1, [240, 255, 235]]]),
    mono: mkMap([[0, BG], [1, [245, 248, 252]]])
  };

  /* ================= Channel formats =================
     Canonical names in ITU-R BS.2051 / SMPTE ST 2036-2 order (the Dolby Atmos renderer's output order).
     5.x uses Ls/Rs; 7.x and above use side (Lss/Rss) and rear (Lrs/Rrs) surrounds. */
  const LAYOUTS = {
    '2.0': ['L', 'R'], '2.1': ['L', 'R', 'LFE'], '3.0': ['L', 'R', 'C'], '3.1': ['L', 'R', 'C', 'LFE'],
    '4.0': ['L', 'R', 'Ls', 'Rs'], '4.1': ['L', 'R', 'LFE', 'Ls', 'Rs'],
    '5.0': ['L', 'R', 'C', 'Ls', 'Rs'], '5.1': ['L', 'R', 'C', 'LFE', 'Ls', 'Rs'],
    '7.0': ['L', 'R', 'C', 'Lss', 'Rss', 'Lrs', 'Rrs'], '7.1': ['L', 'R', 'C', 'LFE', 'Lss', 'Rss', 'Lrs', 'Rrs'],
    '5.1.2': ['L', 'R', 'C', 'LFE', 'Ls', 'Rs', 'Ltm', 'Rtm'], '5.1.4': ['L', 'R', 'C', 'LFE', 'Ls', 'Rs', 'Ltf', 'Rtf', 'Ltr', 'Rtr'],
    '7.1.2': ['L', 'R', 'C', 'LFE', 'Lss', 'Rss', 'Lrs', 'Rrs', 'Ltm', 'Rtm'],
    '7.1.4': ['L', 'R', 'C', 'LFE', 'Lss', 'Rss', 'Lrs', 'Rrs', 'Ltf', 'Rtf', 'Ltr', 'Rtr'],
    '9.1.4': ['L', 'R', 'C', 'LFE', 'Lss', 'Rss', 'Lrs', 'Rrs', 'Lw', 'Rw', 'Ltf', 'Rtf', 'Ltr', 'Rtr'],
    '9.1.6': ['L', 'R', 'C', 'LFE', 'Lss', 'Rss', 'Lrs', 'Rrs', 'Lw', 'Rw', 'Ltf', 'Rtf', 'Ltm', 'Rtm', 'Ltr', 'Rtr'],
  };
  const AUTO = { 2: '2.0', 3: '3.0', 4: '4.0', 5: '5.0', 6: '5.1', 7: '7.0', 8: '7.1', 10: '7.1.2', 12: '7.1.4', 14: '9.1.4', 16: '9.1.6' };
  // channel orders: ITU/SMPTE as listed; Film (Pro Tools) puts fronts L C R first and LFE after the surrounds; DTS: L R Ls Rs C LFE
  const FILM = ['L', 'C', 'R', 'Lw', 'Rw', 'Ls', 'Rs', 'Lss', 'Rss', 'Lrs', 'Rrs', 'LFE', 'Ltf', 'Rtf', 'Ltm', 'Rtm', 'Ltr', 'Rtr'];
  const DTS = ['L', 'R', 'Ls', 'Rs', 'Lss', 'Rss', 'Lrs', 'Rrs', 'C', 'LFE', 'Lw', 'Rw', 'Ltf', 'Rtf', 'Ltm', 'Rtm', 'Ltr', 'Rtr'];
  const ordered = (lay, ord) => ord === 'itu' ? lay.slice() : (ord === 'film' ? FILM : DTS).filter(n => lay.includes(n));
  // azimuths (degrees, + = right), after ITU-R BS.2051; tops are drawn on an inner ring
  const AZ = { C: 0, L: -30, R: 30, Lw: -60, Rw: 60, Ls: -110, Rs: 110, Lss: -90, Rss: 90, Lrs: -135, Rrs: 135, Ltf: -45, Rtf: 45, Ltm: -90, Rtm: 90, Ltr: -135, Rtr: 135 };
  const TOP = new Set(['Ltf', 'Rtf', 'Ltm', 'Rtm', 'Ltr', 'Rtr']);

  /* Fold-down to 5.1 (L R C LFE Ls Rs), used for loudness and as the first step of the L/R downmix.
     - 7.x side + rear surrounds: Ls = Lss + Lrs, Rs = Rss + Rrs (Dolby "standard" 7.1→5.1 downmix, 0 dB each).
     - wides and heights: no fixed matrix is published (the Dolby Atmos renderer re-renders spatially);
       approximation used here: Lw → L and Ls at −3 dB each, Ltf → L −3 dB, Ltr → Ls −3 dB, Ltm → L and Ls at −6 dB each.
     L/R downmix (Lo/Ro, ITU-R BS.775 / Dolby): Lo = L + 0.707·C + 0.707·Ls, Ro = R + 0.707·C + 0.707·Rs; LFE excluded. */
  const H3 = Math.SQRT1_2;
  const TO51 = {
    L: { L: 1 }, R: { R: 1 }, C: { C: 1 }, LFE: { LFE: 1 }, Ls: { Ls: 1 }, Rs: { Rs: 1 },
    Lss: { Ls: 1 }, Rss: { Rs: 1 }, Lrs: { Ls: 1 }, Rrs: { Rs: 1 },
    Lw: { L: H3, Ls: H3 }, Rw: { R: H3, Rs: H3 },
    Ltf: { L: H3 }, Rtf: { R: H3 }, Ltm: { L: 0.5, Ls: 0.5 }, Rtm: { R: 0.5, Rs: 0.5 }, Ltr: { Ls: H3 }, Rtr: { Rs: H3 },
  };
  const LORO = { L: [1, 0], R: [0, 1], C: [H3, H3], Ls: [H3, 0], Rs: [0, H3], LFE: [0, 0] };

  let layName = '2.0', chNames = ['L', 'R'], nIn = 2;
  const chIdx = n => chNames.indexOf(n);
  function m51(name) { const v = {}; for (const [k, g] of Object.entries(TO51[name] || {})) v[k] = g; return v; }
  // weights (per input channel) of a 5.1 bus channel
  function bus51(bus) { const w = new Float32Array(nIn); chNames.forEach((n, i) => { const g = m51(n)[bus]; if (g) w[i] = g; }); return w; }
  function dmxWeights() {
    const wL = new Float32Array(nIn), wR = new Float32Array(nIn);
    chNames.forEach((n, i) => { for (const [b, g] of Object.entries(m51(n))) { const lr = LORO[b]; if (lr) { wL[i] += g * lr[0]; wR[i] += g * lr[1]; } } });
    return { wL, wR };
  }
  /* analysis sources: L/R downmix, every stereo pair present, centre and LFE alone */
  const PAIRS = [['L', 'R'], ['Ls', 'Rs'], ['Lss', 'Rss'], ['Lrs', 'Rrs'], ['Lw', 'Rw'], ['Ltf', 'Rtf'], ['Ltm', 'Rtm'], ['Ltr', 'Rtr']];
  function sourceList() {
    const out = [{ id: 'dmx', name: chNames.length > 2 ? 'L/R downmix' : 'L/R' }];
    if (chNames.length > 2) for (const [a, b] of PAIRS) if (chIdx(a) >= 0 && chIdx(b) >= 0) out.push({ id: a + '|' + b, name: a + ' / ' + b });
    for (const m of ['C', 'LFE']) if (chIdx(m) >= 0) out.push({ id: m, name: m + ' only' });
    return out;
  }
  function sourceWeights(id) {
    if (id === 'dmx' || !sourceList().some(s => s.id === id)) return dmxWeights();
    const wL = new Float32Array(nIn), wR = new Float32Array(nIn);
    if (id.includes('|')) { const [a, b] = id.split('|'); wL[chIdx(a)] = 1; wR[chIdx(b)] = 1; } else { wL[chIdx(id)] = 1; wR[chIdx(id)] = 1; }
    return { wL, wR };
  }
  // loudness: stereo measured directly; anything wider is measured on its 5.1 fold-down (L R C Ls Rs, LFE excluded)
  let loudRows = [], loudNote = '';
  function buildLoudness() {
    if (layName === '2.0') { loudRows = [{ w: 1, v: bus51('L') }, { w: 1, v: bus51('R') }]; loudNote = 'Measured on L R (BS.1770-4).'; }
    else {
      loudRows = [['L', 1], ['R', 1], ['C', 1], ['Ls', 1.41], ['Rs', 1.41]].map(([b, w]) => ({ w, v: bus51(b) })).filter(r => r.v.some(x => x));
      const direct = ['3.0', '4.0', '5.0', '5.1'].includes(layName);
      loudNote = (direct ? `Measured on ${layName}` : `Measured on the 5.1 fold-down of ${layName}`) + ' (BS.1770-4: L/R/C ×1.0, surrounds ×1.41, LFE excluded' + (direct ? ').' : '; Atmos loudness and true peak are measured on a 5.1 re-render).');
    }
  }

  /* ================= Analysis state ================= */
  const FMIN = 20, FMAX = 20000, LSP = Math.log(FMAX / FMIN);
  const fAt = t => FMIN * Math.exp(LSP * t), tOf = f => Math.log(f / FMIN) / LSP;
  const RING = 1 << 17, G = 480;
  const GF = Float64Array.from({ length: G }, (_, i) => fAt(i / (G - 1)));
  let fs = 48000, N = 8192, loud, corr, nb = N / 2 + 1, df = fs / N;
  let chR = [new Float32Array(RING), new Float32Array(RING)], wpos = 0, total = 0, anaPos = 0;
  const bufL = new Float32Array(16384), bufR = new Float32Array(16384), vL = new Float32Array(4096), vR = new Float32Array(4096);
  let pairCorr = [], chOff = 0;
  const buildPairs = () => { pairCorr = PAIRS.map(([l, r]) => ({ l, r, a: chIdx(l), b: chIdx(r), lr: 0, ll: 0, rr: 0 })).filter(p => p.a >= 0 && p.b >= 0); };
  // correlation of the pair a channel belongs to; null when it has no pair or no signal
  const pairOf = name => { const p = pairCorr.find(q => q.l === name || q.r === name); if (!p || p.ll + p.rr < 1e-7 * fs * (corr.tau || 0.3)) return null; return p.lr / Math.sqrt(p.ll * p.rr + 1e-30); };
  let sfTau = 0.3, chMs = new Float64Array(2), chPeak = new Float64Array(2), chDisp = new Float64Array(2).fill(-120), meterT = 0; // per-channel mean square (≈300 ms) for the sound field
  let DMX = dmxWeights();
  // aliases used by the panorama: L/R downmix spectrum
  let pL = new Float64Array(nb), pR = new Float64Array(nb);
  // low-frequency analyser on the downmix: low-passed, decimated, long FFT (~1.5 Hz/bin) below LOWSPLIT
  const NBF = { min: 20, max: 20000 };
  const nT = f => Math.log(f / NBF.min) / Math.log(NBF.max / NBF.min);
  const LOWSPLIT = 250, NL = 4096, DRING = 1 << 15;
  let D = 8, fsl = 6000, specL, nbl, dfl, lpL, lpR, lowOK = false, dcount = 0, dpos = 0, dtotal = 0, lowF = null;
  const dL = new Float32Array(DRING), dR = new Float32Array(DRING), lbL = new Float32Array(NL), lbR = new Float32Array(NL);
  let smM = null, smL = null, nebClear = true;
  function lowpass(fc, fsr, Q) {
    const w = 2 * Math.PI * fc / fsr, c = Math.cos(w), al = Math.sin(w) / (2 * Q), a0 = 1 + al;
    return [(1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0, -2 * c / a0, (1 - al) / a0];
  }
  const anaRate = () => Math.round((+$('fpsT').value || 120) * 1.5);

  /* spectra are computed once per analysis tick per source and shared by every panel that uses it */
  const anaCache = new Map();
  function getAna(id) {
    let a = anaCache.get(id);
    if (!a || a.N !== N || a.fs !== fs) {
      const w = sourceWeights(id), spec = new ENG.StereoSpectrum(N, fs), n = spec.nb;
      a = { id, N, fs, w, spec, end: -1, pL: new Float64Array(n), pR: new Float64Array(n), cx: new Float64Array(n), pM: new Float64Array(n), pS: new Float64Array(n),
        cL: new Float64Array(n + 1), cR: new Float64Array(n + 1), cM: new Float64Array(n + 1), cS: new Float64Array(n + 1) };
      anaCache.set(id, a);
    }
    return a;
  }
  function computeAna(a, end) {
    if (a.end === end) return a;
    a.end = end;
    const { wL, wR } = a.w, nch = Math.min(nIn, wL.length);
    let p = (wpos - (total - end) - N) & (RING - 1);
    for (let i = 0; i < N; i++) {
      let l = 0, r = 0;
      for (let c = 0; c < nch; c++) { const x = chR[c][p]; if (wL[c]) l += wL[c] * x; if (wR[c]) r += wR[c] * x; }
      bufL[i] = l; bufR[i] = r; p = (p + 1) & (RING - 1);
    }
    a.spec.compute(bufL.subarray(0, N), bufR.subarray(0, N));
    const { Lr, Li, Rr, Ri } = a.spec, n = a.spec.nb;
    for (let k = 0; k < n; k++) {
      const pl = Lr[k] * Lr[k] + Li[k] * Li[k], pr = Rr[k] * Rr[k] + Ri[k] * Ri[k];
      a.pL[k] = pl; a.pR[k] = pr; a.cx[k] = Lr[k] * Rr[k] + Li[k] * Ri[k];
      const mr = Lr[k] + Rr[k], mi = Li[k] + Ri[k], sr = Lr[k] - Rr[k], si = Li[k] - Ri[k];
      a.pM[k] = (mr * mr + mi * mi) / 4; a.pS[k] = (sr * sr + si * si) / 4;
      a.cL[k + 1] = a.cL[k] + pl; a.cR[k + 1] = a.cR[k] + pr; a.cM[k + 1] = a.cM[k] + a.pM[k]; a.cS[k + 1] = a.cS[k] + a.pS[k];
    }
    return a;
  }
  // mean power between lo and hi (Hz) from cumulative sums: fractional edges, no staircase
  function avgC(C, p, lo, hi) {
    const b0 = Math.max(0, Math.min(nb - 1e-9, lo / df + 0.5)), b1 = Math.max(0, Math.min(nb - 1e-9, hi / df + 0.5));
    if (b1 - b0 < 1e-9) return p[Math.min(nb - 1, Math.floor(b0))];
    const j0 = Math.floor(b0), j1 = Math.floor(b1);
    return ((C[j1] + (b1 - j1) * p[j1]) - (C[j0] + (b0 - j0) * p[j0])) / (b1 - b0);
  }
  const H96 = Math.pow(2, 1 / 96), GPO = (G - 1) / Math.log2(FMAX / FMIN);
  const kernCache = new Map();
  function gaussKernel(oct) {
    if (kernCache.has(oct)) return kernCache.get(oct);
    const sig = Math.max(0.6, oct * GPO / 2.355), R = Math.ceil(sig * 3), k = new Float64Array(2 * R + 1);
    for (let j = -R; j <= R; j++) k[j + R] = Math.exp(-(j * j) / (2 * sig * sig));
    kernCache.set(oct, k); return k;
  }

  function initEngines(keepMeters) {
    nb = N / 2 + 1; df = fs / N;
    chR = Array.from({ length: nIn }, () => new Float32Array(RING)); chMs = new Float64Array(nIn); chPeak = new Float64Array(nIn); chDisp = new Float64Array(nIn).fill(-120);
    DMX = dmxWeights(); buildLoudness(); anaCache.clear();
    if (!keepMeters || !loud || loud.fs !== fs || loud.w.length !== loudRows.length) { loud = new ENG.Loudness(fs, loudRows.map(r => r.w)); corr = new ENG.Correlation(fs); corr.tau = +$('sfct').value; }
    D = Math.max(2, Math.round(fs / 6000)); fsl = fs / D;
    specL = new ENG.StereoSpectrum(NL, fsl); nbl = specL.nb; dfl = specL.df;
    lpL = new Float64Array(nbl); lpR = new Float64Array(nbl); lowOK = false;
    const lp = [0.5176, 0.7071, 1.9319].map(Q => lowpass(fsl * 0.13, fs, Q));
    lowF = { L: lp.map(c => new ENG.Biquad(c)), R: lp.map(c => new ENG.Biquad(c)) };
    dL.fill(0); dR.fill(0); dcount = dpos = dtotal = 0;
    smM = new Float32Array(nb).fill(-120); smL = new Float32Array(nbl).fill(-120); nebClear = true;
    wpos = total = anaPos = 0;
    for (const p of panels.values()) p.reset && p.reset();
    showRes();
  }
  function showRes() { $('res').textContent = `${fs / 1000} kHz · ${nIn} ch in · FFT ${N} · ${fr(df)} Hz/bin · low end ${fr(fs / D / NL, 2)} Hz/bin below ${LOWSPLIT} Hz · ${anaRate()} analyses/s`; }

  /* ================= Input: interleaved frames, any channel count ================= */
  let blk = { n: 0 };
  function ensureBlk(n) {
    if (blk.n >= n && blk.rows === loudRows.length) return;
    blk = { n, rows: loudRows.length, l: new Float32Array(n), r: new Float32Array(n), dl: new Float32Array(n), dr: new Float32Array(n), m: loudRows.map(() => new Float32Array(n)) };
  }
  function onFrames(x, nch) {
    if (matRoutes) { x = matApply(x, nch); nch = chNames.length; }
    const n = Math.floor(x.length / nch); if (!n) return;
    ensureBlk(n);
    const use = Math.min(nch, nIn), { wL, wR } = DMX, rows = loudRows, fl = lowF.L, fr2 = lowF.R, ms = new Float64Array(use);
    for (let i = 0, o = 0; i < n; i++, o += nch) {
      let l = 0, r = 0;
      for (let c = 0; c < use; c++) { const v = x[o + c]; chR[c][wpos] = v; ms[c] += v * v; const av = v < 0 ? -v : v; if (av > chPeak[c]) chPeak[c] = av; l += wL[c] * v; r += wR[c] * v; }
      for (let c = use; c < nIn; c++) chR[c][wpos] = 0;
      for (let k = 0; k < rows.length; k++) { const w = rows[k].v; let s = 0; for (let c = 0; c < use; c++) if (w[c]) s += w[c] * x[o + c]; blk.m[k][i] = s; }
      blk.l[i] = l; blk.r[i] = r;
      wpos = (wpos + 1) & (RING - 1);
      const dl = fl[2].run(fl[1].run(fl[0].run(l))), dr = fr2[2].run(fr2[1].run(fr2[0].run(r)));
      if (++dcount >= D) { dcount = 0; dL[dpos] = dl; dR[dpos] = dr; dpos = (dpos + 1) & (DRING - 1); dtotal++; }
    }
    total += n;
    const a = Math.exp(-n / (sfTau * fs));
    for (let c = 0; c < use; c++) chMs[c] = chMs[c] * a + (ms[c] / n) * (1 - a);
    // correlation of each left/right pair (L/R, surrounds, wides, tops), same integration as the main meter
    const ap = Math.exp(-n / ((corr.tau || 0.3) * fs));
    for (const pc of pairCorr) {
      const iL = pc.a, iR = pc.b; if (iL >= use || iR >= use) continue; let lr = 0, ll = 0, rr = 0;
      for (let i = 0, o = 0; i < n; i++, o += nch) { const u = x[o + iL], v = x[o + iR]; lr += u * v; ll += u * u; rr += v * v; }
      pc.lr = pc.lr * ap + lr; pc.ll = pc.ll * ap + ll; pc.rr = pc.rr * ap + rr;
    }
    if (rows.length) loud.push(blk.m.map(b => b.subarray(0, n)));
    corr.push(blk.l.subarray(0, n), blk.r.subarray(0, n));
  }
  function readDmx(end, n, oL, oR) {
    const { wL, wR } = DMX; let p = (wpos - (total - end) - n) & (RING - 1);
    for (let i = 0; i < n; i++) { let l = 0, r = 0; for (let c = 0; c < nIn; c++) { const v = chR[c][p]; l += wL[c] * v; r += wR[c] * v; } oL[i] = l; oR[i] = r; p = (p + 1) & (RING - 1); }
  }

  /* ================= Scheduling: one analysis every fs / rate samples ================= */
  function pump() {
    if (total < N) return 0;
    const hop = Math.max(64, Math.round(fs / anaRate()));
    if (anaPos < N - hop) anaPos = N - hop;
    if (total - anaPos > fs * 0.5) anaPos = total - hop;
    let n = 0;
    // at most 8 analyses per frame: if the Mac falls behind, skip ahead instead of piling up work
    if (total - anaPos > hop * 8) anaPos = total - hop * 8;
    while (anaPos + hop <= total) { anaPos += hop; analyze(anaPos, hop / fs); n++; }
    return n;
  }
  let nebFresh = false;
  function analyze(end, dt) {
    // panorama: L/R downmix
    const dm = computeAna(getAna('dmx'), end);
    pL = dm.pL; pR = dm.pR;
    if (dtotal >= NL) {
      let p = (dpos - NL) & (DRING - 1);
      for (let i = 0; i < NL; i++) { lbL[i] = dL[p]; lbR[i] = dR[p]; p = (p + 1) & (DRING - 1); }
      specL.compute(lbL, lbR);
      for (let k = 0; k < nbl; k++) { const a = specL.Lr[k], b = specL.Li[k], c = specL.Rr[k], d2 = specL.Ri[k]; lpL[k] = a * a + b * b; lpR[k] = c * c + d2 * d2; }
      lowOK = true;
    }
    { const a = 1 - Math.exp(-dt / 0.35);
      for (let k = 0; k < nb; k++) smM[k] += (10 * Math.log10(pL[k] + pR[k] + 1e-20) - smM[k]) * a;
      if (lowOK) for (let k = 0; k < nbl; k++) smL[k] += (10 * Math.log10(lpL[k] + lpR[k] + 1e-20) - smL[k]) * a; }
    nebFresh = true;
    for (const p of panels.values()) if (p.analyze) { try { p.analyze(end, dt); } catch (e) { console.error(e); } }
  }

  /* ================= Canvas helpers ================= */
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);
  function fit(cv, s) {
    const r = cv.getBoundingClientRect(), w = Math.max(1, Math.round(r.width * s)), h = Math.max(1, Math.round(r.height * s));
    cv._w = r.width; cv._h = r.height;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; return true; }
    return false;
  }
  const NTICK = [20, 30, 40, 50, 60, 70, 80, 90, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000, 20000];
  const NLAB = { 20: '20', 50: '50', 100: '100', 200: '200', 500: '500', 1000: '1k', 2000: '2k', 5000: '5k', 10000: '10k', 20000: '20k' };
  function label(g, t, x, y, al = 'left', col = COL.dim) {
    g.font = FONT; g.textAlign = al; g.textBaseline = 'middle';
    g.lineWidth = 4; g.strokeStyle = COL.bg; g.strokeText(t, x, y); g.fillStyle = col; g.fillText(t, x, y);
  }
  function freqGrid(g, x0, y0, pw, ph, vertical) {
    g.lineWidth = 1 / g._s;
    for (const f of NTICK) {
      const p = vertical ? y0 + ph * (1 - tOf(f)) : x0 + pw * tOf(f);
      g.strokeStyle = NLAB[f] ? 'rgba(200,215,235,.16)' : 'rgba(200,215,235,.06)';
      g.beginPath();
      if (vertical) { g.moveTo(x0, p); g.lineTo(x0 + pw, p); } else { g.moveTo(p, y0); g.lineTo(p, y0 + ph); }
      g.stroke();
    }
  }
  function ctx2(cv, s) { const g = cv.getContext('2d'); g.setTransform(s, 0, 0, s, 0, 0); g._s = s; return g; }
  const dbOf = p => 10 * Math.log10(p + 1e-20);
  const ov = { neb: true, vec: true, lh: true };
  const HUE_ST = [[0, 0], [0.159, 8], [0.233, 38], [0.333, 54], [0.466, 70], [0.566, 112], [0.667, 150], [0.748, 184], [0.848, 216], [0.926, 262], [1, 298]];
  const hsv = h => { h = (h % 360) / 60; const i = Math.floor(h) % 6, f = h - Math.floor(h), q = 1 - f; return [[1, f, 0], [q, 1, 0], [0, 1, f], [0, q, 1], [f, 0, 1], [1, 0, q]][i].map(c => Math.round(c * 255)); };
  const hueAt = t => { let j = 0; while (j < HUE_ST.length - 2 && t > HUE_ST[j + 1][0]) j++; const a = HUE_ST[j], b = HUE_ST[j + 1]; return hsv(a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0])))); };
  const rainbowX = (g, x0, pw) => { const rb = g.createLinearGradient(x0, 0, x0 + pw, 0); for (let i = 0; i <= 20; i++) rb.addColorStop(i / 20, `rgb(${hueAt(i / 20).join(',')})`); return rb; };
  const panels = new Map(); // instance panels (spectrum, spectrogram, correlation)

  /* ---------- Panorama: frequency vertical, stereo position horizontal ---------- */
  /* Panorama: for every frequency a particle placed by the L/R level
     difference (dB, clamped to ±Focus); each frame is added onto the previous ones, which are blurred and dimmed. */
  const cNeb = $('cNeb'), cNebO = $('cNebO');
  const nebGeo = (W, H) => ({ x0: 34, y0: 22, pw: W - 68, ph: H - 32 });
  const NEB_S = 1.25; // reduced backing resolution: the display is soft by nature
  const mk = () => { const c = document.createElement('canvas'); return [c, c.getContext('2d')]; };
  let [accA, accAc] = mk(), [accB, accBc] = mk(), [pCv, pCtx] = mk(), pImg = null, refS = 1e-6;
  const lerp3 = (st, t) => { t = t < 0 ? 0 : t > 1 ? 1 : t; let j = 0; while (j < st.length - 2 && t > st[j + 1][0]) j++; const a = st[j], b = st[j + 1], u = (t - a[0]) / (b[0] - a[0] || 1); return [0, 1, 2].map(c => a[1][c] + (b[1][c] - a[1][c]) * u); };
  const PAL_POWER = [[0, [20, 40, 140]], [0.3, [20, 170, 230]], [0.55, [60, 220, 110]], [0.75, [250, 220, 50]], [0.9, [255, 80, 40]], [1, [255, 245, 235]]];
  const PAL_DYN = [[0, [70, 40, 200]], [0.45, [30, 190, 210]], [0.5, [120, 230, 200]], [0.7, [255, 190, 60]], [1, [255, 70, 50]]];
  const hex2 = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  function particleColour(mode, f, I, dyn) {
    if (mode === 'freq') return hueAt(tOf(f)).map(v => v + (255 - v) * 0.25);
    if (mode === 'power') return lerp3(PAL_POWER, I);
    if (mode === 'dyn') return lerp3(PAL_DYN, 0.5 + dyn / 2);
    if (mode === 'pd') { const a = lerp3(PAL_POWER, I), b = lerp3(PAL_DYN, 0.5 + dyn / 2); return [0, 1, 2].map(c => (a[c] + b[c]) / 2); }
    const s0 = hex2($('dtA').value), e0 = hex2($('dtB').value); return [0, 1, 2].map(c => e0[c] + (s0[c] - e0[c]) * I);
  }
  // writes this frame's particles into pImg (core only), and draws the low-end trails onto pCtx afterwards
  function makeParticles(IW, IH, s) {
    const px = pImg.data; px.fill(0);
    const mode = $('ncm').value, focus = +$('focus').value, logB = $('logb').checked, blend = +$('lblend').value / 100;
    const ln = Math.log(NBF.max / NBF.min), szf = +$('psize').value * ($('pscale').checked ? Math.max(0.6, IH / s / 600) : 1);
    const segs = [];
    if (lowOK && NBF.min < LOWSPLIT) segs.push([lpL, lpR, smL, dfl, Math.max(1, Math.ceil(NBF.min / dfl)), Math.min(nbl - 1, Math.floor(Math.min(LOWSPLIT, NBF.max) / dfl))]);
    const fStart = lowOK ? Math.max(NBF.min, LOWSPLIT) : NBF.min;
    if (NBF.max > fStart) segs.push([pL, pR, smM, df, Math.max(1, Math.ceil(fStart / df)), Math.min(nb - 1, Math.floor(NBF.max / df))]);
    // AutoScale: intensity relative to the loudest bin (with optional release), else to a fixed reference
    let mx = 1e-12;
    for (const [AL, AR, , bw, k0, k1] of segs) for (let k = k0; k <= k1; k++) { const e = (AL[k] + AR[k]) * Math.pow(10, 0.3 * Math.log2(k * bw / 1000)); if (e > mx) mx = e; }
    if ($('autos').checked) refS = $('autor').checked ? Math.max(mx, refS * Math.exp(-1 / (anaRate() * 0.6))) : mx;
    else refS = Math.pow(10, -1.2); // −12 dB per bin
    const refDb = 10 * Math.log10(refS) - +$('nsens').value, span = +$('ndr').value, gam = +$('ngam').value;
    const trails = [];
    for (const [AL, AR, SM, bw, k0, k1] of segs) {
      let prev = null;
      for (let k = k0; k <= k1; k++) {
        const e = AL[k] + AR[k], f = k * bw;
        if (e < 1e-14) { prev = null; continue; }
        const eT = e * Math.pow(10, 0.3 * Math.log2(f / 1000)); // +3 dB/oct so pink noise reads flat
        // logarithmic: position within the chosen dB range, then a contrast curve so loud and quiet differ clearly
        // Sensitivity shifts the reference, Contrast sets the curve between quiet and loud
        let I = logB ? (10 * Math.log10(eT) - (refDb - span)) / span : eT / refS * Math.pow(10, +$('nsens').value / 10);
        if (I > 0) I = Math.pow(Math.min(1, I), gam);
        if (I <= 0.002) { prev = null; continue; }
        I = Math.min(1, blend + (1 - blend) * I);
        const ddb = AL[k] > 0 && AR[k] > 0 ? 10 * Math.log10(AR[k] / AL[k]) : (AR[k] > 0 ? 99 : -99);
        const fx = (Math.max(-1, Math.min(1, ddb / focus)) + 1) / 2, fy = 1 - nT(f);
        const dyn = Math.max(-1, Math.min(1, (10 * Math.log10(e) - SM[k]) / 10));
        const c = particleColour(mode, f, I, dyn);
        const gap = IH * Math.log((k + 1) / k) / ln, spaced = gap >= 3 * s;
        if (spaced) { if (prev && Math.abs(prev[0] - fx) < 0.3) trails.push([prev[0], prev[1], fx, fy, Math.min(I, prev[2]), c]); prev = [fx, fy, I]; } else prev = null;
        // where many bins share a pixel row (high end), each one weighs less so the cloud does not saturate
        const w = I * Math.max(0.12, Math.min(1, gap / (1.2 * s)));
        const r = Math.max(0.8, (0.5 + 1.1 * I) * szf * s), cx2 = fx * (IW - 1), cy = fy * (IH - 1), r2 = r * r;
        const xa = Math.max(0, Math.floor(cx2 - r)), xb = Math.min(IW - 1, Math.ceil(cx2 + r));
        const ya = Math.max(0, Math.floor(cy - r)), yb = Math.min(IH - 1, Math.ceil(cy + r));
        for (let yy = ya; yy <= yb; yy++) for (let xx = xa, o = (yy * IW + xa) * 4; xx <= xb; xx++, o += 4) {
          const q = 1 - ((xx - cx2) ** 2 + (yy - cy) ** 2) / r2; if (q <= 0) continue; // round, soft-edged particle
          const a = w * q; px[o] += c[0] * a; px[o + 1] += c[1] * a; px[o + 2] += c[2] * a; px[o + 3] = 255;
        }
      }
    }
    pCtx.putImageData(pImg, 0, 0);
    pCtx.globalCompositeOperation = 'lighter'; pCtx.lineCap = 'round';
    for (const [ax, ay, bx, by, I, c] of trails) {
      pCtx.strokeStyle = `rgb(${c.map(v => v | 0).join(',')})`; pCtx.globalAlpha = Math.min(1, I * 1.2); pCtx.lineWidth = 1.6 * szf * s;
      pCtx.beginPath(); pCtx.moveTo(ax * (IW - 1), ay * (IH - 1)); pCtx.lineTo(bx * (IW - 1), by * (IH - 1)); pCtx.stroke();
    }
    pCtx.globalAlpha = 1; pCtx.globalCompositeOperation = 'source-over';
  }
  let lastNeb = 0;
  function renderNeb(now) {
    const s = Math.min(dpr(), NEB_S); fit(cNeb, s);
    const W = cNeb._w, H = cNeb._h, { x0, y0, pw, ph } = nebGeo(W, H), g = ctx2(cNeb, s);
    const IW = Math.max(1, Math.round(pw * s)), IH = Math.max(1, Math.round(ph * s));
    if (accA.width !== IW || accA.height !== IH) { for (const c of [accA, accB, pCv]) { c.width = IW; c.height = IH; } pImg = pCtx.createImageData(IW, IH); nebClear = true; }
    if (nebClear) { accAc.clearRect(0, 0, IW, IH); nebClear = false; }
    if (nebFresh) {
      nebFresh = false;
      const dtf = Math.min(0.1, Math.max(0.004, (now - (lastNeb || now)) / 1000)); lastNeb = now;
      // previous frames: blurred and dimmed (Fading is per 60 Hz frame, scaled to the real frame time)
      const keep = Math.pow(1 - +$('fading').value / 100, dtf * 60), blur = +$('blurk').value;
      accBc.globalCompositeOperation = 'copy'; accBc.globalAlpha = keep; accBc.filter = blur > 0 ? `blur(${blur * 0.35 * s}px)` : 'none';
      accBc.drawImage(accA, 0, 0); accBc.filter = 'none'; accBc.globalAlpha = 1;
      // this frame's particles, drawn in several passes: wider and softer each time, building readable clouds
      makeParticles(IW, IH, s);
      accBc.globalCompositeOperation = 'lighter';
      const passes = +$('passes').value;
      for (let p = 0; p < passes; p++) {
        accBc.filter = p ? `blur(${(1.5 * p) * +$('psize').value * s}px)` : 'none';
        accBc.globalAlpha = p ? 0.9 / p : 1; accBc.drawImage(pCv, 0, 0);
      }
      accBc.filter = 'none'; accBc.globalAlpha = 1; accBc.globalCompositeOperation = 'source-over';
      [accA, accB] = [accB, accA]; [accAc, accBc] = [accBc, accAc];
    }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.fillStyle = COL.bg; g.fillRect(0, 0, W, H);
    const bgG = g.createLinearGradient(x0, 0, x0 + pw, 0);
    bgG.addColorStop(0, '#0f1c3a'); bgG.addColorStop(0.5, '#04060b'); bgG.addColorStop(1, '#0f1c3a');
    g.fillStyle = bgG; g.fillRect(x0, y0, pw, ph);
    g.globalCompositeOperation = 'lighter'; g.drawImage(accA, x0, y0, pw, ph); g.globalCompositeOperation = 'source-over';
    const d = dpr();
    if (fit(cNebO, d) || ov.neb) {
      ov.neb = false; const o = ctx2(cNebO, d); o.clearRect(0, 0, W, H);
      const ticks = NTICK.filter(f => f >= NBF.min && f <= NBF.max), dense = Math.log10(NBF.max / NBF.min) <= 1.5;
      const name = f => NLAB[f] || (f >= 1000 ? f / 1000 + 'k' : String(f)), focus = +$('focus').value;
      o.lineWidth = 1 / d;
      if ($('fgrid').checked) for (const f of ticks) { const y = y0 + ph * (1 - nT(f)); o.strokeStyle = NLAB[f] || dense ? 'rgba(200,215,235,.16)' : 'rgba(200,215,235,.06)'; o.beginPath(); o.moveTo(x0, y); o.lineTo(x0 + pw, y); o.stroke(); }
      const wt = [-24, -18, -12, -6, 0, 6, 12, 18, 24].filter(v => Math.abs(v) < focus || v === 0);
      if ($('wgrid').checked) for (const v of wt) { const x = x0 + pw * (v / focus + 1) / 2; o.strokeStyle = v ? 'rgba(200,215,235,.07)' : 'rgba(200,215,235,.18)'; o.beginPath(); o.moveTo(x, y0); o.lineTo(x, y0 + ph); o.stroke(); }
      if ($('flab').checked) for (const f of ticks) if (NLAB[f] || dense) { const y = y0 + ph * (1 - nT(f)); label(o, name(f), x0 - 6, y, 'right'); label(o, name(f), x0 + pw + 6, y, 'left'); }
      label(o, 'L', x0, 10, 'left'); label(o, 'R', x0 + pw, 10, 'right');
      for (const v of wt) if (Math.abs(v) <= focus - 6 || v === 0) label(o, v ? String(Math.abs(v)) : 'C', x0 + pw * (v / focus + 1) / 2, 10, 'center', v ? COL.dim : COL.ink);
    }
  }


  /* ================= Instance panels: spectrum, spectrogram, correlation per band ================= */
  const RGB = { l: hexRGB(COL.l), r: hexRGB(COL.r), m: hexRGB(COL.m), s: hexRGB(COL.s) };
  const TYPES = { spec: 'Spectrum', sg: 'Spectrogram' };
  function fillSources(sel, val) {
    const list = sourceList();
    sel.innerHTML = list.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('');
    sel.value = list.some(s => s.id === val) ? val : 'dmx';
    return sel.value;
  }
  function visible(el) { return el.offsetParent !== null && seen.get(el.closest('section')) !== false && el.clientWidth > 20 && el.clientHeight > 20; }
  const seen = new Map();
  const io = new IntersectionObserver(es => { for (const e of es) seen.set(e.target, e.isIntersecting); });

  function makePanel(item) {
    const el = document.getElementById('t-' + item.type).content.firstElementChild.cloneNode(true);
    el.dataset.id = item.id; item.cfg = item.cfg || {};
    const q = c => el.querySelector('.' + c) || (el._win && el._win.querySelector('.' + c)), dyn = q('dyn'), ovc = el.querySelector('canvas.ov');
    const P = { el, item, type: item.type, ov: true };
    // controls are remembered per panel
    el.querySelectorAll('select, input').forEach(c => {
      const k = c.classList[0];
      if (k in item.cfg) { if (c.type === 'checkbox') c.checked = item.cfg[k]; else c.value = item.cfg[k]; }
      c.addEventListener('change', () => { item.cfg[k] = c.type === 'checkbox' ? c.checked : c.value; saveLayout(); P.ov = true; if (k === 'src') { P.reset && P.reset(); P.title(); } P.onCfg && P.onCfg(k); dirty = true; });
    });
    P.src = () => q('src').value;
    P.refreshSources = () => { item.cfg.src = fillSources(q('src'), item.cfg.src || 'dmx'); P.title(); };
    P.title = () => {
      const n = sourceList().find(s => s.id === P.src()), nm = n ? n.name : 'L/R';
      el.dataset.name = `${TYPES[item.type]}${item.id.replace(/\D/g, '') > 1 ? ' ' + item.id.replace(/\D/g, '') : ''} · ${nm}`;
      const head = el.querySelector('.ehead b'); if (head) head.textContent = el.dataset.name;
      const st = el.querySelector('.ph h2 .srcn'); if (st) st.textContent = nm;
      // a single channel (LFE, C) has no left/right: no L R key and no L/R - M/S view
      const mono = P.src() !== 'dmx' && !P.src().includes('|');
      el.querySelectorAll('.ph h2 .kA, .ph h2 .kB').forEach(k => { k.hidden = mono; });
      const sm = q('smode'); if (sm) sm.closest('label').hidden = mono;
    };

    if (item.type === 'spec') {
      const bal = { l: new Float64Array(G), r: new Float64Array(G), m: new Float64Array(G), s: new Float64Array(G) };
      const pk = { l: new Float64Array(G), r: new Float64Array(G), m: new Float64Array(G), s: new Float64Array(G) };
      const base = new Float64Array(G), xs = new Float64Array(G), ya = new Float64Array(G), yb = new Float64Array(G), pa = new Float64Array(G), pb = new Float64Array(G), env = new Float64Array(G);
      P.reset = () => { for (const k in bal) { bal[k].fill(1e-12); pk[k].fill(-200); } };
      P.resetPeaks = () => { for (const k in pk) pk[k].fill(-200); };
      P.analyze = (end, dt) => {
        const a = computeAna(getAna(P.src()), end), kern = gaussKernel(+q('smooth').value), aA = Math.exp(-dt / 0.01), aR = Math.exp(-dt / +q('resp').value), fall = 9 * dt;
        for (const [B, PK, C, p] of [[bal.l, pk.l, a.cL, a.pL], [bal.r, pk.r, a.cR, a.pR], [bal.m, pk.m, a.cM, a.pM], [bal.s, pk.s, a.cS, a.pS]]) {
          for (let i = 0; i < G; i++) { const f = GF[i]; let lo = f / H96, hi = f * H96; if (hi - lo < 2 * df) { lo = Math.max(0, f - df); hi = f + df; } base[i] = avgC(C, p, lo, hi); }
          const R = kern.length >> 1;
          for (let i = 0; i < G; i++) {
            let acc = 0, ws = 0;
            for (let j = -R; j <= R; j++) { const k2 = i + j; if (k2 < 0 || k2 >= G) continue; acc += base[k2] * kern[j + R]; ws += kern[j + R]; }
            const v = acc / ws, b0 = B[i];
            B[i] = v > b0 ? v + (b0 - v) * aA : v + (b0 - v) * aR;
            PK[i] = Math.max(dbOf(B[i]), PK[i] - fall);
          }
        }
      };
      P.render = () => {
        const s = Math.min(dpr(), 1.5); fit(dyn, s);
        const W = dyn._w, H = dyn._h, x0 = 40, y0 = 10, pw = Math.max(10, W - 52), ph = H - 40, yB = y0 + ph, top = 0, bot = -96, g = ctx2(dyn, s);
        const ms = q('smode').value === 'ms', ka = ms ? 'm' : 'l', kb = ms ? 's' : 'r', A = bal[ka], B = bal[kb], tl = +q('tilt').value;
        const Y = v => y0 + ph * (top - Math.max(bot - 6, Math.min(top + 3, v))) / (top - bot);
        for (let i = 0; i < G; i++) {
          const t = tl * Math.log2(GF[i] / 1000); xs[i] = x0 + pw * i / (G - 1);
          ya[i] = Y(dbOf(A[i]) + t); yb[i] = Y(dbOf(B[i]) + t); pa[i] = Y(pk[ka][i] + t); pb[i] = Y(pk[kb][i] + t);
        }
        g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
        g.fillStyle = COL.bg; g.fillRect(0, 0, W, H);
        const bgG = g.createLinearGradient(0, y0, 0, yB); bgG.addColorStop(0, '#0e141d'); bgG.addColorStop(1, '#06080b');
        g.fillStyle = bgG; g.fillRect(x0, y0, pw, ph);
        const trace = arr => { g.beginPath(); g.moveTo(xs[0], arr[0]); for (let i = 1; i < G; i++) g.lineTo(xs[i], arr[i]); };
        g.save(); g.beginPath(); g.rect(x0, y0, pw, ph); g.clip();
        for (let i = 0; i < G; i++) env[i] = ms ? ya[i] : Math.min(ya[i], yb[i]);
        g.save(); trace(env); g.lineTo(xs[G - 1], yB); g.lineTo(xs[0], yB); g.closePath(); g.clip();
        g.globalAlpha = 0.78; g.fillStyle = rainbowX(g, x0, pw); g.fillRect(x0, y0, pw, ph);
        const fade = g.createLinearGradient(0, y0, 0, yB); fade.addColorStop(0, 'rgba(6,8,11,0)'); fade.addColorStop(0.5, 'rgba(6,8,11,.28)'); fade.addColorStop(1, 'rgba(6,8,11,.88)');
        g.globalAlpha = 1; g.fillStyle = fade; g.fillRect(x0, y0, pw, ph); g.restore();
        if (ms) { const gr = g.createLinearGradient(0, y0, 0, yB), rgb = RGB.s.join(','); gr.addColorStop(0, `rgba(${rgb},.35)`); gr.addColorStop(1, `rgba(${rgb},0)`); trace(yb); g.lineTo(xs[G - 1], yB); g.lineTo(xs[0], yB); g.closePath(); g.fillStyle = gr; g.globalCompositeOperation = 'lighter'; g.fill(); g.globalCompositeOperation = 'source-over'; }
        g.lineJoin = 'round'; g.lineCap = 'round';
        if (q('hold').checked) for (const [arr, k] of [[pb, kb], [pa, ka]]) { g.strokeStyle = `rgba(${RGB[k].join(',')},.4)`; g.lineWidth = 1; trace(arr); g.stroke(); }
        for (const [arr, k] of [[yb, kb], [ya, ka]]) { g.strokeStyle = `rgba(${RGB[k].join(',')},.95)`; g.lineWidth = 1.6; trace(arr); g.stroke(); }
        g.restore();
        const d = dpr();
        if (fit(ovc, d) || P.ov) {
          P.ov = false; const o = ctx2(ovc, d); o.clearRect(0, 0, W, H); o.lineWidth = 1 / d;
          for (let v = top; v >= bot; v -= 12) { const y = Y(v); o.strokeStyle = v % 24 ? 'rgba(200,215,235,.05)' : 'rgba(200,215,235,.11)'; o.beginPath(); o.moveTo(x0, y); o.lineTo(x0 + pw, y); o.stroke(); }
          freqGrid(o, x0, y0, pw, ph, false);
          o.fillStyle = rainbowX(o, x0, pw); o.globalAlpha = 0.85; o.fillRect(x0, yB + 2, pw, 2.5); o.globalAlpha = 1;
          { const st = Math.abs(Y(top) - Y(top - 24)) >= 14 ? 24 : Math.abs(Y(top) - Y(top - 48)) >= 14 ? 48 : top - bot; for (let v = top; v >= bot; v -= st) label(o, fr(v, 0), x0 - 6, Y(v), 'right'); } // no overlapping labels on short panels
          for (const f in NLAB) if (W > 420 || ['100', '1k', '10k'].includes(NLAB[f])) label(o, NLAB[f], x0 + pw * tOf(+f), H - 10, +f === 20 ? 'left' : +f === 20000 ? 'right' : 'center');
        }
        q('kA').textContent = ms ? 'M' : 'L'; q('kB').textContent = ms ? 'S' : 'R';
        q('kA').style.color = ms ? COL.m : COL.l; q('kB').style.color = ms ? COL.s : COL.r;
      };
    }

    if (item.type === 'sg') {
      const win = q('sgwin'), V = c => q(c).value, C1 = c => q(c).checked;
      let img = document.createElement('canvas'), vals = null, head = -1, filled = 0, acc = 0, key = '', F = null, BL = null, BH = null, TL = null, LUT = null, lutKey = '';
      const scaleOf = () => {
        // Extended log: logarithmic scale that reaches down to 10 Hz (more room for the sub-low), whatever the min frequency
        const sc = V('sgscale'), fmax = Math.min(+V('sgfmax'), fs * 0.4999), fmin = Math.min(sc === 'xlog' ? Math.min(10, +V('sgfmin')) : +V('sgfmin'), fmax / 2);
        const w = sc === 'lin' ? f => f : sc === 'mel' ? f => Math.log(1 + f / 700) : f => Math.log(f);
        const iw = sc === 'lin' ? u => u : sc === 'mel' ? u => 700 * (Math.exp(u) - 1) : u => Math.exp(u);
        const a = w(fmin), b = w(fmax);
        return { fmin, fmax, at: t => iw(a + (b - a) * t), pos: f => (w(f) - a) / (b - a) };
      };
      const vert = () => V('sgdir') === 'v';
      const geo = (W, H) => {
        const bar = C1('sgbar') ? 26 : 0, tg = C1('sgtgrid') ? 14 : 0;
        if (!vert()) return { x0: 40, y0: 8, pw: Math.max(10, Math.round(W - 46 - bar)), ph: Math.max(10, Math.round(H - 16 - tg)) };
        return { x0: tg ? 40 : 8, y0: 8, pw: Math.max(10, Math.round(W - (tg ? 46 : 14) - bar)), ph: Math.max(10, Math.round(H - 26)) };
      };
      // colour lookup with floor, ceiling and contrast baked in: index = dB * 4 + 640
      const buildLUT = () => {
        const k = [V('sgcmap'), V('sgfloor'), V('sgceil'), V('sggam')].join('|'); if (k === lutKey) return false; lutKey = k;
        const map = SGMAPS[V('sgcmap')] || CMAP, lo = +V('sgfloor'), hi = +V('sgceil'), gm = +V('sggam');
        LUT = new Uint32Array(1024);
        for (let i = 0; i < 1024; i++) {
          let v = ((i - 640) / 4 - lo) / (hi - lo); v = v < 0 ? 0 : v > 1 ? 1 : Math.pow(v, gm); const c = (v * 255) | 0;
          LUT[i] = (255 << 24) | (map[c * 3 + 2] << 16) | (map[c * 3 + 1] << 8) | map[c * 3];
        }
        return true;
      };
      const lutIdx = db => { let i = Math.round(db * 4 + 640); return i < 0 ? 0 : i > 1023 ? 1023 : i; };
      const dims = () => { const W = dyn._w, H = dyn._h, g = geo(W, H); return vert() ? { T: g.ph, Fn: g.pw, g } : { T: g.pw, Fn: g.ph, g }; };
      P.reset = () => { vals = null; head = -1; filled = 0; key = ''; };
      // full repaint of the stored history (colour or amplitude settings changed)
      const repaint = () => {
        if (!vals) return;
        const { T, Fn } = dims(), v = vert(), W = img.width, H = img.height, id = img.getContext('2d').createImageData(W, H), px = new Uint32Array(id.data.buffer);
        for (let age = 0; age < T; age++) {
          const t = (head - age + T) % T, base = t * Fn, isOld = age >= filled;
          for (let k = 0; k < Fn; k++) {
            const c = isOld ? LUT[0] : LUT[lutIdx(vals[base + k] + TL[k])];
            if (v) px[age * W + k] = c; else px[(Fn - 1 - k) * W + (W - 1 - age)] = c;
          }
        }
        img.getContext('2d').putImageData(id, 0, 0);
      };
      const setup = () => {
        const { T, Fn } = dims(), S = scaleOf(), k = [T, Fn, N, fs, V('sgscale'), V('sgfmin'), V('sgfmax'), V('sgres'), V('sgdir'), V('sgtilt')].join('|');
        if (k === key) return; key = k;
        F = new Float64Array(Fn); BL = new Float64Array(Fn); BH = new Float64Array(Fn); TL = new Float64Array(Fn);
        const r = Math.pow(2, +V('sgres') / 2), tilt = +V('sgtilt');
        for (let i = 0; i < Fn; i++) {
          const f = S.at((i + 0.5) / Fn); let lo = Math.min(S.at(i / Fn), f / r), hi = Math.max(S.at((i + 1) / Fn), f * r);
          if (hi - lo < 2 * df) { lo = Math.max(0, f - df); hi = f + df; }
          F[i] = f; BL[i] = lo; BH[i] = hi; TL[i] = tilt * Math.log2(f / 1000);
        }
        vals = new Float32Array(T * Fn).fill(-300); head = -1; filled = 0;
        img = document.createElement('canvas'); img.width = vert() ? Fn : T; img.height = vert() ? T : Fn;
        const g = img.getContext('2d'); g.fillStyle = 'rgb(' + LUT[0] % 256 + ',' + (LUT[0] >> 8 & 255) + ',' + (LUT[0] >> 16 & 255) + ')'; g.fillRect(0, 0, img.width, img.height);
        P.ov = true;
      };
      const chVis = () => { const s = P.src(); q('sgch').closest('label').hidden = s !== 'dmx' && !s.includes('|'); };
      const t0 = P.title; P.title = () => { t0(); chVis(); };
      P.onCfg = k => {
        if (k === 'sgfrz') return;
        if (buildLUT()) repaint();
        if (k === 'sgbar' || k === 'sgtgrid' || k === 'sgdir') P.reset();
        P.ov = true; setTimeout(placeAll, 0);
      };
      q('sggam').addEventListener('input', () => { item.cfg.sggam = V('sggam'); if (buildLUT()) repaint(); P.ov = true; dirty = true; });
      P.analyze = (end, dt) => {
        if (!dyn._w || C1('sgfrz')) return;
        buildLUT(); setup();
        const { T, Fn } = dims();
        acc += dt * T / +V('sgspan'); let step = Math.floor(acc); if (step < 1) return; acc -= step; step = Math.min(step, T);
        // pair downmix: 0.707·(A + B), the −3 dB sum (ITU-R BS.775 coefficient) = 2 × Mid power; a single channel is shown as is
        const src = P.src(), mono = src !== 'dmx' && !src.includes('|'), a = computeAna(getAna(src), end), ch = mono ? 'l' : V('sgch');
        const C = { d: a.cM, m: a.cM, s: a.cS, l: a.cL, r: a.cR }[ch], p = { d: a.pM, m: a.pM, s: a.pS, l: a.pL, r: a.pR }[ch], gain = ch === 'd' ? 2 : 1;
        const col = new Float32Array(Fn); for (let k = 0; k < Fn; k++) col[k] = dbOf(gain * avgC(C, p, BL[k], BH[k]));
        const g = img.getContext('2d'), v = vert(), W = img.width, H = img.height;
        const id = v ? g.createImageData(W, step) : g.createImageData(step, H), px = new Uint32Array(id.data.buffer);
        for (let k = 0; k < Fn; k++) { const c = LUT[lutIdx(col[k] + TL[k])]; for (let s = 0; s < step; s++) { if (v) px[s * W + k] = c; else px[(Fn - 1 - k) * step + s] = c; } }
        for (let s = 0; s < step; s++) { head = (head + 1) % T; vals.set(col, head * Fn); }
        filled = Math.min(T, filled + step);
        if (v) { g.drawImage(img, 0, step); g.putImageData(id, 0, 0); } else { g.drawImage(img, -step, 0); g.putImageData(id, W - step, 0); }
      };
      P.render = () => {
        fit(dyn, 1); const W = dyn._w, H = dyn._h, { x0, y0, pw, ph } = geo(W, H);
        buildLUT(); setup();
        const g = ctx2(dyn, 1); g.fillStyle = COL.bg; g.fillRect(0, 0, W, H); g.drawImage(img, x0, y0);
        const d = dpr();
        if (fit(ovc, d) || P.ov) {
          P.ov = false; const o = ctx2(ovc, d), S = scaleOf(), v = vert(); o.clearRect(0, 0, W, H);
          const ticks = NTICK.concat([15000, 24000]).filter(f => f >= S.fmin && f <= S.fmax);
          const fp = f => v ? x0 + pw * S.pos(f) : y0 + ph * (1 - S.pos(f));
          if (C1('sgfgrid')) { o.lineWidth = 1 / d; for (const f of ticks) { o.strokeStyle = NLAB[f] ? 'rgba(200,215,235,.22)' : 'rgba(200,215,235,.08)'; const p = fp(f); o.beginPath(); if (v) { o.moveTo(p, y0); o.lineTo(p, y0 + ph); } else { o.moveTo(x0, p); o.lineTo(x0 + pw, p); } o.stroke(); } }
          if (C1('sgflab')) {
            let last = -1e9; const lab = Object.keys(NLAB).map(Number).filter(f => f >= S.fmin && f <= S.fmax);
            if (!lab.includes(S.fmin)) lab.unshift(S.fmin);
            for (const f of lab) { const p = fp(f); if (Math.abs(p - last) < (v ? 30 : 14)) continue; last = p; const t = f >= 1000 ? (f / 1000) + 'k' : String(Math.round(f)); if (v) label(o, t, p, y0 + ph + 10, 'center'); else label(o, t, x0 - 6, p, 'right'); }
          }
          if (C1('sgtgrid')) {
            const span = +V('sgspan'), stp = span <= 5 ? 1 : span <= 10 ? 2 : span <= 30 ? 5 : 10; o.lineWidth = 1 / d; o.strokeStyle = 'rgba(200,215,235,.14)';
            for (let s = stp; s < span; s += stp) {
              const u = s / span;
              if (v) { const y = y0 + ph * u; o.beginPath(); o.moveTo(x0, y); o.lineTo(x0 + pw, y); o.stroke(); label(o, '−' + s + ' s', x0 - 6, y, 'right'); }
              else { const x = x0 + pw * (1 - u); o.beginPath(); o.moveTo(x, y0); o.lineTo(x, y0 + ph); o.stroke(); label(o, '−' + s + ' s', x, y0 + ph + 8, 'center'); }
            }
          }
          if (C1('sgbar')) {
            const bx = W - 22, bh = v ? ph : ph, gr = o.createLinearGradient(0, y0 + bh, 0, y0);
            for (let i = 0; i <= 16; i++) { const db = +V('sgfloor') + (+V('sgceil') - +V('sgfloor')) * i / 16, c = LUT[lutIdx(db)]; gr.addColorStop(i / 16, `rgb(${c & 255},${c >> 8 & 255},${c >> 16 & 255})`); }
            o.fillStyle = gr; o.fillRect(bx, y0, 8, bh);
            o.save(); o.font = FONT; o.translate(bx + 15, y0); o.textAlign = 'right'; o.textBaseline = 'middle'; o.restore();
            label(o, V('sgceil'), bx + 4, y0 - 1 < 8 ? y0 + 6 : y0, 'center'); label(o, V('sgfloor'), bx + 4, y0 + bh - 6, 'center');
          }
        }
      };
      // all its settings live in the drawer opened by the arrow, beside the panel so nothing moves
      el._win = win; drawerize(el, win, q('sgx'), q('sgset'));
      P.destroy = () => { win.remove(); el.remove(); };
    }

    P.refreshSources();
    P.reset && P.reset();
    if (!el._drawer) { el._win = drawerize(el); P.destroy = () => { el._win.remove(); el.remove(); }; }
    return P;
  }

  /* ================= Sound field + Lissajous ================= */
  const cVec = $('cVec'), cVecO = $('cVecO'); let vgain = 1, sfKey = '';
  function sfSpeakers() { return chNames.filter(n => n !== 'LFE' && n in AZ && (C1s('sftop') || !TOP.has(n))).map(n => ({ n, az: AZ[n] * Math.PI / 180, top: TOP.has(n), i: chIdx(n) })); }
  // fixed display choices (only the useful ones are settings)
  const SFIX = { sfrng: 40, sflobe: 6, sffill: true, sfbal: true, sfmrng: 60, sfpk: 3, sfrings: true, sflab: true };
  const C1s = id => id in SFIX ? SFIX[id] : $(id).checked, Vs = id => id in SFIX ? SFIX[id] : +$(id).value;
  let chPk = [];
  // peak hold per channel, in dB
  function holdPk(i, db, now) {
    const hold = Vs('sfpk'); if (!hold) return -Infinity;
    const p = chPk[i] || (chPk[i] = { db: -Infinity, t: 0 });
    if (db >= p.db || now - p.t > hold * 1000) { p.db = db; p.t = now; }
    return p.db;
  }
  /* ---- Sound field particles (prototype): what frequencies each channel sends, dots and clouds like the Panorama ---- */
  const PB = 28, PF0 = 30, PF1 = 16000, PN = 2048;
  const PBF = Array.from({ length: PB + 1 }, (_, i) => PF0 * Math.pow(PF1 / PF0, i / PB)); // band edges
  /* equal-loudness weighting (ISO 226:2003 normal equal-loudness-level contours, 20 Hz–12.5 kHz): each band is shown
     as loud as it is heard at the chosen loudness level, relative to 1 kHz; above 12.5 kHz the last value is held */
  const ISO_F = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500];
  const ISO_AF = [0.532, 0.506, 0.480, 0.455, 0.432, 0.409, 0.387, 0.367, 0.349, 0.330, 0.315, 0.301, 0.288, 0.276, 0.267, 0.259, 0.253, 0.250, 0.246, 0.244, 0.243, 0.243, 0.243, 0.242, 0.242, 0.245, 0.254, 0.271, 0.301];
  const ISO_LU = [-31.6, -27.2, -23.0, -19.1, -15.9, -13.0, -10.3, -8.1, -6.2, -4.5, -3.1, -2.0, -1.1, -0.4, 0.0, 0.3, 0.5, 0.0, -2.7, -4.1, -1.0, 1.7, 2.5, 1.2, -2.1, -7.1, -11.2, -10.7, -3.1];
  const ISO_TF = [78.5, 68.7, 59.5, 51.1, 44.0, 37.5, 31.5, 26.5, 22.1, 17.9, 14.4, 11.4, 8.6, 6.2, 4.4, 3.0, 2.2, 2.4, 3.5, 1.7, -1.3, -4.2, -6.0, -5.4, -1.5, 6.0, 12.6, 13.9, 12.3];
  const isoSpl = phon => ISO_F.map((_, i) => { const af = ISO_AF[i], Af = 4.47e-3 * (Math.pow(10, 0.025 * phon) - 1.15) + Math.pow(0.4 * Math.pow(10, (ISO_TF[i] + ISO_LU[i]) / 10 - 9), af); return 10 / af * Math.log10(Af) - ISO_LU[i] + 94; });
  let eqKey = null, eqW = null;
  // weight in dB per particle band: −(contour level at f − contour level at 1 kHz), log-frequency interpolation
  function eqWeights() {
    const on = $('sfeq').checked ? 'on' : 'off'; if (on === eqKey) return eqW; eqKey = on;
    if (on === 'off') return (eqW = new Float64Array(PB));
    // mixing-room listening: average of the contours for 76 to 85 phon (≈ 76–85 dB(C) at 1 kHz)
    const LV = [76, 79, 82, 85].map(isoSpl), L = ISO_F.map((_, i) => LV.reduce((t, c) => t + c[i], 0) / LV.length), ref = L[17], w = new Float64Array(PB);
    for (let b = 0; b < PB; b++) {
      const f = Math.sqrt(PBF[b] * PBF[b + 1]); let k = 0; while (k < ISO_F.length - 2 && f > ISO_F[k + 1]) k++;
      const u = Math.max(0, Math.min(1, Math.log(f / ISO_F[k]) / Math.log(ISO_F[k + 1] / ISO_F[k])));
      w[b] = -((L[k] + (L[k + 1] - L[k]) * u) - ref);
    }
    return (eqW = w);
  }
  let pFFT = null, pRe = null, pIm = null, pWin = null, pDb = [], pT = 0;
  const pHue = b => 285 * b / (PB - 1); // low = red, high = violet, like the spectrum
  const SPR = Array.from({ length: 36 }, (_, k) => {
    const c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16);
    const h = k * 285 / 35; gr.addColorStop(0, `hsla(${h},100%,82%,1)`); gr.addColorStop(0.35, `hsla(${h},100%,60%,.75)`); gr.addColorStop(1, `hsla(${h},100%,50%,0)`);
    x.fillStyle = gr; x.fillRect(0, 0, 32, 32); return c;
  });
  const sprite = b => SPR[Math.round(pHue(b) / 285 * 35)];
  // particle colour = Panorama "Power / dynamics": level (I) and how much the band rises above its recent average (dyn)
  const SPC = new Map();
  const spriteRGB = rgb => {
    const k = rgb.map(v => Math.round(v / 12)).join(','); let c = SPC.get(k); if (c) return c;
    c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16), [r, g2, b] = rgb.map(Math.round);
    gr.addColorStop(0, `rgba(${Math.min(255, r + 70)},${Math.min(255, g2 + 70)},${Math.min(255, b + 70)},1)`); gr.addColorStop(0.35, `rgba(${r},${g2},${b},.75)`); gr.addColorStop(1, `rgba(${r},${g2},${b},0)`);
    x.fillStyle = gr; x.fillRect(0, 0, 32, 32); if (SPC.size < 3000) SPC.set(k, c); return c;
  };
  let pSM = [], pOff = 0, pOffT = 0;
  const pLv = db => Math.max(0, Math.min(1, (db + ($('sfag').checked ? pOff : 0) + 54) / 54));
  const PFC = Array.from({ length: PB }, (_, b) => Math.sqrt(PBF[b] * PBF[b + 1]));
  const pS = (c, b) => { const D = pDb[c], M = pSM[c]; return spriteRGB(particleColour($('sfpcol').value, PFC[b], 0.82 * pLv(D[b]), Math.max(-1, Math.min(1, (D[b] - M[b]) / 10)))); };
  const PSMF = new Map();
  const pSF = (key, db) => { let m = PSMF.get(key); if (m == null) m = db; m += (db - m) * 0.03; PSMF.set(key, m); return spriteRGB(particleColour($('sfpcol').value, PFC[+key.slice(1)], 0.82 * pLv(db), Math.max(-1, Math.min(1, (db - m) / 10)))); };
  // size follows frequency: lows big and soft, highs small and sharp (readable in every colour mode)
  const fSize = b => $('sfhint').checked ? 1.9 - 1.45 * b / (PB - 1) : 1;
  const pSize = () => +$('sfpsz').value, pSpread = () => +$('sfspr').value;
  // per-channel band levels, 30 times a second (16 small FFTs: light)
  function pAnalyse(now) {
    if (now - pT < 33) return; pT = now;
    if (!pFFT) { pFFT = ENG.makeFFT(PN); pRe = new Float64Array(PN); pIm = new Float64Array(PN); pWin = new Float64Array(PN); let ws = 0; for (let i = 0; i < PN; i++) { pWin[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (PN - 1)); ws += pWin[i]; } pWin.sc = (2 / ws) ** 2; }
    if (pDb.length !== nIn) { pDb = Array.from({ length: nIn }, () => new Float64Array(PB).fill(-120)); pSM = Array.from({ length: nIn }, () => new Float64Array(PB).fill(-120)); }
    const df = fs / PN, EQW = eqWeights();
    for (let c = 0; c < nIn; c++) {
      const R = chR[c]; let p = (wpos - PN) & (RING - 1);
      for (let i = 0; i < PN; i++, p = (p + 1) & (RING - 1)) { pRe[i] = R[p] * pWin[i]; pIm[i] = 0; }
      pFFT(pRe, pIm);
      for (let b = 0; b < PB; b++) {
        const k0 = Math.max(1, Math.floor(PBF[b] / df)), k1 = Math.max(k0 + 1, Math.ceil(PBF[b + 1] / df)); let e = 0;
        for (let k = k0; k < k1 && k < PN / 2; k++) e += pRe[k] * pRe[k] + pIm[k] * pIm[k];
        const db = 10 * Math.log10(e * pWin.sc + 1e-14) + EQW[b], o = pDb[c][b];
        pDb[c][b] = db > o ? db : o + (db - o) * 0.35; // quick attack, soft release
        pSM[c][b] += (pDb[c][b] - pSM[c][b]) * 0.06;
      }
    }
    // auto gain: the loudest band of the loudest channel sits at full brightness (instant up, 6 dB/s down)
    let mx = -120; for (let c = 0; c < nIn; c++) { if (chIdx('LFE') === c) continue; for (let b = 0; b < PB; b++) if (pDb[c][b] > mx) mx = pDb[c][b]; }
    const tgt = Math.max(-24, Math.min(60, -mx - 3)), dtp = Math.min(0.2, (now - (pOffT || now)) / 1000); pOffT = now;
    pOff = tgt < pOff ? tgt : pOff + Math.min(tgt - pOff, 6 * dtp);
  }
  let pAcc = null;
  // draws the particles under the bubble; mode: rays | clouds | field
  function pDraw(g, W, H, cxp, cyp, Rin, sps, mode, now) {
    pAnalyse(now);
    if (!pAcc || pAcc.width !== W || pAcc.height !== H) { pAcc = document.createElement('canvas'); pAcc.width = W; pAcc.height = H; }
    const a = pAcc.getContext('2d'), lvB = pLv, rnd = Math.random, PSZ = pSize(), SPR2 = pSpread();
    a.globalCompositeOperation = 'destination-out'; a.fillStyle = 'rgba(0,0,0,.28)'; a.fillRect(0, 0, W, H);
    a.globalCompositeOperation = 'lighter';
    const dot = (x, y, spr, s, al, b) => { const fs2 = b == null ? 1 : fSize(b); s *= PSZ * fs2; a.globalAlpha = Math.min(1, 0.5 * al); a.drawImage(spr, x - s, y - s, 2 * s, 2 * s); if (fs2 < 0.8) { a.globalAlpha = Math.min(1, 0.6 * al); a.fillStyle = '#fff'; a.fillRect(x - 0.75, y - 0.75, 1.5, 1.5); } };
    const ear = sps.filter(s => !s.top);
    if (mode === 'rays') {
      // one ray per speaker: centre = low, edge = high; each dot is a band, brightness = its level
      for (const sp of ear) { const D = pDb[sp.i]; if (!D) continue;
        for (let b = 0; b < PB; b++) { const lv = lvB(D[b]); if (lv < 0.04) continue;
          const r = Rin * (0.14 + 0.84 * b / (PB - 1)), an = sp.az + (rnd() - 0.5) * 0.14 * (1.4 - b / PB) * SPR2;
          dot(cxp + Math.sin(an) * r, cyp - Math.cos(an) * r, pS(sp.i, b), 3 + 5 * lv, 0.25 + 0.75 * lv * lv, b); } }
    } else if (mode === 'clouds') {
      // a small cloud just inside each speaker: its colours are the frequencies that channel sends
      for (const sp of sps) { const D = pDb[sp.i]; if (!D) continue;
        let tot = 0; const w = new Float64Array(PB); for (let b = 0; b < PB; b++) { w[b] = Math.pow(10, D[b] / 10); tot += w[b]; }
        const lvc = lvB(10 * Math.log10(tot + 1e-14)), n = Math.round(22 * lvc); if (!n) continue;
        for (let k = 0; k < n; k++) { let u = rnd() * tot, b = 0; while (b < PB - 1 && (u -= w[b]) > 0) b++;
          const lv = lvB(D[b]), r = sp.top ? Rin * Math.max(0.3, 0.67 + (rnd() - 0.5) * 0.14 * SPR2) : Rin * Math.max(0.4, Math.min(0.97, 0.85 + (rnd() - 0.5) * 0.22 * SPR2)), an = sp.az + (rnd() - 0.5) * (sp.top ? 0.35 : 0.5) * SPR2;
          dot(cxp + Math.sin(an) * r, cyp - Math.cos(an) * r, pS(sp.i, b), 2.5 + 5 * lv, 0.2 + 0.7 * lv, b); } }
    } else {
      // where each frequency sits in the room: energy vector of every band over all speakers
      for (let b = 0; b < PB; b++) { let vx = 0, vy = 0, tot = 0;
        for (const sp of sps) { const D = pDb[sp.i]; if (!D) continue; const e = Math.pow(10, D[b] / 10) * (sp.top ? 0.7 : 1); tot += e; vx += e * Math.sin(sp.az); vy += e * Math.cos(sp.az); }
        const lv = lvB(10 * Math.log10(tot + 1e-14)); if (lv < 0.04) continue;
        const mag = Math.min(1, Math.hypot(vx, vy) / (tot + 1e-30)), dir = Math.atan2(vx, vy), spread = (1 - mag) * 0.9;
        for (let k = 0; k < 3; k++) { const an = dir + (rnd() - 0.5) * spread * SPR2, r = Rin * Math.max(0.04, Math.min(0.97, 0.06 + 0.9 * mag + (rnd() - 0.5) * 0.08 * SPR2));
          dot(cxp + Math.sin(an) * r, cyp - Math.cos(an) * r, pSF('f' + b, 10 * Math.log10(tot + 1e-14)), 3 + 6 * lv, 0.2 + 0.8 * lv * lv, b); } }
    }
    a.globalAlpha = 1; a.globalCompositeOperation = 'source-over';
    g.drawImage(pAcc, 0, 0, W, H);
  }

  /* ---- Sound field with heights (prototype): Layers (two plans side by side), 3D (fixed oblique), Dome (drag to turn) ---- */
  const CAM0 = [0, 0.55]; let camYaw = CAM0[0], camPit = CAM0[1];
  const EL_TOP = Math.PI / 4; // top speakers at 45° (ITU-R BS.2051 upper layer)
  function sf3D(g, W, H, sps, view, tint, BASE, lvOf, now, pmode, lfeW) {
    // same size and centre whether the LFE meter is shown or not: room for it is kept on both sides
    const Wd = W - 80, layers = view === 'layers';
    const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`, lite = c => c.map(v => Math.round(v + (255 - v) * 0.55));
    // projection of (azimuth, layer, r in 0..1 within the layer) to the screen; returns [x, y, scale, depth]
    let proj, P3 = null;
    if (layers) {
      const R = Math.max(20, Math.min(Wd / 4 - 26, H / 2 - 34)), cL = [W / 2 - Wd * 0.24, H / 2 - 4], cT = [W / 2 + Wd * 0.24, H / 2 - 4];
      proj = (az, top, r) => { const c = top ? cT : cL; return [c[0] + Math.sin(az) * r * R, c[1] - Math.cos(az) * r * R, R / 110, 0]; };
      g.font = FONT; g.fillStyle = COL.dim; g.textAlign = 'center'; g.fillText('Ear level', cL[0], H - 8); g.fillText('Height', cT[0], H - 8);
    } else {
      const yaw = camYaw, pit = camPit, cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pit), spt = Math.sin(pit);
      const top = Math.max(cp + 0.25 * spt, spt), bot = spt, SC = Math.max(20, Math.min(Wd / 2.5, (H - 36) / (top + bot + 0.15))), cx0 = W / 2, cy0 = 18 + top * SC;
      P3 = (x, y, z) => { const X = x * cyw - y * syw, Y = x * syw + y * cyw, up = z * cp + Y * spt, dp = Y * cp - z * spt, s = 3.4 / (3.4 + dp); return [cx0 + X * s * SC, cy0 - up * s * SC, s * SC / 110, dp]; };
      proj = (az, top, r) => { const k = top ? Math.cos(EL_TOP) : 1; return P3(Math.sin(az) * r * k, Math.cos(az) * r * k, top ? Math.sin(EL_TOP) : 0); };
    }
    const path = (pts, close) => { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); if (close) g.closePath(); };
    const ring = (top, r) => Array.from({ length: 73 }, (_, i) => proj(i / 72 * 2 * Math.PI, top, r));
    const hasTop = sps.some(s => s.top), layersOn = hasTop ? [false, true] : [false];
    // grid: dB rings per layer, dome meridians in 3D
    g.lineWidth = 1;
    for (const top of layersOn) for (const r of [0.33, 0.66, 1]) { g.strokeStyle = r === 1 ? 'rgba(120,140,160,.28)' : 'rgba(120,140,160,.14)'; path(ring(top, r), true); g.stroke(); }
    if (P3) {
      for (const sp of sps.filter(s => s.top)) { const a = proj(sp.az, true, 1), b = proj(sp.az, false, Math.cos(EL_TOP)); g.setLineDash([3, 4]); g.strokeStyle = 'rgba(180,140,255,.25)'; path([a, b]); g.stroke(); g.setLineDash([]); }
    }
    // particles (same three styles), placed in each layer
    if (pmode !== 'off') pDraw3(g, W, H, sps, pmode, proj, now);
    // energy shape of each layer
    const RNG = 40;
    const shape = top => {
      const L = sps.filter(s => s.top === top); if (!L.length) return null;
      const NA = 120, pts = [];
      for (let k = 0; k < NA; k++) { const a = k / NA * 2 * Math.PI; let e = 0; for (const sp of L) { const c = Math.cos(a - sp.az); if (c > 0) e += chMs[sp.i] * c ** 6; } pts.push(proj(a, top, 0.84 * Math.max(0.03, Math.min(1, (10 * Math.log10(2 * e + 1e-12) + RNG) / RNG)))); }
      return pts;
    };
    // bananas: thick glowing arcs on each layer's outer ring, sorted back to front
    const arcs = [];
    for (const top of layersOn) {
      const L = sps.filter(s => s.top === top).sort((a, b) => a.az - b.az);
      L.forEach((sp, j) => {
        const prev = L[(j - 1 + L.length) % L.length], next = L[(j + 1) % L.length];
        let a0 = (sp.az + (j ? prev.az : prev.az - 2 * Math.PI)) / 2, a1 = (sp.az + (j < L.length - 1 ? next.az : next.az + 2 * Math.PI)) / 2;
        if (L.length <= 2) { a0 = sp.az - 0.5; a1 = sp.az + 0.5; }
        { const lim = top ? 0.42 : 0.7; a0 = Math.max(a0, sp.az - lim); a1 = Math.min(a1, sp.az + lim); } // a segment never spans more than ±40° (LCR, 5.1 rears)
        const pts = Array.from({ length: 13 }, (_, i) => proj(a0 + 0.03 + (a1 - a0 - 0.06) * i / 12, top, 1));
        arcs.push({ sp, pts, depth: pts[6][3], j });
      });
    }
    arcs.sort((a, b) => b.depth - a.depth);
    for (const { sp, pts, j } of arcs) {
      const lv = lvOf(chDisp[sp.i]), col = tint(sp.n), sc = pts[6][2], wdt = 11 * sc;
      const shimmer = 1 + 0.07 * lv * Math.sin(now / 90 + j * 2.1) * Math.sin(now / 157 + j);
      g.lineCap = 'butt'; path(pts); g.lineWidth = wdt; g.strokeStyle = 'rgba(140,160,180,.08)'; g.stroke();
      g.save(); path(pts); g.lineWidth = wdt; g.strokeStyle = rgba(lite(col), (0.1 + 0.9 * Math.pow(lv, 1.25)) * shimmer); g.shadowColor = rgba(col, 0.95 * lv); g.shadowBlur = 26 * lv; g.stroke(); g.restore();
      if (lv > 0.25) { g.save(); path(pts); g.lineWidth = 1.5; g.strokeStyle = `rgba(255,255,255,${(0.75 * (lv - 0.25) / 0.75 * shimmer).toFixed(3)})`; g.shadowColor = rgba(lite(col), 1); g.shadowBlur = 10; g.stroke(); g.restore(); }
      const lp = proj(sp.az, sp.top, 1.17); g.font = FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = sp.top ? COL.s : COL.dim; g.fillText(sp.n, lp[0], lp[1]);
    }
    // bubbles and balance point last, so nothing covers them
    for (const top of layersOn) { const pts = shape(top); if (!pts) continue; path(pts, true); g.fillStyle = pmode !== 'off' ? 'rgba(76,198,255,.06)' : 'rgba(76,198,255,.14)'; g.fill(); g.lineWidth = 2; g.strokeStyle = top ? COL.s : COL.m; g.stroke(); }
    let vx = 0, vy = 0, vz = 0, se = 0;
    for (const sp of sps) { const e = chMs[sp.i], el = sp.top ? EL_TOP : 0; se += e; vx += e * Math.sin(sp.az) * Math.cos(el); vy += e * Math.cos(sp.az) * Math.cos(el); vz += e * Math.sin(el); }
    if (se > 1e-12) {
      vx /= se; vy /= se; vz /= se;
      if (P3) { const p = P3(vx, vy, vz), f = P3(vx, vy, 0); g.setLineDash([2, 3]); g.strokeStyle = 'rgba(95,211,138,.6)'; g.lineWidth = 1; path([f, p]); g.stroke(); g.setLineDash([]); g.beginPath(); g.arc(f[0], f[1], 2.5, 0, 2 * Math.PI); g.fillStyle = 'rgba(95,211,138,.5)'; g.fill(); g.beginPath(); g.arc(p[0], p[1], 5, 0, 2 * Math.PI); g.fillStyle = COL.ok; g.fill(); }
      else for (const top of layersOn) { let x = 0, y = 0, e = 0; for (const sp of sps.filter(s => s.top === top)) { x += chMs[sp.i] * Math.sin(sp.az); y += chMs[sp.i] * Math.cos(sp.az); e += chMs[sp.i]; } if (e < 1e-12) continue; const p = proj(Math.atan2(x, y), top, Math.hypot(x, y) / e); g.beginPath(); g.arc(p[0], p[1], 5, 0, 2 * Math.PI); g.fillStyle = COL.ok; g.fill(); }
    }
  }
  // particles for the layered / 3D views: same three styles as the flat view
  let pAcc3 = null;
  function pDraw3(g, W, H, sps, mode, proj, now) {
    pAnalyse(now);
    if (!pAcc3 || pAcc3.width !== W || pAcc3.height !== H) { pAcc3 = document.createElement('canvas'); pAcc3.width = W; pAcc3.height = H; }
    const a = pAcc3.getContext('2d'), lvB = pLv, rnd = Math.random, PSZ = pSize(), SPR2 = pSpread();
    a.globalCompositeOperation = 'destination-out'; a.fillStyle = 'rgba(0,0,0,.28)'; a.fillRect(0, 0, W, H); a.globalCompositeOperation = 'lighter';
    const dot = (p, spr, s, al, b) => { const fs2 = b == null ? 1 : fSize(b), z = s * p[2] * 1.1 * PSZ * fs2; a.globalAlpha = Math.min(1, 0.5 * al); a.drawImage(spr, p[0] - z, p[1] - z, 2 * z, 2 * z); if (fs2 < 0.8) { a.globalAlpha = Math.min(1, 0.6 * al); a.fillStyle = '#fff'; a.fillRect(p[0] - 0.75, p[1] - 0.75, 1.5, 1.5); } };
    if (mode === 'rays') {
      for (const sp of sps) { const D = pDb[sp.i]; if (!D) continue;
        for (let b = 0; b < PB; b++) { const lv = lvB(D[b]); if (lv < 0.04) continue; dot(proj(sp.az + (rnd() - 0.5) * 0.12 * SPR2, sp.top, 0.12 + 0.8 * b / (PB - 1)), pS(sp.i, b), 3 + 5 * lv, 0.25 + 0.75 * lv * lv, b); } }
    } else if (mode === 'clouds') {
      for (const sp of sps) { const D = pDb[sp.i]; if (!D) continue;
        let tot = 0; const w = new Float64Array(PB); for (let b = 0; b < PB; b++) { w[b] = Math.pow(10, D[b] / 10); tot += w[b]; }
        const n = Math.round(22 * lvB(10 * Math.log10(tot + 1e-14)));
        for (let k = 0; k < n; k++) { let u = rnd() * tot, b = 0; while (b < PB - 1 && (u -= w[b]) > 0) b++; dot(proj(sp.az + (rnd() - 0.5) * 0.45 * SPR2, sp.top, Math.max(0.35, Math.min(0.97, 0.82 + (rnd() - 0.5) * 0.2 * SPR2))), pS(sp.i, b), 2.5 + 5 * lvB(D[b]), 0.2 + 0.7 * lvB(D[b]), b); } }
    } else {
      for (const top of [false, true]) { const L = sps.filter(s => s.top === top); if (!L.length) continue;
        for (let b = 0; b < PB; b++) { let vx = 0, vy = 0, tot = 0; for (const sp of L) { const D = pDb[sp.i]; if (!D) continue; const e = Math.pow(10, D[b] / 10); tot += e; vx += e * Math.sin(sp.az); vy += e * Math.cos(sp.az); }
          const lv = lvB(10 * Math.log10(tot + 1e-14)); if (lv < 0.04) continue; const mag = Math.min(1, Math.hypot(vx, vy) / (tot + 1e-30)), dir = Math.atan2(vx, vy);
          for (let k = 0; k < 3; k++) dot(proj(dir + (rnd() - 0.5) * (1 - mag) * 0.9 * SPR2, top, Math.max(0.04, Math.min(0.95, 0.06 + 0.86 * mag + (rnd() - 0.5) * 0.08 * SPR2))), pSF((top ? 't' : 'e') + b, 10 * Math.log10(tot + 1e-14)), 3 + 6 * lv, 0.2 + 0.8 * lv * lv, b); } }
    }
    a.globalAlpha = 1; a.globalCompositeOperation = 'source-over'; g.drawImage(pAcc3, 0, 0, W, H);
  }

  {
    let drag = null;
    cVec.addEventListener('pointerdown', e => { if ($('sfview').value !== '3d' || $('sf2d').checked || $('sfm').value !== 'field') return; drag = [e.clientX, e.clientY, camYaw, camPit]; cVec.setPointerCapture(e.pointerId); });
    cVec.addEventListener('pointermove', e => { if (!drag) return; camYaw = drag[2] + (e.clientX - drag[0]) * 0.008; camPit = Math.max(0.15, Math.min(1.5, drag[3] + (e.clientY - drag[1]) * 0.006)); dirty = true; });
    cVec.addEventListener('pointerup', () => { drag = null; });
    cVec.addEventListener('dblclick', () => { camYaw = CAM0[0]; camPit = CAM0[1]; dirty = true; });
  }
  // the colour chosen in settings, for the speakers (Sound field) and the dots (Lissajous)
  const sfBase = () => ({ b: [70, 160, 255], gr: [170, 182, 198], p: [255, 112, 196], y: [250, 212, 70], v: [160, 112, 255], g: [70, 230, 140] }[$('sfcol').value] || [70, 160, 255]);
  function renderVec(fresh) {
    const resized = fit(cVec, 1), W = cVec._w, H = cVec._h, g = ctx2(cVec, 1), cxp = W / 2, cyp = H / 2;
    const field = $('sfm').value === 'field', d = dpr(), lfe = chIdx('LFE'), showLfe = field && C1s('sflfe') && lfe >= 0;
    const Rr = Math.max(20, Math.min(W - 80, H) / 2 - 30), Rin = Rr - 26; // outer ring = channel meters; inside = field
    const RNG = Vs('sfrng'), MR = Vs('sfmrng'), now = performance.now(), sv = $('sfview').value, v3 = field && !$('sf2d').checked && (sv === '3d' || (sv === 'layers' && sfSpeakers().some(s => s.top)));
    const key = [W, H, field, v3, chNames.join(','), RNG, C1s('sfrings'), C1s('sflab'), C1s('sftop'), showLfe].join('|');
    if (fit(cVecO, d) || ov.vec || key !== sfKey) {
      ov.vec = false; sfKey = key; const o = ctx2(cVecO, d); o.fillStyle = COL.bg; o.fillRect(0, 0, W, H);
      o.strokeStyle = COL.grid; o.lineWidth = 1;
      if (field && !v3) {
        const rings = RNG === 30 ? [-20, -10] : RNG === 40 ? [-30, -20, -10] : [-50, -40, -30, -20, -10];
        if (C1s('sfrings')) {
          for (const db of rings.concat([0])) { o.beginPath(); o.arc(cxp, cyp, Rin * (db + RNG) / RNG, 0, 2 * Math.PI); o.globalAlpha = db ? 1 : 0.6; o.stroke(); }
          o.globalAlpha = 1;
          let lastY = -1e9; for (const db of rings) { const y = cyp + Rin * (db + RNG) / RNG + 1; if (y - lastY < 14) continue; lastY = y; label(o, fr(db, 0), cxp, y, 'center'); }
        }
        for (const sp of sfSpeakers()) if (!sp.top) { o.beginPath(); o.moveTo(cxp, cyp); o.lineTo(cxp + Math.sin(sp.az) * Rr, cyp - Math.cos(sp.az) * Rr); o.stroke(); }
        if (C1s('sflab')) for (const sp of sfSpeakers()) { const r = sp.top ? Rin * 0.78 : Rr + 14; label(o, sp.n, cxp + Math.sin(sp.az) * r, cyp - Math.cos(sp.az) * r, 'center', sp.top ? COL.s : COL.dim); }
        if (showLfe) label(o, 'LFE', W - 18, H - 10, 'center');
      } else if (!field) {
        const rad = Math.max(2, Math.min(W, H) / 2 - 18);
        o.beginPath(); o.arc(cxp, cyp, rad, 0, 2 * Math.PI);
        for (const a of [0, Math.PI / 4, Math.PI / 2, 3 * Math.PI / 4]) { o.moveTo(cxp - rad * Math.cos(a), cyp - rad * Math.sin(a)); o.lineTo(cxp + rad * Math.cos(a), cyp + rad * Math.sin(a)); }
        o.stroke();
        if (C1s('sflab')) { const r2 = (rad + 8) * Math.SQRT1_2; label(o, 'L', cxp - r2, cyp - r2, 'center'); label(o, 'R', cxp + r2, cyp - r2, 'center'); label(o, 'M', cxp, 10, 'center'); }
      }
    }
    if (!fresh && !resized) return;
    if (field) {
      g.clearRect(0, 0, W, H);
      const sps = sfSpeakers(), ear = sps.filter(s => !s.top).sort((a, b) => a.az - b.az), lvOf = db => { const ag = $('sfag').checked, R = ag ? 40 : MR; return Math.max(0, Math.min(1, (db + (ag ? chOff : 0) + R) / R)); };
      const mcol = db => db > -3 ? COL.anti : db > -12 ? COL.warn : COL.ok;
      // channel meters: peak reading, instant attack, 20 dB/s fall, so short sounds show and nothing flickers on/off
      const dtm = Math.min(0.25, (now - (meterT || now)) / 1000); meterT = now;
      for (let c = 0; c < chDisp.length; c++) { const db = 20 * Math.log10(chPeak[c] + 1e-9); chDisp[c] = Math.max(db, chDisp[c] - 20 * dtm); chPeak[c] = 0; }
      // auto gain: the loudest channel (LFE aside) reaches full brightness; instant up, 6 dB/s down
      { let mx = -120; sps.forEach(sp => { if (chDisp[sp.i] > mx) mx = chDisp[sp.i]; }); const tgt = Math.max(0, Math.min(60, -mx)); chOff = tgt < chOff ? tgt : chOff + Math.min(tgt - chOff, 6 * dtm); }
      // each "banana" glows with the level of its channel (brightness only); orange / red only when its pair is out of phase
      const BASE = sfBase();
      // colour blends smoothly (no flicker on wide, uncorrelated material): base until 0, orange at −0.3, red from −0.7
      const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * Math.max(0, Math.min(1, t))));
      const tint = name => { const c = pairOf(name); if (c == null || c >= 0) return BASE; return c > -0.3 ? mix(BASE, [255, 154, 46], -c / 0.3) : mix([255, 154, 46], [255, 52, 40], (-c - 0.3) / 0.4); };
      const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`, lite = c => c.map(v => Math.round(v + (255 - v) * 0.55));
      const glowArc = (r0, r1, b0, b1, col, lv, seed) => {
        const shimmer = 1 + 0.07 * lv * Math.sin(now / 90 + seed * 2.1) * Math.sin(now / 157 + seed);
        const a = Math.min(1, (0.1 + 0.9 * Math.pow(lv, 1.25)) * shimmer);
        g.beginPath(); g.arc(cxp, cyp, r1, b0, b1); g.arc(cxp, cyp, r0, b1, b0, true); g.closePath();
        const gr = g.createRadialGradient(cxp, cyp, r0, cxp, cyp, r1);
        gr.addColorStop(0, rgba(col, a * 0.55)); gr.addColorStop(0.5, rgba(lite(col), a)); gr.addColorStop(1, rgba(col, a * 0.55));
        g.save(); g.shadowColor = rgba(col, Math.min(1, 0.95 * lv)); g.shadowBlur = 26 * lv; g.fillStyle = gr; g.fill(); g.restore();
        if (lv > 0.25) { // bright core, like a flash inside a cloud
          g.save(); g.beginPath(); g.arc(cxp, cyp, (r0 + r1) / 2, b0 + 0.03, b1 - 0.03); g.lineWidth = 1.5;
          g.strokeStyle = `rgba(255,255,255,${(0.75 * (lv - 0.25) / 0.75 * shimmer).toFixed(3)})`; g.shadowColor = rgba(lite(col), 1); g.shadowBlur = 10; g.stroke(); g.restore();
        }
      };
      if (!v3) ear.forEach((sp, j) => {
        const prev = ear[(j - 1 + ear.length) % ear.length], next = ear[(j + 1) % ear.length];
        let a0 = (sp.az + (j ? prev.az : prev.az - 2 * Math.PI)) / 2, a1 = (sp.az + (j < ear.length - 1 ? next.az : next.az + 2 * Math.PI)) / 2;
        if (ear.length === 1) { a0 = sp.az - 0.4; a1 = sp.az + 0.4; }
        if (ear.length === 2) { a0 = sp.az - 0.5; a1 = sp.az + 0.5; }
        a0 = Math.max(a0, sp.az - 0.7); a1 = Math.min(a1, sp.az + 0.7);
        const s0 = a0 - Math.PI / 2 + 0.02, s1 = a1 - Math.PI / 2 - 0.02;
        g.beginPath(); g.arc(cxp, cyp, Rr, s0, s1); g.arc(cxp, cyp, Rr - 14, s1, s0, true); g.closePath(); g.fillStyle = 'rgba(140,160,180,.07)'; g.fill();
        glowArc(Rr - 14, Rr, s0, s1, tint(sp.n), lvOf(chDisp[sp.i]), j);
      });
      // tops: small inner bananas, same rule
      if (!v3) sps.filter(s => s.top).forEach((sp, j) => {
        const r = Rin * 0.86, b0 = sp.az - Math.PI / 2 - 0.22, b1 = sp.az - Math.PI / 2 + 0.22;
        g.beginPath(); g.arc(cxp, cyp, r + 3, b0, b1); g.arc(cxp, cyp, r - 3, b1, b0, true); g.closePath(); g.fillStyle = 'rgba(140,160,180,.07)'; g.fill();
        glowArc(r - 3, r + 3, b0, b1, tint(sp.n), lvOf(chDisp[sp.i]), j + 20);
      });
      // LFE: vertical bar in the corner (not part of the field), height and brightness follow the level
      if (showLfe) {
        const lv = lvOf(chDisp[lfe]), bx = W - 24, bh = Math.min(120, H - 40), by = H - 22 - bh;
        g.fillStyle = 'rgba(140,160,180,.07)'; g.fillRect(bx, by, 12, bh);
        if (lv > 0) { g.save(); g.shadowColor = rgba(BASE, lv); g.shadowBlur = 18 * lv; g.fillStyle = rgba(lite(BASE), 0.25 + 0.75 * lv); g.fillRect(bx, by + bh * (1 - lv), 12, bh * lv); g.restore(); }
      }
      const pmode = $('sfpart').value;
      if (v3) { sf3D(g, W, H, sps, $('sfview').value, tint, BASE, lvOf, now, pmode, showLfe ? 40 : 0); $('vg').textContent = layName; return; }
      if (pmode !== 'off') pDraw(g, W, H, cxp, cyp, Rin, sps, pmode, now);
      // energy shape: each channel radiates a lobe around its direction; radius = level in dB over the chosen range
      const NA = 180, rr = new Float64Array(NA), pw = Vs('sflobe'); let sx = 0, sy = 0, se = 0;
      for (const sp of sps) { const e = chMs[sp.i] * (sp.top ? 0.7 : 1); se += e; sx += e * Math.sin(sp.az); sy += e * Math.cos(sp.az); }
      for (let k = 0; k < NA; k++) {
        const a = k / NA * 2 * Math.PI; let e = 0;
        for (const sp of sps) { const c = Math.cos(a - sp.az); if (c > 0) e += chMs[sp.i] * (sp.top ? 0.7 : 1) * c ** pw; }
        const db = 10 * Math.log10(2 * e + 1e-12); rr[k] = Rin * Math.max(0.02, Math.min(1, (db + RNG) / RNG));
      }
      g.beginPath();
      for (let k = 0; k <= NA; k++) { const a = (k % NA) / NA * 2 * Math.PI, r = (rr[(k - 1 + NA) % NA] + 2 * rr[k % NA] + rr[(k + 1) % NA]) / 4, x = cxp + Math.sin(a) * r, y = cyp - Math.cos(a) * r; k ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.closePath(); if (C1s('sffill')) { g.fillStyle = $('sfpart').value !== 'off' ? 'rgba(76,198,255,.06)' : 'rgba(76,198,255,.16)'; g.fill(); } g.lineWidth = 2; g.strokeStyle = COL.m; g.stroke();
      // balance point: energy-weighted direction
      if (C1s('sfbal') && se > 1e-12) { g.beginPath(); g.arc(cxp + sx / se * Rin, cyp - sy / se * Rin, 5, 0, 2 * Math.PI); g.fillStyle = COL.ok; g.fill(); }
      $('vg').textContent = layName;
      return;
    }
    // Lissajous on the L/R downmix
    // fade to transparent so the grid underneath stays visible
    if (resized) g.clearRect(0, 0, W, H); else { g.globalCompositeOperation = 'destination-out'; g.fillStyle = `rgba(0,0,0,${(1 - Vs('sfpers')).toFixed(2)})`; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over'; }
    const rad = Math.max(2, Math.min(W, H) / 2 - 18), n = Math.min(Vs('sfpts'), total, vL.length); readDmx(total, n, vL, vR);
    let pr = 1e-12; for (let i = 0; i < n; i++) { const a = vR[i] - vL[i], m = vL[i] + vR[i]; pr = Math.max(pr, a * a + m * m); }
    pr = Math.sqrt(pr);
    const target = $('agc').checked ? Math.min(30, 1.84 / pr) : 1;
    vgain = target < vgain ? target : vgain + (target - vgain) * 0.06;
    const sc = rad / 2 * vgain, ds = Vs('sfdot'), dh = ds / 2;
    g.save(); g.beginPath(); g.arc(cxp, cyp, rad, 0, 2 * Math.PI); g.clip();
    g.fillStyle = `rgb(${sfBase().join(',')})`; g.globalAlpha = 0.6; g.beginPath();
    for (let i = 0; i < n; i++) g.rect(cxp + (vR[i] - vL[i]) * sc - dh, cyp - (vL[i] + vR[i]) * sc - dh, ds, ds);
    g.fill(); g.restore();
    $('vg').textContent = vgain > 1.05 ? `×${fr(vgain)}` : '';
  }

  /* ================= Loudness ================= */
  const LP = {
    r128: { t: -23, tol: 0.5, tp: -1, u: 'LUFS', n: 'EBU R128' },
    a85: { t: -24, tol: 2, tp: -2, u: 'LKFS', n: 'ATSC A/85' },
    nfx: { t: -27, tol: 2, tp: -2, u: 'LKFS', n: 'Netflix', dlg: "Netflix measures dialogue only (BS.1770-1). This meter reads the full programme: confirm with a dialogue-gated meter.", tip: "Netflix: −27 LKFS ±2 LU dialogue-gated (BS.1770-1), true peak −2 dBTP, limiters at −2.3 recommended; loudness and peaks of Atmos mixes measured on a 5.1 re-render." },
    dsn: { t: -27, tol: 2, tp: -2, u: 'LKFS', n: 'Disney+', dlg: "Disney+ measures dialogue only. This meter reads the full programme: confirm with a dialogue-gated meter." },
    apv: { t: -24, tol: 2, tp: -2, u: 'LKFS', n: 'Prime Video', dlg: "Prime Video measures dialogue on long-form content. This meter reads the full programme." },
    m16: { t: -16, tol: 1, tp: -1, u: 'LUFS', n: '−16 LUFS' },
    m14: { t: -14, tol: 1, tp: -1, u: 'LUFS', n: '−14 LUFS' },
  };
  const preset = () => LP[$('target').value] || LP.r128;
  const cLh = $('cLh'), cLhO = $('cLhO'); let lastLoudTxt = 0;
  // no alert on silence: correlation means nothing without signal (below about −70 dBFS)
  const corrEnergy = () => corr.ll + corr.rr > 1e-7 * fs * (corr.tau || 0.3);
  function updateMeters(now) {
    if (now - lastLoudTxt <= 100) return false;
    lastLoudTxt = now;
    const P = preset(), tg = P.t, I = loud.I, tpl = 20 * Math.log10(Math.max(loud.truePeak(), 1e-9)), spk = 20 * Math.log10(Math.max(loud.samplePeak(), 1e-9));
    $('lI').textContent = fr(I); $('lM').textContent = fr(loud.M); $('lS').textContent = fr(loud.S);
    $('lR').textContent = fr(loud.LRA); $('lT').textContent = total ? fr(tpl) : '−∞'; $('lP').textContent = total ? fr(spk) : '−∞';
    $('lI').style.color = !isFinite(I) ? COL.dim : Math.abs(I - tg) <= P.tol ? COL.ok : I > tg ? COL.anti : COL.warn;
    $('lT').style.color = tpl > P.tp ? COL.anti : COL.ink;
    $('lTu').textContent = `dBTP (max ${fr(P.tp, 0)})`;
    $('lD').textContent = (isFinite(I) ? `${I - tg >= 0 ? '+' : '−'}${fr(Math.abs(I - tg))} LU · ` : '') + `target ${fr(tg, 0)} ${P.u} ±${fr(P.tol, P.tol % 1 ? 1 : 0)}`;
    $('lN').hidden = !P.dlg; $('lN').textContent = P.dlg || ''; $('lN').title = P.tip || '';
    $('lSrc').textContent = loudNote;
    // one bar from 0 to the value: green, glowing orange below 0 (only with signal)
    const c = corr.value, neg = c < 0 && total > 0 && corrEnergy(), bar = $('cbar');
    $('cv').textContent = (c >= 0 ? '+' : '−') + Math.abs(c).toFixed(2); $('cv').style.color = neg ? '#ff9a2e' : COL.ink;
    bar.style.left = (50 + Math.min(0, c) * 50) + '%'; bar.style.width = Math.abs(c) * 50 + '%'; bar.classList.toggle('neg', neg);
    const BR = 12, b = Math.max(-BR, Math.min(BR, corr.balance));
    $('bv').textContent = Math.abs(corr.balance) < 0.05 ? '0.0 dB' : (corr.balance < 0 ? 'L ' : 'R ') + fr(Math.abs(corr.balance)) + ' dB';
    $('bm').style.left = ((b + BR) / (2 * BR) * 100) + '%';
    return true;
  }
  function renderLoud() {
    const P = preset(), tg = P.t, d = dpr(); fit(cLh, d);
    const W = cLh._w, H = cLh._h, x0 = 34, pw = W - 40, ph = H - 8, top = tg + 12, bot = tg - 24, g = ctx2(cLh, d);
    const Y = v => 4 + ph * (top - Math.max(bot, Math.min(top, v))) / (top - bot);
    g.clearRect(0, 0, W, H);
    const h = loud.hist, n = 600, line = (idx, col, lw) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); let on = false; for (let i = 0; i < h.length; i++) { const v = h[i][idx], x = x0 + pw * (n - h.length + i) / (n - 1); if (!isFinite(v)) { on = false; continue; } on ? g.lineTo(x, Y(v)) : g.moveTo(x, Y(v)); on = true; } g.stroke(); };
    line(0, 'rgba(160,175,190,.45)', 1); line(1, COL.l, 1.8);
    if (fit(cLhO, d) || ov.lh) {
      ov.lh = false; const o = ctx2(cLhO, d); o.clearRect(0, 0, W, H);
      o.fillStyle = 'rgba(95,211,138,.09)'; o.fillRect(x0, Y(tg + P.tol), pw, Math.max(1, Y(tg - P.tol) - Y(tg + P.tol)));
      o.strokeStyle = COL.ok; o.globalAlpha = 0.6; o.setLineDash([4, 4]); o.lineWidth = 1; o.beginPath(); o.moveTo(x0, Y(tg)); o.lineTo(x0 + pw, Y(tg)); o.stroke(); o.setLineDash([]); o.globalAlpha = 1;
      label(o, fr(tg, 0), x0 - 6, Y(tg), 'right', COL.ok); label(o, fr(top, 0), x0 - 6, Y(top) + 6, 'right'); label(o, fr(bot, 0), x0 - 6, Y(bot) - 6, 'right');
    }
  }

  const safe = (el, fn) => { if (visible(el)) try { fn(); } catch (err) { console.error(err); } };
  function render(fresh, now) {
    safe(cNeb, () => renderNeb(now));
    safe(cVec, () => renderVec(fresh));
    for (const p of panels.values()) if (p.render) safe(p.el.querySelector('canvas.dyn'), p.render);
    if (updateMeters(now) || ov.lh) safe(cLh, renderLoud);
  }

  /* ================= Audio input =================
     In the app: native helper, every channel of the device. In a browser: getUserMedia, stereo only. */
  // the input, format and analysis details are already in the top bar: only problems are shown here, in red
  const status = (t, warn) => { $('status').textContent = warn ? t : ''; $('status').hidden = !warn; $('status').classList.toggle('warn', !!warn); };
  let devInfo = null, devCh = 2, devName = '';
  /* ================= Input matrix: any device input to any format channel, with a level per route ================= */
  // gains in dB per cell (row = device input, column = format channel); null = not routed. Saved per device size, format and order.
  let MAT = null, matRoutes = null, matBuf = new Float32Array(0);
  const matKey = () => devCh + '|' + layName + '|' + $('ord').value;
  const matIdentity = () => { const m = []; for (let i = 0; i < devCh; i++) { m.push([]); for (let o = 0; o < chNames.length; o++) m[i].push(i === o ? 0 : null); } return m; };
  function matCompile() {
    let ident = devCh >= chNames.length;
    matRoutes = chNames.map((_, o) => { const r = []; for (let i = 0; i < devCh; i++) { const g = MAT[i][o]; if (g != null) r.push([i, Math.pow(10, g / 20)]); if ((g != null) !== (i === o) || (g != null && g !== 0)) ident = false; } return r; });
    if (ident) matRoutes = null; // plain one-to-one: no remix needed
  }
  function matLoad() {
    const all = store.get('betteranalyse-matrix', {}), m = all[matKey()];
    MAT = Array.isArray(m) && m.length === devCh && m.every(r => Array.isArray(r) && r.length === chNames.length) ? m : matIdentity();
    matCompile(); matDraw();
  }
  function matSave() { const all = store.get('betteranalyse-matrix', {}); all[matKey()] = MAT; store.set('betteranalyse-matrix', all); matCompile(); }
  // remix one block of interleaved device samples into the format's channels
  function matApply(x, nch) {
    const n = Math.floor(x.length / nch), no = chNames.length;
    if (matBuf.length < n * no) matBuf = new Float32Array(n * no);
    const y = matBuf.subarray(0, n * no);
    for (let o = 0; o < no; o++) {
      const r = matRoutes[o];
      for (let s = 0, a = 0, b = o; s < n; s++, a += nch, b += no) { let v = 0; for (let k = 0; k < r.length; k++) { const i = r[k][0]; if (i < nch) v += r[k][1] * x[a + i]; } y[b] = v; }
    }
    return y;
  }
  const fmtG = g => g === 0 ? '0' : (g > 0 ? '+' : '−') + Math.abs(+g.toFixed(1));
  function matDraw() {
    const T = $('matT'); if (!T || $('matWin').hidden || !MAT) return;
    let h = '<thead><tr><th></th>' + chNames.map(c => `<th>${esc(c)}</th>`).join('') + '</tr></thead><tbody>';
    for (let i = 0; i < devCh; i++) {
      h += `<tr><th>In ${i + 1}</th>`;
      for (let o = 0; o < chNames.length; o++) { const g = MAT[i][o]; h += `<td data-i="${i}" data-o="${o}" class="${g == null ? '' : 'on' + (g < -0.05 ? ' low' : g > 0.05 ? ' hot' : '')}" title="In ${i + 1} → ${esc(chNames[o])}">${g == null ? '' : fmtG(g)}</td>`; }
      h += '</tr>';
    }
    T.innerHTML = h + '</tbody>';
    const routed = MAT.flat().filter(g => g != null).length;
    $('matInfo').textContent = `${devCh} inputs → ${layName} (${chNames.length} ch) · ${routed} route${routed === 1 ? '' : 's'}${matRoutes ? '' : ' · one to one'}`;
    placeAll();
  }
  {
    const T = $('matT'); let clickT = 0;
    T.addEventListener('click', e => {
      const td = e.target.closest('td'); if (!td || td.querySelector('input')) return;
      clearTimeout(clickT);
      clickT = setTimeout(() => { const i = +td.dataset.i, o = +td.dataset.o; MAT[i][o] = MAT[i][o] == null ? 0 : null; matSave(); matDraw(); }, 230);
    });
    T.addEventListener('dblclick', e => {
      const td = e.target.closest('td'); if (!td) return; clearTimeout(clickT);
      const i = +td.dataset.i, o = +td.dataset.o, inp = document.createElement('input');
      inp.type = 'text'; inp.inputMode = 'decimal'; inp.value = MAT[i][o] == null ? '0' : String(+MAT[i][o].toFixed(1));
      td.textContent = ''; td.append(inp); inp.select();
      let done = false;
      const commit = ok => {
        if (done) return; done = true;
        if (ok) { const t = inp.value.trim().replace(',', '.').replace('−', '-'); if (t === '' || /^(off|x|-inf)$/i.test(t)) MAT[i][o] = null; else { const v = parseFloat(t); if (isFinite(v)) MAT[i][o] = Math.max(-60, Math.min(12, v)); } matSave(); }
        matDraw();
      };
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') commit(true); else if (ev.key === 'Escape') commit(false); });
      inp.addEventListener('blur', () => commit(true));
    });
    $('matId').addEventListener('click', () => { MAT = matIdentity(); matSave(); matDraw(); });
    $('matClr').addEventListener('click', () => { MAT = MAT.map(r => r.map(() => null)); matSave(); matDraw(); });
    const open = on => { $('matWin').hidden = !on; $('matBtn').setAttribute('aria-pressed', on); matDraw(); placeAll(); };
    $('matBtn').addEventListener('click', () => open($('matWin').hidden));
    $('matX').addEventListener('click', () => open(false));
  }

  function setFormat() {
    const want = $('fmt').value, ord = $('ord').value;
    layName = want === 'auto' ? (AUTO[devCh] || (devCh >= 16 ? '9.1.6' : devCh >= 12 ? '7.1.4' : devCh >= 8 ? '7.1' : devCh >= 6 ? '5.1' : '2.0')) : want;
    chNames = ordered(LAYOUTS[layName], ord);
    nIn = Math.max(chNames.length, 1);
    { const tops = chNames.some(n => TOP.has(n)); $('sftop').closest('label').hidden = !tops; viewVis(); }
    buildPairs();
    matLoad();
    initEngines();
    for (const p of panels.values()) p.refreshSources && p.refreshSources();
    ov.vec = true; ov.neb = true; dirty = true;
    const miss = chNames.length > devCh;
    status(`Input: ${devName || 'none'} · ${devCh} ch · ${fs / 1000} kHz · ${layName} ${ord === 'itu' ? 'ITU-R/SMPTE' : ord === 'film' ? 'Film' : 'DTS'}: ${chNames.join(' ')}` + (miss ? ` · the device only has ${devCh} channels, missing ones read silence` : ''), miss);
  }
  // --- native path
  async function startNative(uid) {
    const h = await window.native.start(uid || null);
    if (!h || h.error) { status('Audio input could not start: ' + ((h && h.error) || 'no answer from the capture helper') + '. Allow microphone access in System Settings > Privacy & Security.', true); return; }
    fs = h.rate; devCh = h.channels; devName = h.name;
    store.set('betteranalyse-device', h.uid);
    setFormat();
  }
  async function initNative() {
    const list = await window.native.devices();
    if (!list) { status('The capture helper is missing: rebuild the app with npm run build.', true); return false; }
    const sel = $('dev'), saved = store.get('betteranalyse-device', '');
    sel.innerHTML = list.map(d => `<option value="${esc(d.uid)}">${esc(d.name)} (${d.channels} ch)</option>`).join('');
    const pick = list.find(d => d.uid === saved) || list.find(d => d.default) || list[0];
    if (!pick) { status('No audio input device found.', true); return true; }
    sel.value = pick.uid;
    window.native.onPcm(u8 => { const f = new Float32Array(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)); onFrames(f, devCh); });
    // the helper stops if the device disappears or changes sample rate: restart it as soon as the device is back
    let retry = null;
    window.native.onExit(m => {
      status('Audio input stopped' + (m ? ': ' + m : '.') + ' Reconnecting…', true);
      clearTimeout(retry);
      const again = async () => { const l = await window.native.devices(); if (l && l.some(d => d.uid === sel.value)) { status(''); startNative(sel.value); } else retry = setTimeout(again, 2000); };
      retry = setTimeout(again, m && /rate/.test(m) ? 300 : 1500);
    });
    sel.onchange = () => startNative(sel.value);
    await startNative(pick.uid);
    return true;
  }
  // --- browser path (stereo)
  let ctx = null, cap = null, stream = null, live = null;
  const WORKLET = `class Cap extends AudioWorkletProcessor{constructor(){super();this.n=0;this.B=new Float32Array(512)}
process(i){const a=i[0];if(a&&a.length){const l=a[0],r=a[1]||a[0];for(let k=0;k<l.length;k++){this.B[this.n++]=l[k];this.B[this.n++]=r[k]}
if(this.n>=512){this.port.postMessage(this.B,[this.B.buffer]);this.B=new Float32Array(512);this.n=0}}return true}}
registerProcessor('cap',Cap);`;
  async function startBrowser(auto) {
    try {
      if (!ctx) {
        ctx = new AudioContext({ latencyHint: 'interactive' });
        const mute = ctx.createGain(); mute.gain.value = 0; mute.connect(ctx.destination);
        for (const u of [() => URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })), () => 'data:application/javascript;base64,' + btoa(WORKLET)]) {
          try { await ctx.audioWorklet.addModule(u()); cap = new AudioWorkletNode(ctx, 'cap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit' }); break; } catch (e) { cap = null; }
        }
        if (!cap) { cap = ctx.createScriptProcessor(512, 2, 2); cap.onaudioprocess = e => { const l = e.inputBuffer.getChannelData(0), r = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : l, x = new Float32Array(l.length * 2); for (let k = 0; k < l.length; k++) { x[2 * k] = l[k]; x[2 * k + 1] = r[k]; } onFrames(x, 2); }; }
        else cap.port.onmessage = e => onFrames(e.data, 2);
        cap.connect(mute);
      }
      if (ctx.state === 'suspended') await ctx.resume();
      if (live) { live.disconnect(); stream.getTracks().forEach(t => t.stop()); }
      const id = $('dev').value || store.get('betteranalyse-device', '');
      stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id ? { ideal: id } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } } });
      live = ctx.createMediaStreamSource(stream); live.connect(cap);
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter(x => x.kind === 'audioinput'), cur = stream.getAudioTracks()[0], curId = cur.getSettings ? cur.getSettings().deviceId : '';
      $('dev').innerHTML = devs.map((x, i) => `<option value="${esc(x.deviceId)}">${esc(x.label || 'Input ' + (i + 1))}</option>`).join(''); $('dev').value = curId;
      $('dev').onchange = () => startBrowser(false);
      store.set('betteranalyse-device', curId); $('live').hidden = true;
      fs = ctx.sampleRate; devCh = 2; devName = cur.label || 'default input';
      setFormat();
    } catch (e) { $('live').hidden = false; status(auto ? 'Click Start input and allow microphone access.' : 'Audio input access was refused.', true); }
  }
  async function startInput() { if (window.native) { if (await initNative()) return; } startBrowser(true); }


  /* ================= Floating windows (panorama settings, layout): fixed, never move the analysers ================= */
  function placeFloat(win, anchor, side) {
    if (win.hidden) return;
    const r = anchor.getBoundingClientRect(), w = win.offsetWidth, h = win.offsetHeight, vw = innerWidth, vh = innerHeight, M = 8;
    const clampX = x => Math.min(vw - w - M, Math.max(M, x)), clampY = y => Math.min(vh - h - M, Math.max(M, y));
    let x, y;
    if (side === 'below') { x = clampX(r.right - w); y = clampY(r.bottom + 8); }
    else {
      // right, left, below, above: first spot that leaves the analyser fully visible, else the one hiding the least of it
      const top = clampY(r.top), cands = [[r.right + 10, top], [r.left - w - 10, top], [clampX(r.left), r.bottom + 10], [clampX(r.left), r.top - h - 10]];
      let best = null, bestA = Infinity;
      for (const [cx, cy] of cands) {
        const X = clampX(cx), Y = clampY(cy), ox = Math.max(0, Math.min(X + w, r.right) - Math.max(X, r.left)), oy = Math.max(0, Math.min(Y + h, r.bottom) - Math.max(Y, r.top)), a = ox * oy;
        if (a < bestA) { bestA = a; best = [X, Y]; } if (a === 0) break;
      }
      [x, y] = best;
    }
    win.style.left = x + 'px'; win.style.top = Math.max(M, y) + 'px';
  }
  const nsetp = $('nsetp'), layWin = $('layWin'), sfsetp = $('sfsetp'), matWin = $('matWin'), SEC_NEB = document.querySelector('section.neb'), SEC_SF = document.querySelector('section.sf');
  document.body.append(nsetp, layWin, sfsetp, matWin);
  function placeAll() {
    for (const sec of document.querySelectorAll('main>section')) {
      const d = sec._drawer; if (!d || d.hidden) continue;
      if (sec.offsetParent === null || sec.hidden) sec._setOpen(false); else placeFloat(d, sec, 'side');
    }
    placeFloat(layWin, $('layBtn'), 'below'); placeFloat(matWin, $('matBtn'), 'below');
  }
  /* every panel's settings go in a drawer: a small arrow left of the title opens it beside the panel, never over it */
  function drawerize(sec, win, closeBtn, oldBtn) {
    if (!win) {
      win = document.createElement('div'); win.className = 'nset floatwin'; win.hidden = true;
      win.innerHTML = '<div class="nseth"><b></b><button class="btn sm" type="button">Close</button></div>';
      closeBtn = win.querySelector('.nseth button');
    }
    win.classList.add('tooldrw'); if (oldBtn) oldBtn.remove();
    const ctl = sec.querySelector('.ph .ctl');
    if (ctl && ctl.children.length) {
      const fs = document.createElement('fieldset'); fs.className = 'main'; fs.innerHTML = '<legend>Main</legend>';
      while (ctl.firstChild) fs.append(ctl.firstChild);
      win.querySelector('.nseth').after(fs);
    }
    if (ctl) ctl.textContent = '';
    document.body.append(win);
    const h2 = sec.querySelector('.ph h2'), arrow = document.createElement('button');
    arrow.type = 'button'; arrow.className = 'drw'; arrow.textContent = '›'; arrow.title = 'Settings'; arrow.setAttribute('aria-label', 'Settings'); arrow.setAttribute('aria-expanded', 'false');
    h2.prepend(arrow);
    const setOpen = on => {
      win.hidden = !on; arrow.setAttribute('aria-expanded', on);
      if (on) win.querySelector('.nseth b').textContent = (sec.dataset.name || h2.textContent.replace('›', '').trim()) + ' settings';
      placeAll();
    };
    arrow.addEventListener('click', e => { e.stopPropagation(); setOpen(win.hidden); });
    arrow.addEventListener('pointerdown', e => e.stopPropagation());
    closeBtn.addEventListener('click', () => setOpen(false));
    sec._drawer = win; sec._setOpen = setOpen;
    new ResizeObserver(() => { if (!win.hidden) placeAll(); }).observe(sec);
    return win;
  }
  drawerize(SEC_NEB, nsetp, $('nsetx'), $('nset'));
  drawerize(SEC_SF, sfsetp, $('sfsetx'), $('sfset'));
  drawerize(document.querySelector('section.loud'));
  const sfApply = () => { sfTau = +$('sfresp').value; if (corr) corr.tau = +$('sfct').value; chPk = []; ov.vec = true; dirty = true; lastLoudTxt = 0; };
  for (const id of ['sfct', 'sfcol', 'sfag', 'sfpers', 'sfdot', 'sfpts', 'sfpart', 'sfeq', 'sfhint', 'sfpcol', 'sfpsz', 'sfspr', 'sf2d', 'sfview', 'sfresp', 'sftop', 'sflfe']) { $(id).addEventListener('change', sfApply); $(id).addEventListener('input', sfApply); }
  addEventListener('scroll', placeAll, { passive: true }); addEventListener('resize', placeAll);
  new ResizeObserver(placeAll).observe(SEC_NEB);

  /* ================= Controls ================= */
  $('live').addEventListener('click', () => startBrowser(false));
  $('fmt').addEventListener('change', () => { store.set('betteranalyse-format', [$('fmt').value, $('ord').value]); setFormat(); });
  $('ord').addEventListener('change', () => { store.set('betteranalyse-format', [$('fmt').value, $('ord').value]); setFormat(); });
  $('fftn').addEventListener('change', e => { N = +e.target.value; initEngines(true); });
  $('fpsT').addEventListener('change', () => { showRes(); acc = 0; });
  const agcVis = () => {
    const f = $('sfm').value === 'field';
    $('agc').closest('label').hidden = f;
    document.querySelectorAll('#sfsetp .sfo').forEach(e => { e.hidden = !f; }); document.querySelectorAll('#sfsetp .lso').forEach(e => { e.hidden = f; });
    if (typeof placeAll === 'function') placeAll();
  };
  $('sfm').addEventListener('change', agcVis);
  for (const id of ['ncm', 'focus', 'fgrid', 'wgrid', 'flab', 'agc', 'target', 'sfm']) $(id).addEventListener('change', () => { dirty = true; ov.lh = true; ov.neb = true; ov.vec = true; lastLoudTxt = 0; });
  const setRange = () => { NBF.min = +$('fmin').value; NBF.max = Math.max(NBF.min * 2, +$('fmax').value); nebClear = true; ov.neb = true; dirty = true; };
  $('fmin').addEventListener('change', setRange); $('fmax').addEventListener('change', setRange);
  $('focus').addEventListener('change', () => { nebClear = true; });
  const duo = () => { $('duo').hidden = $('ncm').value !== 'duo'; }; $('ncm').addEventListener('change', duo);
  $('lReset').addEventListener('click', () => { loud.resetIntegrated(); lastLoudTxt = 0; ov.lh = true; dirty = true; });
  const DEFSET = {};
  // write settings into the controls; a value that no longer exists falls back to the factory default
  function setVals(st) {
    for (const k of NKEYS) if (k in st) {
      const el = $(k);
      if (el.type === 'checkbox') el.checked = !!st[k];
      else { el.value = st[k]; if (el.tagName === 'SELECT' && el.selectedIndex < 0) el.value = DEFSET[k]; }
    }
  }
  const NKEYS = ['nsens', 'ngam', 'ndr', 'ncm', 'dtA', 'dtB', 'focus', 'fmin', 'fmax', 'fading', 'blurk', 'passes', 'psize', 'pscale', 'autos', 'autor', 'lblend', 'logb', 'wgrid', 'fgrid', 'flab', 'sfm', 'agc', 'sfct', 'sfcol', 'sfag', 'sfpers', 'sfdot', 'sfpts', 'sfpart', 'sfeq', 'sfhint', 'sfpcol', 'sfpsz', 'sfspr', 'sf2d', 'sfview', 'sfresp', 'sftop', 'sflfe', 'fftn', 'fpsT', 'target'];
  {
    for (const k of NKEYS) { const el = $(k); DEFSET[k] = el.type === 'checkbox' ? el.checked : el.value; }
    const st = store.get('betteranalyse-settings', {});
    setVals(st);
    N = +$('fftn').value; NBF.min = +$('fmin').value; NBF.max = +$('fmax').value; duo();
    const f = store.get('betteranalyse-format', null); if (f) { $('fmt').value = f[0]; $('ord').value = f[1]; }
  }
  // the 3D / Layers choice only exists for formats with heights, and only when 2D view is off
  function viewVis() { $('sfview').closest('label').hidden = $('sf2d').checked || !chNames.some(n => TOP.has(n)); }
  $('sf2d').addEventListener('change', viewVis);
  sfTau = +$('sfresp').value; agcVis(); viewVis();
  // AutoScale release only means something when AutoScale is on
  const autorVis = () => { $('autor').closest('label').classList.toggle('off', !$('autos').checked); $('autor').disabled = !$('autos').checked; };
  $('autos').addEventListener('change', autorVis); autorVis();
  const saveSettings = () => { const st = {}; for (const k of NKEYS) { const el = $(k); st[k] = el.type === 'checkbox' ? el.checked : el.value; } store.set('betteranalyse-settings', st); presetTouched(); };
  for (const k of NKEYS) { $(k).addEventListener('change', saveSettings); $(k).addEventListener('input', saveSettings); }

  /* ================= Display loop, capped at the Frame rate setting ================= */
  let last = performance.now(), acc = 0, pending = false, dirty = true;
  const ro = new ResizeObserver(() => { dirty = true; }); ro.observe(document.querySelector('main'));
  function frame(now) {
    requestAnimationFrame(frame); // scheduled first: an error in one frame can never stop the display
    const dms = now - last; last = now;
    try { if (pump()) pending = true; } catch (e) { console.error(e); }
    const target = +$('fpsT').value, iv = target ? 1000 / target : 0;
    acc += dms;
    if (!iv || acc >= iv - 0.5) {
      acc = iv ? Math.min(Math.max(acc - iv, 0), iv) : 0;
      if (pending || dirty) { try { render(pending, now); } catch (e) { console.error(e); } pending = false; dirty = false; }
    }
  }

  /* ================= Layout: show, move, resize, add and remove panels ================= */
  const main = document.querySelector('main'), COLS = 24, GAP = 10, NARROW = 1000, KEY = 'betteranalyse-layout-v2';
  const SEC = {};
  const STATIC = { neb: 'Panorama', sf: 'Sound field', loud: 'Loudness' };
  main.querySelectorAll(':scope > section').forEach(el => { SEC[el.dataset.id] = el; });
  const DEF = [
    { id: 'neb', type: 'neb', x: 0, y: 0, w: 8, h: 64 }, { id: 'spec1', type: 'spec', x: 8, y: 0, w: 16, h: 32 }, { id: 'sg1', type: 'sg', x: 8, y: 32, w: 16, h: 32 },
    { id: 'sf', type: 'sf', x: 0, y: 64, w: 12, h: 52 }, { id: 'loud', type: 'loud', x: 12, y: 64, w: 12, h: 52 },
  ].map(o => ({ ...o, on: true }));
  const MIN = { neb: [4, 24], spec: [6, 16], sg: [6, 14], sf: [5, 26], loud: [5, 28] };
  const clone = a => a.map(o => ({ ...o, cfg: o.cfg ? { ...o.cfg } : undefined }));
  let LAY = (() => {
    const v = store.get(KEY, null);
    if (!Array.isArray(v) || !['neb', 'sf', 'loud'].every(id => v.some(o => o.id === id))) return clone(DEF);
    if (!v.some(o => o.type === 'bc')) return v;
    // the correlation panel is gone: back to the default arrangement, keeping each panel's settings and any extra panels
    const out = clone(DEF), cfg = new Map(v.map(o => [o.id, o.cfg]));
    out.forEach(o => { if (cfg.get(o.id)) o.cfg = cfg.get(o.id); });
    let y = Math.max(...out.map(o => o.y + o.h));
    for (const o of v) if (o.type !== 'bc' && !out.some(d => d.id === o.id)) { out.push({ ...o, x: 0, y }); y += o.h; }
    return out;
  })();
  const saveLayout = () => { store.set(KEY, LAY); presetTouched(); };
  const item = id => LAY.find(o => o.id === id);
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  function settle(fixed) {
    const fx = fixed ? [].concat(fixed) : [];
    const its = LAY.filter(o => o.on && !fx.includes(o)).sort((a, b) => a.y - b.y || a.x - b.x), placed = fx.slice();
    for (const it of its) {
      // free placement: panels stay where they are put (no sliding up); only an overlap pushes one down
      while (placed.some(p => hit(p, it))) it.y++;
      placed.push(it);
    }
  }
  const wide = () => main.clientWidth >= NARROW;
  // row height follows the window: the whole layout fills the window height and keeps its proportions (frozen while dragging)
  const PAD_B = 28;
  // the page is one window high, PAGE rows; panels pushed past it (forcing at the bottom edge) make the page scroll
  const contentRows = () => Math.max(1, ...LAY.filter(o => o.on).map(o => o.y + o.h));
  let PAGE = store.get(KEY + '-page', 0) || contentRows();
  const savePage = () => store.set(KEY + '-page', PAGE);
  function rowUnit() {
    if (held) return held.ru;
    const rows = PAGE;
    const avail = innerHeight - (main.getBoundingClientRect().top + scrollY) - PAD_B;
    return Math.max(4, (avail + GAP) / rows);
  }
  const ghost = document.createElement('div'); ghost.className = 'ghost'; main.appendChild(ghost);
  const guideX = document.createElement('div'), guideY = document.createElement('div'), pageEdge = document.createElement('div');
  guideX.className = 'guide gx'; guideY.className = 'guide gy'; pageEdge.className = 'pagedge'; main.append(guideX, guideY, pageEdge);
  const SNAP_PX = 12, FORCE_PX = 70;
  // nearest alignment (edges and centres of the other panels and of the page) within SNAP_PX; returns the position and the guide line
  function snapAxis(f, size, spans, page, unit, ends = 'all') {
    const cands = [];
    const add = (v, line) => cands.push({ v, line });
    for (const [a, b] of spans) {
      if (ends !== 'end') { add(a, a); add(b, b); add((a + b) / 2 - size / 2, (a + b) / 2); }
      if (ends !== 'start') { add(a - size, a); add(b - size, b); }
    }
    if (ends !== 'end') { add(0, 0); add((page - size) / 2, page / 2); }
    if (ends !== 'start') add(page - size, page);
    let best = null;
    for (const c of cands) { const d = Math.abs(c.v - f) * unit; if (d <= SNAP_PX && (!best || d < best.d)) best = { ...c, d }; }
    return best;
  }
  const showGuide = (g, on, px, vertical) => { g.style.display = on ? 'block' : 'none'; if (on) g.style[vertical ? 'left' : 'top'] = px + 'px'; };
  let held = null;
  const ICON_X = '<svg viewBox="0 0 20 20" width="16" height="16"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const ICON_GRIP = '<svg viewBox="0 0 12 18" width="10" height="16" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="3" r="1.6"/><circle cx="9" cy="3" r="1.6"/><circle cx="3" cy="9" r="1.6"/><circle cx="9" cy="9" r="1.6"/><circle cx="3" cy="15" r="1.6"/><circle cx="9" cy="15" r="1.6"/></g></svg>';
  function decorate(el, id) {
    if (el.querySelector('.ehead')) return;
    const h = document.createElement('div'), r = document.createElement('div');
    h.className = 'ehead'; h.innerHTML = `${ICON_GRIP}<b></b><small class="num"></small><button type="button" aria-label="Hide panel">${ICON_X}</button>`;
    h.querySelector('b').textContent = el.dataset.name;
    r.className = 'rsz'; r.setAttribute('aria-hidden', 'true');
    el.append(h, r);
    h.querySelector('button').addEventListener('click', e => { e.stopPropagation(); item(id).on = false; settle(); apply(); saveLayout(); chips(); });
    h.addEventListener('pointerdown', e => {
      // Shift / Cmd / Ctrl + click: add or remove the panel from the selection (no drag)
      if (e.shiftKey || e.metaKey || e.ctrlKey) { if (e.target.closest('button')) return; e.preventDefault(); SEL.has(id) ? SEL.delete(id) : SEL.add(id); selMark(); return; }
      if (!SEL.has(id)) { SEL.clear(); selMark(); }
      grab(e, id, 'move');
    });
    r.addEventListener('pointerdown', e => grab(e, id, 'size'));
    seen.set(el, true); io.observe(el); ro.observe(el);
  }
  // build the instance panels from the saved layout
  function buildPanels() {
    for (const it of LAY) {
      if (STATIC[it.type]) { SEC[it.id].dataset.name = STATIC[it.type]; decorate(SEC[it.id], it.id); continue; }
      if (panels.has(it.id)) continue;
      const P = makePanel(it); panels.set(it.id, P); SEC[it.id] = P.el;
      main.insertBefore(P.el, ghost); decorate(P.el, it.id); P.title();
    }
  }
  function apply() {
    const W = main.clientWidth, cw = (W + GAP) / COLS, RU = rowUnit();
    main.classList.toggle('lay', wide());
    let bottom = 0;
    const order = LAY.filter(o => o.on).sort((a, b) => a.y - b.y || a.x - b.x);
    for (const it of LAY) {
      const el = SEC[it.id]; if (!el) continue; el.hidden = !it.on;
      if (!it.on) continue;
      if (!wide()) { el.style.cssText = ''; el.style.order = order.indexOf(it); continue; }
      bottom = Math.max(bottom, it.y + it.h);
      if (held && held.el === el) continue;
      Object.assign(el.style, { left: it.x * cw + 'px', top: it.y * RU + 'px', width: it.w * cw - GAP + 'px', height: it.h * RU - GAP + 'px', order: '' });
    }
    pageEdge.style.display = wide() && bottom > PAGE ? 'block' : 'none'; pageEdge.style.top = PAGE * RU - GAP / 2 + 'px';
    main.style.height = wide() ? Math.max(bottom, PAGE) * RU - GAP + 'px' : '';
    if (held && wide()) { const it = held.it; Object.assign(ghost.style, { display: 'block', left: it.x * cw + 'px', top: it.y * RU + 'px', width: it.w * cw - GAP + 'px', height: it.h * RU - GAP + 'px' }); }
    else ghost.style.display = 'none';
    for (const it of LAY) { const sz = SEC[it.id] && SEC[it.id].querySelector('.ehead small'); if (sz) sz.textContent = wide() ? `${it.w} × ${it.h}` : ''; }
    dirty = true; placeAll();
  }
  // several panels can be selected in Move panels mode and moved together (moving only, resizing stays per panel)
  const SEL = new Set();
  function selMark() { for (const [k, el] of Object.entries(SEC)) el.classList.toggle('msel', SEL.has(k)); }
  $('moveLay').addEventListener('change', () => { if (!$('moveLay').checked) { SEL.clear(); selMark(); } });
  addEventListener('keydown', e => { if (e.key === 'Escape' && SEL.size) { SEL.clear(); selMark(); } });
  // mouse selection in Move panels mode: hold the left button anywhere outside a panel bar or resize corner and drag a
  // rectangle; every panel it touches is selected. A simple click anywhere clears the selection.
  const marq = document.createElement('div'); marq.className = 'marq'; document.body.append(marq);
  document.addEventListener('pointerdown', e => {
    if (!document.body.classList.contains('edit') || e.button !== 0 || !wide()) return;
    if (e.target.closest('.ehead, .rsz, header.bar, .floatwin, .drw, button, select, input, a')) return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY; let moved = false;
    const pick = (x1, y1) => {
      const L = Math.min(x0, x1), R = Math.max(x0, x1), T = Math.min(y0, y1), B = Math.max(y0, y1);
      Object.assign(marq.style, { display: 'block', left: L + 'px', top: T + 'px', width: R - L + 'px', height: B - T + 'px' });
      SEL.clear();
      for (const [k, el] of Object.entries(SEC)) { if (el.hidden || el.offsetParent === null) continue; const r = el.getBoundingClientRect(); if (r.left < R && r.right > L && r.top < B && r.bottom > T) SEL.add(k); }
      selMark();
    };
    const mv = ev => { if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return; moved = true; pick(ev.clientX, ev.clientY); };
    const upq = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', upq); marq.style.display = 'none'; if (!moved) { SEL.clear(); selMark(); } };
    addEventListener('pointermove', mv); addEventListener('pointerup', upq);
  }, true);
  function grabGroup(e, id) {
    e.preventDefault();
    const ids = [...SEL].filter(k => item(k) && item(k).on), cw = (main.clientWidth + GAP) / COLS, RU = rowUnit(), base = clone(LAY), el0 = SEC[id];
    const B = base.filter(o => ids.includes(o.id)), gx0 = Math.min(...B.map(o => o.x)), gy0 = Math.min(...B.map(o => o.y));
    const gw = Math.max(...B.map(o => o.x + o.w)) - gx0, gh = Math.max(...B.map(o => o.y + o.h)) - gy0;
    const px = e.clientX, py = e.clientY;
    held = { el: el0, it: item(id), ru: RU }; ids.forEach(k => SEC[k].classList.add('drag')); el0.setPointerCapture(e.pointerId);
    const gpx = (line, u) => Math.max(0, line * u - (line > 0 ? GAP / 2 : 0));
    let gm = false;
    const move = ev => {
      const dx = ev.clientX - px, dy = ev.clientY - py, cfgs = new Map(LAY.map(o => [o.id, o.cfg]));
      if (!gm && Math.hypot(dx, dy) < 4) return; gm = true;
      LAY = clone(base); LAY.forEach(o => { o.cfg = cfgs.get(o.id); });
      const its = ids.map(item), others = LAY.filter(o => o.on && !ids.includes(o.id));
      // the group snaps as one block: its outer edges and centre to the other panels and the page
      const fx = gx0 + dx / cw, fy = Math.max(0, gy0 + dy / RU);
      const sx = snapAxis(fx, gw, others.map(o => [o.x, o.x + o.w]), COLS, cw), sy = snapAxis(fy, gh, others.map(o => [o.y, o.y + o.h]), PAGE, RU);
      let nx = Math.max(0, Math.min(COLS - gw, sx ? sx.v : Math.round(fx))), ny = Math.max(0, sy ? sy.v : Math.round(fy)), gy = sy ? gpx(sy.line, RU) : null;
      if (ny + gh > PAGE && (fy + gh - PAGE) * RU < FORCE_PX) { ny = Math.max(0, PAGE - gh); gy = gpx(PAGE, RU); }
      const ddx = nx - gx0, ddy = ny - gy0;
      its.forEach((it, i) => {
        const b = B.find(o => o.id === ids[i]); it.x = b.x + ddx; it.y = b.y + ddy;
        Object.assign(SEC[ids[i]].style, { left: (sx ? it.x * cw : b.x * cw + dx) + 'px', top: (sy || gy != null ? it.y * RU : Math.max(0, b.y * RU + dy)) + 'px' });
      });
      showGuide(guideX, !!sx, sx ? gpx(sx.line, cw) : 0, true); showGuide(guideY, gy != null, gy, false);
      settle(its); apply();
    };
    const up = () => {
      el0.removeEventListener('pointermove', move); el0.removeEventListener('pointerup', up); el0.removeEventListener('pointercancel', up);
      ids.forEach(k => SEC[k].classList.remove('drag')); held = null; showGuide(guideX, false); showGuide(guideY, false); settle(); apply(); saveLayout();
      if (!gm) { SEL.clear(); selMark(); } // a click on a selected bar without moving clears the selection
    };
    el0.addEventListener('pointermove', move); el0.addEventListener('pointerup', up); el0.addEventListener('pointercancel', up);
  }
  function grab(e, id, kind) {
    if (kind === 'move' && SEL.size > 1 && SEL.has(id) && wide() && e.button === 0 && !e.target.closest('button')) return grabGroup(e, id);
    if (!wide() || e.button > 0 || e.target.closest('button')) return;
    e.preventDefault();
    const el = SEC[id], cw = (main.clientWidth + GAP) / COLS, RU = rowUnit(), base = clone(LAY), b0 = base.find(o => o.id === id);
    const st = { px: e.clientX, py: e.clientY, l: b0.x * cw, t: b0.y * RU, w: b0.w * cw - GAP, h: b0.h * RU - GAP };
    held = { el, it: item(id), ru: RU }; el.classList.add('drag'); el.setPointerCapture(e.pointerId);
    const move = ev => {
      const dx = ev.clientX - st.px, dy = ev.clientY - st.py;
      const cfgs = new Map(LAY.map(o => [o.id, o.cfg]));
      LAY = clone(base); LAY.forEach(o => { o.cfg = cfgs.get(o.id); });
      const it = item(id); held.it = it;
      const others = LAY.filter(o => o.on && o.id !== id), xs = others.map(o => [o.x, o.x + o.w]), ys = others.map(o => [o.y, o.y + o.h]);
      // guide line position in pixels: an edge sits on the panel edge, a centre in the middle of the gap-less box
      const gpx = (line, u) => Math.max(0, line * u - (line > 0 ? GAP / 2 : 0));
      let gx = null, gy = null;
      if (kind === 'move') {
        const fx = (st.l + dx) / cw, fy = Math.max(0, (st.t + dy) / RU);
        const sx = snapAxis(fx, it.w, xs, COLS, cw), sy = snapAxis(fy, it.h, ys, PAGE, RU);
        it.x = Math.max(0, Math.min(COLS - it.w, sx ? sx.v : Math.round(fx)));
        it.y = Math.max(0, sy ? sy.v : Math.round(fy));
        if (sx) gx = gpx(sx.line, cw); if (sy) gy = gpx(sy.line, RU);
        // bottom of the page: magnetic, it only gives way when pushed FORCE_PX further
        const over = (fy + it.h - PAGE) * RU;
        if (it.y + it.h > PAGE && over < FORCE_PX) { it.y = Math.max(0, PAGE - it.h); gy = gpx(PAGE, RU); }
        Object.assign(el.style, { left: (sx ? it.x * cw : st.l + dx) + 'px', top: (sy || gy != null ? it.y * RU : Math.max(0, st.t + dy)) + 'px' });
      } else {
        const [mw, mh] = MIN[it.type];
        const fr2 = (st.l + st.w + dx + GAP) / cw, fb = (st.t + st.h + dy + GAP) / RU;
        const sx = snapAxis(fr2, 0, xs, COLS, cw, 'end'), sy = snapAxis(fb, 0, ys, PAGE, RU, 'end');
        it.w = Math.max(mw, Math.min(COLS - it.x, (sx ? sx.v : Math.round(fr2)) - it.x));
        it.h = Math.max(mh, (sy ? sy.v : Math.round(fb)) - it.y);
        if (sx) gx = gpx(sx.line, cw); if (sy) gy = gpx(sy.line, RU);
        const over = (fb - PAGE) * RU;
        if (it.y + it.h > PAGE && over < FORCE_PX) { it.h = Math.max(mh, PAGE - it.y); gy = gpx(PAGE, RU); }
        Object.assign(el.style, { width: (sx ? it.w * cw - GAP : Math.max(mw * cw - GAP, st.w + dx)) + 'px', height: (sy || gy != null ? it.h * RU - GAP : Math.max(mh * RU - GAP, st.h + dy)) + 'px' });
      }
      showGuide(guideX, gx != null, gx, true); showGuide(guideY, gy != null, gy, false);
      settle(it); apply();
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.classList.remove('drag'); held = null; showGuide(guideX, false); showGuide(guideY, false); settle(); apply(); saveLayout();
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  function chips() {
    $('layChips').innerHTML = LAY.map(o => `<label><input type="checkbox" data-id="${esc(o.id)}"${o.on ? ' checked' : ''}>${esc(SEC[o.id] ? SEC[o.id].dataset.name : o.id)}${STATIC[o.type] ? '' : `<button class="x" type="button" data-del="${esc(o.id)}" aria-label="Remove panel">×</button>`}</label>`).join('');
    placeAll();
  }
  $('layChips').addEventListener('change', e => {
    const it = item(e.target.dataset.id); if (!it) return;
    it.on = e.target.checked;
    if (it.on) { it.y = Math.max(0, ...LAY.filter(o => o.on && o !== it).map(o => o.y + o.h)); it.x = Math.min(it.x, COLS - it.w); }
    settle(); apply(); saveLayout();
  });
  $('layChips').addEventListener('click', e => {
    const id = e.target.dataset && e.target.dataset.del; if (!id) return;
    e.preventDefault();
    LAY = LAY.filter(o => o.id !== id); const P = panels.get(id); if (P) { P.destroy ? P.destroy() : P.el.remove(); panels.delete(id); delete SEC[id]; }
    settle(); apply(); saveLayout(); chips();
  });
  layWin.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => {
    const type = b.dataset.add; let n = 1; while (item(type + n)) n++;
    const y = Math.max(0, ...LAY.filter(o => o.on).map(o => o.y + o.h));
    LAY.push({ id: type + n, type, x: 0, y, w: 12, h: 32, on: true, cfg: { src: 'dmx' } });
    buildPanels(); settle(); apply(); saveLayout(); chips();
  }));
  // the Layout window (presets, panels to show, add) and moving/resizing are separate: moving is the Move panels box
  const layOpen = on => { layWin.hidden = !on; $('layBtn').setAttribute('aria-pressed', on); if (on) chips(); placeAll(); };
  $('layBtn').addEventListener('click', () => layOpen(layWin.hidden));
  $('layDone').addEventListener('click', () => layOpen(false));
  $('moveLay').addEventListener('change', () => { document.body.classList.toggle('edit', $('moveLay').checked); apply(); });
  /* current preset and whether something changed since it was loaded or saved (shown as "name *") */
  var PCUR = null, PMOD = false, PLOADING = false;
  function presetTouched() {
    if (PLOADING || PCUR == null || PMOD) return;
    PMOD = true; store.set('betteranalyse-layout-preset-mod', true); presetMenu(PCUR);
  }
  /* layout presets: panel arrangement, each panel's settings and the analyser settings (not the device, format, FFT or frame rate) */
  const PKEY = 'betteranalyse-layout-presets', PSKIP = new Set(['fftn', 'fpsT']);
  /*PRESETS*/
  const userPresets = () => store.get(PKEY, {});
  const snapshot = () => { const set = {}; for (const k of NKEYS) if (!PSKIP.has(k)) { const el = $(k); set[k] = el.type === 'checkbox' ? el.checked : el.value; } return { lay: clone(LAY), set, page: PAGE, fmt: $('fmt').value }; };
  function loadPreset(name) {
    const pr = name === '' ? { lay: clone(DEF), set: DEFSET } : name.startsWith('f:') ? FACTORY[name.slice(2)] : userPresets()[name]; if (!pr) return;
    PLOADING = true;
    // a preset made for a format switches the app to it first, so its panels find their sources (Lss/Rss, LFE…)
    if (pr.fmt && [...$('fmt').options].some(o => o.value === pr.fmt) && $('fmt').value !== pr.fmt) { $('fmt').value = pr.fmt; $('fmt').dispatchEvent(new Event('change')); }
    PAGE = 0;
    for (const [id, P] of panels) { P.destroy ? P.destroy() : P.el.remove(); delete SEC[id]; } panels.clear();
    LAY = clone(pr.lay).filter(o => STATIC[o.type] || TYPES[o.type]);
    for (const id of Object.keys(STATIC)) if (!LAY.some(o => o.id === id)) LAY.push({ ...DEF.find(o => o.id === id) });
    settle(); PAGE = pr.page || contentRows(); savePage();
    buildPanels(); settle(); apply(); saveLayout(); chips();
    const set = {}; for (const k in pr.set) if (!PSKIP.has(k)) set[k] = pr.set[k];
    setVals(set);
    for (const k of Object.keys(set)) $(k).dispatchEvent(new Event('change'));
    saveSettings(); sfApply(); ov.neb = ov.vec = ov.lh = true; nebClear = true; dirty = true;
    store.set('betteranalyse-layout-preset', name);
    PLOADING = false; PCUR = name; PMOD = false; store.set('betteranalyse-layout-preset-mod', false); presetMenu(name);
  }
  function presetMenu(sel) {
    const names = Object.keys(userPresets()).sort((a, b) => a.localeCompare(b)), fac = Object.keys(FACTORY);
    $('lpSel').innerHTML = '<option value="">Default</option><optgroup label="Built-in">' + fac.map(n => `<option value="f:${esc(n)}">${esc(n)}</option>`).join('') + '</optgroup>'
      + (names.length ? '<optgroup label="My presets">' + names.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('') + '</optgroup>' : '');
    const val = names.includes(sel) || (sel.startsWith('f:') && fac.includes(sel.slice(2))) ? sel : '';
    if (PMOD) {
      // modified: a hidden "name *" entry is shown, so picking the preset itself reloads it in one click
      const lab = val === '' ? 'Default' : val.startsWith('f:') ? val.slice(2) : val, o = document.createElement('option');
      o.value = '__mod'; o.textContent = lab + ' *'; o.hidden = true; $('lpSel').prepend(o); $('lpSel').value = '__mod';
    } else $('lpSel').value = val;
    lpBtns();
  }
  const selName = () => { const v = $('lpSel').value; return v === '__mod' ? PCUR : v; };
  // Save and Delete only for your own presets (Default and built-in ones stay as they are: use Save as)
  function lpBtns() { const v = selName(); $('lpDel').disabled = $('lpUpd').disabled = !v || v.startsWith('f:'); }
  const lpMsg = t => { $('lpMsg').textContent = t; $('lpMsg').hidden = !t; placeAll(); };
  // Fit, panel by panel: each panel grows into the empty space around it (up to its neighbours or the page edges),
  // and a panel that runs past the bottom of the page is shortened to end at it, so one panel never squeezes the others
  function fitPage() {
    const on = LAY.filter(o => o.on); if (!on.length) return;
    const vO = (a, b) => a.y < b.y + b.h && b.y < a.y + a.h, hO = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w;
    for (const it of on) {
      const [, mh] = MIN[it.type] || [1, 1];
      if (it.y + it.h > PAGE && PAGE - it.y >= mh) it.h = PAGE - it.y;
    }
    const grow = () => {
      for (const it of on) {
        const others = on.filter(o => o !== it);
        // up and left first, then right and down, each time up to the nearest panel in the way
        const top = Math.max(0, ...others.filter(o => hO(o, it) && o.y + o.h <= it.y).map(o => o.y + o.h));
        it.h += it.y - top; it.y = top;
        const left = Math.max(0, ...others.filter(o => vO(o, it) && o.x + o.w <= it.x).map(o => o.x + o.w));
        it.w += it.x - left; it.x = left;
        const right = Math.min(COLS, ...others.filter(o => vO(o, it) && o.x >= it.x + it.w).map(o => o.x));
        it.w = Math.max(it.w, right - it.x);
        const bot = Math.min(Math.max(PAGE, it.y + it.h), ...others.filter(o => hO(o, it) && o.y >= it.y + it.h).map(o => o.y));
        it.h = Math.max(it.h, bot - it.y);
      }
    };
    grow(); grow();
    settle(); apply(); saveLayout();
  }
  $('lpFit').addEventListener('click', fitPage);
  $('lpSel').addEventListener('change', () => { if ($('lpSel').value === '__mod') return; loadPreset($('lpSel').value); lpMsg(''); });
  $('lpUpd').addEventListener('click', () => {
    const name = selName(); if (!name || name.startsWith('f:')) return;
    const all = userPresets(); all[name] = snapshot(); store.set(PKEY, all);
    PCUR = name; PMOD = false; store.set('betteranalyse-layout-preset-mod', false); presetMenu(name); lpMsg(`"${name}" saved.`);
  });
  $('lpSave').addEventListener('click', () => {
    const name = $('lpName').value.trim(); if (!name) { lpMsg('Type a name first.'); $('lpName').focus(); return; }
    if (name.toLowerCase() === 'default' || name.startsWith('f:')) { lpMsg('Default is the factory preset, pick another name.'); return; }
    const all = userPresets(), existed = name in all; all[name] = snapshot(); store.set(PKEY, all);
    store.set('betteranalyse-layout-preset', name); PCUR = name; PMOD = false; store.set('betteranalyse-layout-preset-mod', false); presetMenu(name); $('lpName').value = '';
    lpMsg(existed ? `"${name}" updated.` : `"${name}" saved.`);
  });
  $('lpName').addEventListener('keydown', e => { if (e.key === 'Enter') $('lpSave').click(); });
  $('lpDel').addEventListener('click', () => {
    const name = selName(); if (!name || name.startsWith('f:')) return;
    const all = userPresets(); delete all[name]; store.set(PKEY, all); PCUR = ''; PMOD = true; presetMenu(''); lpMsg(`"${name}" deleted.`);
  });
  PCUR = store.get('betteranalyse-layout-preset', ''); PMOD = !!store.get('betteranalyse-layout-preset-mod', false); presetMenu(PCUR);
  window.addEventListener('resize', apply);

  /* ================= Start ================= */
  buildPanels();
  initEngines();
  settle(); apply();
  requestAnimationFrame(frame);
  startInput();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { for (const k in ov) ov[k] = true; for (const p of panels.values()) p.ov = true; dirty = true; });
}
