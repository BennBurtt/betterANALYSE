{
  const $ = id => document.getElementById(id);
  const cs = getComputedStyle(document.documentElement);
  const V = n => cs.getPropertyValue(n).trim();
  const COL = { bg: V('--bg'), ink: V('--ink'), dim: V('--dim'), grid: V('--grid'), l: V('--l'), r: V('--r'), m: V('--m'), s: V('--s'), anti: V('--anti'), ok: V('--ok'), warn: V('--warn') };
  const hexRGB = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const BG = hexRGB(COL.bg), ANTI = hexRGB(COL.anti);
  const FONT = '600 12px "Barlow Semi Condensed", "Arial Narrow", sans-serif';
  const fr = (v, d = 1) => !isFinite(v) ? '−∞' : (v < 0 ? '−' : '') + Math.abs(v).toFixed(d);

  /* Palette de densité (vue « Densité et phase ») */
  const CMAP = new Uint8ClampedArray(256 * 3);
  {
    const st = [[0, BG], [0.16, [16, 34, 78]], [0.38, [18, 104, 168]], [0.6, [56, 196, 204]], [0.8, [232, 220, 132]], [1, [255, 255, 246]]];
    for (let i = 0; i < 256; i++) {
      const t = i / 255; let j = 0; while (t > st[j + 1][0]) j++;
      const a = st[j], b = st[j + 1], u = (t - a[0]) / (b[0] - a[0]);
      for (let c = 0; c < 3; c++) CMAP[i * 3 + c] = a[1][c] + (b[1][c] - a[1][c]) * u;
    }
  }

  /* ---------- État d'analyse ---------- */
  const FMIN = 20, FMAX = 20000, LSP = Math.log(FMAX / FMIN);
  const fAt = t => FMIN * Math.exp(LSP * t), tOf = f => Math.log(f / FMIN) / LSP;
  const NC = 161, NR = 220, RING = 1 << 17, G = 480;
  const GF = Float64Array.from({ length: G }, (_, i) => fAt(i / (G - 1)));
  let fs = 48000, N = 8192, spec, loud, corr, bands, nb, df;
  let pL, pR, cx, pM, pS, cL, cR, cM, cS;
  const bal = { l: new Float64Array(G), r: new Float64Array(G), m: new Float64Array(G), s: new Float64Array(G) };
  const pk = { l: new Float64Array(G), r: new Float64Array(G), m: new Float64Array(G), s: new Float64Array(G) };
  const rL = new Float32Array(RING), rR = new Float32Array(RING);
  const bufL = new Float32Array(16384), bufR = new Float32Array(16384), vL = new Float32Array(2048), vR = new Float32Array(2048);
  let wpos = 0, total = 0, anaPos = 0;
  const base = new Float64Array(G), H96 = Math.pow(2, 1 / 96), GPO = (G - 1) / Math.log2(FMAX / FMIN); // points de grille par octave
  let kernKey = -1, kernCache = null;
  function gaussKernel(oct) { // largeur à mi-hauteur = oct octaves
    if (oct === kernKey) return kernCache;
    const sig = Math.max(0.6, oct * GPO / 2.355), R = Math.ceil(sig * 3), k = new Float64Array(2 * R + 1);
    for (let j = -R; j <= R; j++) k[j + R] = Math.exp(-(j * j) / (2 * sig * sig));
    kernKey = oct; kernCache = k; return k;
  }

  // nebula frequency range (own zoom) and low-frequency analyser: signal low-passed, decimated,
  // then a long FFT gives ~1.5 Hz resolution below LOWSPLIT
  const NBF = { min: 20, max: 20000 };
  const nT = f => Math.log(f / NBF.min) / Math.log(NBF.max / NBF.min);
  const LOWSPLIT = 250, NL = 4096, DRING = 1 << 15;
  let D = 8, fsl = 6000, specL, nbl, dfl, lpL, lpR, lcx, lowOK = false, dcount = 0, dpos = 0, dtotal = 0, lowF = null;
  const dL = new Float32Array(DRING), dR = new Float32Array(DRING), lbL = new Float32Array(NL), lbR = new Float32Array(NL);
  function lowpass(fc, fsr, Q) {
    const w = 2 * Math.PI * fc / fsr, c = Math.cos(w), al = Math.sin(w) / (2 * Q), a0 = 1 + al;
    return [(1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0, -2 * c / a0, (1 - al) / a0];
  }
  function initEngines(keepMeters) {
    spec = new ENG.StereoSpectrum(N, fs);
    if (!keepMeters || !loud || loud.fs !== fs) { loud = new ENG.Loudness(fs); corr = new ENG.Correlation(fs); }
    nb = spec.nb; df = spec.df;
    pL = new Float64Array(nb); pR = new Float64Array(nb); cx = new Float64Array(nb); pM = new Float64Array(nb); pS = new Float64Array(nb);
    cL = new Float64Array(nb + 1); cR = new Float64Array(nb + 1); cM = new Float64Array(nb + 1); cS = new Float64Array(nb + 1);
    D = Math.max(2, Math.round(fs / 6000)); fsl = fs / D;
    specL = new ENG.StereoSpectrum(NL, fsl); nbl = specL.nb; dfl = specL.df;
    lpL = new Float64Array(nbl); lpR = new Float64Array(nbl); lcx = new Float64Array(nbl); lowOK = false;
    const lp = [0.5176, 0.7071, 1.9319].map(Q => lowpass(fsl * 0.13, fs, Q));
    lowF = { L: lp.map(c => new ENG.Biquad(c)), R: lp.map(c => new ENG.Biquad(c)) };
    dL.fill(0); dR.fill(0); dcount = dpos = dtotal = 0;
    bands = ENG.thirdOctaves().map(b => {
      let k0 = Math.ceil(b.lo / df), k1 = Math.ceil(b.hi / df) - 1;
      if (k1 < k0) k0 = k1 = Math.round(b.fc / df);
      return { fc: b.fc, k0, k1, num: 0, dl: 0, dr: 0 };
    });
    smM = new Float32Array(nb).fill(-120); smL = new Float32Array(nbl).fill(-120); nebClear = true;
    rL.fill(0); rR.fill(0); wpos = total = anaPos = 0;
    for (const k in bal) { bal[k].fill(1e-12); pk[k].fill(-200); }
    sgKey = ''; vgain = 1;
    if (sgOff) { const g = sgOff.getContext('2d'); g.fillStyle = COL.bg; g.fillRect(0, 0, sgOff.width, sgOff.height); }
    showRes();
  }
  // l'analyse tourne 1,5 fois plus vite que l'affichage : chaque image affichée contient une analyse neuve
  const anaRate = () => Math.round((+$('fpsT').value || 120) * 1.5);
  function showRes() { $('res').textContent = `${fs / 1000} kHz · FFT ${N} · ${fr(df)} Hz/bin · low end ${fr(dfl, 2)} Hz/bin below ${LOWSPLIT} Hz · ${anaRate()} analyses/s`; }

  function onSamples(L, R) {
    const n = L.length;
    for (let i = 0; i < n; i++) { rL[wpos] = L[i]; rR[wpos] = R[i]; wpos = (wpos + 1) & (RING - 1); }
    total += n; loud.push(L, R); corr.push(L, R);
    const fl = lowF.L, fr2 = lowF.R;
    for (let i = 0; i < n; i++) {
      const l = fl[2].run(fl[1].run(fl[0].run(L[i]))), r = fr2[2].run(fr2[1].run(fr2[0].run(R[i])));
      if (++dcount >= D) { dcount = 0; dL[dpos] = l; dR[dpos] = r; dpos = (dpos + 1) & (DRING - 1); dtotal++; }
    }
  }
  // fenêtre de n échantillons qui se termine à l'échantillon absolu « end »
  function readWin(end, n, oL, oR) {
    let p = (wpos - (total - end) - n) & (RING - 1);
    for (let i = 0; i < n; i++) { oL[i] = rL[p]; oR[i] = rR[p]; p = (p + 1) & (RING - 1); }
  }
  // moyenne de puissance entre lo et hi (Hz) via sommes cumulées : bornes fractionnaires, pas d'escaliers
  function avgC(C, p, lo, hi) {
    const b0 = Math.max(0, Math.min(nb - 1e-9, lo / df + 0.5)), b1 = Math.max(0, Math.min(nb - 1e-9, hi / df + 0.5));
    if (b1 - b0 < 1e-9) return p[Math.min(nb - 1, Math.floor(b0))];
    const j0 = Math.floor(b0), j1 = Math.floor(b1);
    return ((C[j1] + (b1 - j1) * p[j1]) - (C[j0] + (b0 - j0) * p[j0])) / (b1 - b0);
  }
  // per-bin smoothed level (dB) for the Dynamics colour mode
  let smM = null, smL = null, nebClear = true;

  /* ---------- Planification : une analyse tous les fs / taux échantillons, indépendante de l'affichage ---------- */
  function pump() {
    if (total < N) return 0;
    const hop = Math.max(64, Math.round(fs / anaRate()));
    if (anaPos < N - hop) anaPos = N - hop;
    if (total - anaPos > fs * 0.5) anaPos = total - hop; // retard trop grand (onglet masqué) : on rattrape
    let n = 0;
    while (anaPos + hop <= total) { anaPos += hop; analyze(anaPos, hop / fs); n++; }
    return n;
  }

  function analyze(end, dt) {
    readWin(end, N, bufL, bufR);
    spec.compute(bufL.subarray(0, N), bufR.subarray(0, N));
    const { Lr, Li, Rr, Ri } = spec;
    for (let k = 0; k < nb; k++) {
      pL[k] = Lr[k] * Lr[k] + Li[k] * Li[k]; pR[k] = Rr[k] * Rr[k] + Ri[k] * Ri[k];
      cx[k] = Lr[k] * Rr[k] + Li[k] * Ri[k];
      const mr = Lr[k] + Rr[k], mi = Li[k] + Ri[k], sr = Lr[k] - Rr[k], si = Li[k] - Ri[k];
      pM[k] = (mr * mr + mi * mi) / 4; pS[k] = (sr * sr + si * si) / 4;
      cL[k + 1] = cL[k] + pL[k]; cR[k + 1] = cR[k] + pR[k]; cM[k + 1] = cM[k] + pM[k]; cS[k + 1] = cS[k] + pS[k];
    }
    // low-frequency spectrum from the decimated signal
    if (dtotal >= NL) {
      let p = (dpos - NL) & (DRING - 1);
      for (let i = 0; i < NL; i++) { lbL[i] = dL[p]; lbR[i] = dR[p]; p = (p + 1) & (DRING - 1); }
      specL.compute(lbL, lbR);
      for (let k = 0; k < nbl; k++) { const a = specL.Lr[k], b = specL.Li[k], c = specL.Rr[k], d2 = specL.Ri[k]; lpL[k] = a * a + b * b; lpR[k] = c * c + d2 * d2; lcx[k] = a * c + b * d2; }
      lowOK = true;
    }
    // per-bin smoothed level for Dynamics colouring
    { const a = 1 - Math.exp(-dt / 0.35);
      for (let k = 0; k < nb; k++) smM[k] += (10 * Math.log10(pL[k] + pR[k] + 1e-20) - smM[k]) * a;
      if (lowOK) for (let k = 0; k < nbl; k++) smL[k] += (10 * Math.log10(lpL[k] + lpR[k] + 1e-20) - smL[k]) * a; }
    nebFresh = true;
    // corrélation par bande
    const bd = Math.exp(-dt / 0.25);
    for (const b of bands) {
      let num = 0, dl = 0, dr = 0;
      for (let k = b.k0; k <= b.k1; k++) { num += cx[k]; dl += pL[k]; dr += pR[k]; }
      b.num = b.num * bd + num * (1 - bd); b.dl = b.dl * bd + dl * (1 - bd); b.dr = b.dr * bd + dr * (1 - bd);
    }
    // spectre : moyenne fine (1/48 d'octave) sur la grille, puis lissage gaussien en fraction d'octave,
    // puis balistique (attaque 10 ms, retour réglable). Un sinus devient une cloche, pas un plateau.
    const kern = gaussKernel(+$('smooth').value), aA = Math.exp(-dt / 0.01), aR = Math.exp(-dt / +$('resp').value), fall = 9 * dt;
    const src = [[bal.l, pk.l, cL, pL], [bal.r, pk.r, cR, pR], [bal.m, pk.m, cM, pM], [bal.s, pk.s, cS, pS]];
    for (const [B, P, C, p] of src) {
      for (let i = 0; i < G; i++) { const f = GF[i]; let lo = f / H96, hi = f * H96; if (hi - lo < 2 * df) { lo = Math.max(0, f - df); hi = f + df; } base[i] = avgC(C, p, lo, hi); }
      const R = kern.length >> 1;
      for (let i = 0; i < G; i++) {
        let acc = 0, ws = 0;
        for (let j = -R; j <= R; j++) { const q = i + j; if (q < 0 || q >= G) continue; acc += base[q] * kern[j + R]; ws += kern[j + R]; }
        const v = acc / ws, b0 = B[i];
        B[i] = v > b0 ? v + (b0 - v) * aA : v + (b0 - v) * aR;
        P[i] = Math.max(dbOf(B[i]), P[i] - fall);
      }
    }
    pushSgram(dt);
  }

  /* ---------- Canevas : une couche dynamique (redessinée à chaque image) + une couche fixe (grilles, textes) ---------- */
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);
  // taille du canevas en pixels réels = taille CSS × échelle ; renvoie vrai si elle a changé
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
  // prépare un contexte dessiné en coordonnées CSS
  function ctx2(cv, s) { const g = cv.getContext('2d'); g.setTransform(s, 0, 0, s, 0, 0); g._s = s; return g; }
  const dbOf = p => 10 * Math.log10(p + 1e-20);
  const tilt = f => +$('tilt').value * Math.log2(f / 1000);
  const ov = { neb: true, spec: true, sg: true, vec: true, bc: true, lh: true }; // couches fixes à redessiner

  // teinte selon la fréquence : rouge dans le grave, jaune, vert, cyan, bleu, violet dans l'extrême aigu
  const HUE_ST = [[0, 0], [0.159, 8], [0.233, 38], [0.333, 54], [0.466, 70], [0.566, 112], [0.667, 150], [0.748, 184], [0.848, 216], [0.926, 262], [1, 298]];
  const hsv = h => { h = (h % 360) / 60; const i = Math.floor(h) % 6, f = h - Math.floor(h), q = 1 - f; return [[1, f, 0], [q, 1, 0], [0, 1, f], [0, q, 1], [f, 0, 1], [1, 0, q]][i].map(c => Math.round(c * 255)); };
  const hueAt = t => { let j = 0; while (j < HUE_ST.length - 2 && t > HUE_ST[j + 1][0]) j++; const a = HUE_ST[j], b = HUE_ST[j + 1]; return hsv(a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0])))); };
  const HUEN = 96, HUECSS = Array.from({ length: HUEN }, (_, i) => `rgb(${hueAt(i / (HUEN - 1)).map(v => Math.round(v + (255 - v) * 0.3)).join(',')})`);

  /* ---------- Nebula : fréquence verticale, panoramique horizontal ---------- */
  /* Nebula, after FLUX:: MiRA's spatial spectrogram: for every frequency a particle placed by the L/R level
     difference (dB, clamped to ±Focus); each frame is added onto the previous ones, which are blurred and dimmed. */
  const cNeb = $('cNeb'), cNebO = $('cNebO');
  const nebGeo = (W, H) => ({ x0: 34, y0: 22, pw: W - 68, ph: H - 32 });
  const NEB_S = 1.25; // reduced backing resolution: the display is soft by nature
  const mk = () => { const c = document.createElement('canvas'); return [c, c.getContext('2d')]; };
  let [accA, accAc] = mk(), [accB, accBc] = mk(), [pCv, pCtx] = mk(), pImg = null, nebFresh = false, refS = 1e-6;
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

  /* ---------- Spectre ---------- */
  const cSpec = $('cSpec'), cSpecO = $('cSpecO'), RGB = { l: hexRGB(COL.l), r: hexRGB(COL.r), m: hexRGB(COL.m), s: hexRGB(COL.s) };
  const xs = new Float64Array(G), ya = new Float64Array(G), yb = new Float64Array(G), pa = new Float64Array(G), pb = new Float64Array(G), env = new Float64Array(G);
  const rainbowX = (g, x0, pw) => { const rb = g.createLinearGradient(x0, 0, x0 + pw, 0); for (let i = 0; i <= 20; i++) rb.addColorStop(i / 20, `rgb(${hueAt(i / 20).join(',')})`); return rb; };
  const SP = { top: 0, bot: -96 };
  const specGeo = (W, H) => ({ x0: 40, y0: 10, pw: Math.max(10, W - 52), ph: H - 40 });
  function renderSpec() {
    const s = Math.min(dpr(), 1.5); fit(cSpec, s);
    const W = cSpec._w, H = cSpec._h, { x0, y0, pw, ph } = specGeo(W, H), g = ctx2(cSpec, s), yB = y0 + ph, { top, bot } = SP;
    const ms = $('smode').value === 'ms', ka = ms ? 'm' : 'l', kb = ms ? 's' : 'r', A = bal[ka], B = bal[kb];
    const Y = v => y0 + ph * (top - Math.max(bot - 6, Math.min(top + 3, v))) / (top - bot);
    for (let i = 0; i < G; i++) {
      const t = tilt(GF[i]); xs[i] = x0 + pw * i / (G - 1);
      ya[i] = Y(dbOf(A[i]) + t); yb[i] = Y(dbOf(B[i]) + t); pa[i] = Y(pk[ka][i] + t); pb[i] = Y(pk[kb][i] + t);
    }
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.fillStyle = COL.bg; g.fillRect(0, 0, W, H);
    const bgG = g.createLinearGradient(0, y0, 0, yB); bgG.addColorStop(0, '#0e141d'); bgG.addColorStop(1, '#06080b');
    g.fillStyle = bgG; g.fillRect(x0, y0, pw, ph);
    const trace = arr => { g.beginPath(); g.moveTo(xs[0], arr[0]); for (let i = 1; i < G; i++) g.lineTo(xs[i], arr[i]); };
    const area = (arr, rgb) => {
      const gr = g.createLinearGradient(0, y0, 0, yB);
      gr.addColorStop(0, `rgba(${rgb},.35)`); gr.addColorStop(0.6, `rgba(${rgb},.1)`); gr.addColorStop(1, `rgba(${rgb},0)`);
      trace(arr); g.lineTo(xs[G - 1], yB); g.lineTo(xs[0], yB); g.closePath(); g.fillStyle = gr; g.fill();
    };
    g.save(); g.beginPath(); g.rect(x0, y0, pw, ph); g.clip();
    // remplissage aux couleurs de fréquence sous l'enveloppe (max de L et R, ou M), fondu vers le bas
    for (let i = 0; i < G; i++) env[i] = ms ? ya[i] : Math.min(ya[i], yb[i]);
    g.save(); trace(env); g.lineTo(xs[G - 1], yB); g.lineTo(xs[0], yB); g.closePath(); g.clip();
    g.globalAlpha = 0.78; g.fillStyle = rainbowX(g, x0, pw); g.fillRect(x0, y0, pw, ph);
    const fade = g.createLinearGradient(0, y0, 0, yB); fade.addColorStop(0, 'rgba(6,8,11,0)'); fade.addColorStop(0.5, 'rgba(6,8,11,.28)'); fade.addColorStop(1, 'rgba(6,8,11,.88)');
    g.globalAlpha = 1; g.fillStyle = fade; g.fillRect(x0, y0, pw, ph); g.restore();
    if (ms) area(yb, RGB.s.join(','));
    g.lineJoin = 'round'; g.lineCap = 'round';
    if ($('hold').checked) for (const [arr, k] of [[pb, kb], [pa, ka]]) { g.strokeStyle = `rgba(${RGB[k].join(',')},.4)`; g.lineWidth = 1; trace(arr); g.stroke(); }
    for (const [arr, k] of [[yb, kb], [ya, ka]]) { g.strokeStyle = `rgba(${RGB[k].join(',')},.95)`; g.lineWidth = 1.6; trace(arr); g.stroke(); }
    g.restore(); g.globalCompositeOperation = 'source-over';
    const d = dpr();
    if (fit(cSpecO, d) || ov.spec) {
      ov.spec = false; const o = ctx2(cSpecO, d); o.clearRect(0, 0, W, H);
      o.lineWidth = 1 / d;
      for (let v = top; v >= bot; v -= 12) { const y = Y(v); o.strokeStyle = v % 24 ? 'rgba(200,215,235,.05)' : 'rgba(200,215,235,.11)'; o.beginPath(); o.moveTo(x0, y); o.lineTo(x0 + pw, y); o.stroke(); }
      freqGrid(o, x0, y0, pw, ph, false);
      o.fillStyle = rainbowX(o, x0, pw); o.globalAlpha = 0.85; o.fillRect(x0, yB + 2, pw, 2.5); o.globalAlpha = 1; // filet aux couleurs de fréquence
      for (let v = top; v >= bot; v -= 24) label(o, fr(v, 0), x0 - 6, Y(v), 'right');
      for (const f in NLAB) if (W > 420 || ['100', '1k', '10k'].includes(NLAB[f])) label(o, NLAB[f], x0 + pw * tOf(+f), H - 10, +f === 20 ? 'left' : +f === 20000 ? 'right' : 'center');
    }
    $('kA').textContent = ms ? 'M' : 'L'; $('kB').textContent = ms ? 'S' : 'R';
    $('kA').style.color = ms ? COL.m : COL.l; $('kB').style.color = ms ? COL.s : COL.r;
  }

  /* ---------- Spectrogramme défilant (1/24 d'octave) ---------- */
  const cSg = $('cSg'), cSgO = $('cSgO'); let sgOff = null, sgF = null, sgKey = '', sgAcc = 0;
  const sgGeo = (W, H) => ({ x0: 40, y0: 8, pw: Math.max(10, Math.round(W - 50)), ph: Math.max(10, Math.round(H - 16)) });
  function pushSgram(dt) {
    if (!sgOff || !cSg._w) return;
    const { pw, ph } = sgGeo(cSg._w, cSg._h);
    if (sgOff.width !== pw || sgOff.height !== ph) return;
    if (sgKey !== ph + '|' + N + '|' + fs) { sgF = Float64Array.from({ length: ph }, (_, y) => fAt((ph - 0.5 - y) / ph)); sgKey = ph + '|' + N + '|' + fs; }
    sgAcc += dt * 70; const step = Math.floor(sgAcc); if (step < 1) return; sgAcc -= step;
    const g = sgOff.getContext('2d'), w = Math.min(step, pw), ch = $('sgch').value;
    const C = { m: cM, s: cS, l: cL, r: cR }[ch], p = { m: pM, s: pS, l: pL, r: pR }[ch], h24 = Math.pow(2, 1 / 48);
    g.drawImage(sgOff, -w, 0);
    const col = g.createImageData(w, ph), px = col.data;
    for (let y = 0; y < ph; y++) {
      const f = sgF[y]; let lo = f / h24, hi = f * h24; if (hi - lo < 2 * df) { lo = Math.max(0, f - df); hi = f + df; }
      let v = (dbOf(avgC(C, p, lo, hi)) + tilt(f) + 100) / 88; v = v < 0 ? 0 : v > 1 ? 1 : v;
      const ci = (v * 255) | 0;
      for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; px[o] = CMAP[ci * 3]; px[o + 1] = CMAP[ci * 3 + 1]; px[o + 2] = CMAP[ci * 3 + 2]; px[o + 3] = 255; }
    }
    g.putImageData(col, pw - w, 0);
  }
  function renderSg() {
    fit(cSg, 1); const W = cSg._w, H = cSg._h, { x0, y0, pw, ph } = sgGeo(W, H);
    if (!sgOff) sgOff = document.createElement('canvas');
    if (sgOff.width !== pw || sgOff.height !== ph) {
      const old = sgOff.width > 1 ? sgOff : null, n = document.createElement('canvas');
      n.width = pw; n.height = ph; const ng = n.getContext('2d'); ng.fillStyle = COL.bg; ng.fillRect(0, 0, pw, ph);
      if (old) ng.drawImage(old, 0, 0, old.width, old.height, pw - old.width, 0, old.width, ph);
      sgOff = n;
    }
    const g = ctx2(cSg, 1); g.fillStyle = COL.bg; g.fillRect(0, 0, W, H); g.drawImage(sgOff, x0, y0);
    const d = dpr();
    if (fit(cSgO, d) || ov.sg) { ov.sg = false; const o = ctx2(cSgO, d); o.clearRect(0, 0, W, H); for (const f in NLAB) label(o, NLAB[f], x0 - 6, y0 + ph * (1 - tOf(+f)), 'right'); }
  }

  /* ---------- Vectorscope ---------- */
  const cVec = $('cVec'), cVecO = $('cVecO'); let vgain = 1;
  function renderVec(fresh) {
    const resized = fit(cVec, 1), W = cVec._w, H = cVec._h, g = ctx2(cVec, 1), cxp = W / 2, cyp = H / 2, rad = Math.max(2, Math.min(W, H) / 2 - 18);
    const d = dpr();
    if (fit(cVecO, d) || ov.vec) {
      ov.vec = false; const o = ctx2(cVecO, d); o.clearRect(0, 0, W, H);
      o.strokeStyle = COL.grid; o.lineWidth = 1; o.beginPath(); o.arc(cxp, cyp, rad, 0, 2 * Math.PI);
      for (const a of [0, Math.PI / 4, Math.PI / 2, 3 * Math.PI / 4]) { o.moveTo(cxp - rad * Math.cos(a), cyp - rad * Math.sin(a)); o.lineTo(cxp + rad * Math.cos(a), cyp + rad * Math.sin(a)); }
      o.stroke();
      const r2 = (rad + 8) * Math.SQRT1_2;
      label(o, 'L', cxp - r2, cyp - r2, 'center'); label(o, 'R', cxp + r2, cyp - r2, 'center'); label(o, 'M', cxp, 10, 'center');
    }
    if (!fresh && !resized) return;
    g.fillStyle = resized ? COL.bg : `rgba(${BG.join(',')},.3)`; g.fillRect(0, 0, W, H);
    const n = Math.min(1024, total); readWin(total, n, vL, vR);
    // distance au centre la plus grande parmi les points (S, M) ; pleine échelle mono = bord du cercle
    let pr = 1e-12; for (let i = 0; i < n; i++) { const a = vR[i] - vL[i], m = vL[i] + vR[i]; pr = Math.max(pr, a * a + m * m); }
    pr = Math.sqrt(pr);
    const target = $('agc').checked ? Math.min(30, 1.84 / pr) : 1; // 1,84 = 92 % du rayon
    vgain = target < vgain ? target : vgain + (target - vgain) * 0.06; // baisse immédiate, remontée lente : jamais de débordement
    const sc = rad / 2 * vgain;
    g.save(); g.beginPath(); g.arc(cxp, cyp, rad, 0, 2 * Math.PI); g.clip();
    g.fillStyle = COL.l; g.globalAlpha = 0.6; g.beginPath();
    for (let i = 0; i < n; i++) g.rect(cxp + (vR[i] - vL[i]) * sc - 0.75, cyp - (vL[i] + vR[i]) * sc - 0.75, 1.5, 1.5);
    g.fill(); g.restore();
    $('vg').textContent = vgain > 1.05 ? `×${fr(vgain)}` : '';
  }

  /* ---------- Corrélation par bande ---------- */
  const cBc = $('cBc'), cBcO = $('cBcO');
  const bcGeo = (W, H) => ({ x0: 30, y0: 10, pw: W - 38, ph: H - 34 });
  function renderBc() {
    const d = dpr(); fit(cBc, d);
    const W = cBc._w, H = cBc._h, { x0, y0, pw, ph } = bcGeo(W, H), g = ctx2(cBc, d), Y = v => y0 + ph * (1 - (v + 1) / 2), bw = pw / bands.length;
    g.clearRect(0, 0, W, H);
    bands.forEach((b, i) => {
      const x = x0 + i * bw + bw * 0.18, w = bw * 0.64, lvl = dbOf(b.dl + b.dr);
      if (lvl < -80) { g.fillStyle = COL.grid; g.fillRect(x, Y(0) - 1, w, 2); return; }
      const c = b.num / Math.sqrt(b.dl * b.dr + 1e-30);
      g.fillStyle = c < 0 ? COL.anti : c < 0.3 ? COL.warn : COL.ok;
      g.globalAlpha = Math.min(1, 0.35 + (lvl + 80) / 50);
      const y1 = Y(Math.max(-1, Math.min(1, c))), yz = Y(0);
      g.fillRect(x, Math.min(y1, yz), w, Math.max(1, Math.abs(y1 - yz)));
      g.globalAlpha = 1;
    });
    if (fit(cBcO, d) || ov.bc) {
      ov.bc = false; const o = ctx2(cBcO, d); o.clearRect(0, 0, W, H);
      o.strokeStyle = COL.grid; o.lineWidth = 1; o.beginPath();
      for (const v of [1, 0.5, 0, -0.5, -1]) { const y = Math.round(Y(v)) + 0.5; o.moveTo(x0, y); o.lineTo(x0 + pw, y); }
      o.stroke();
      for (const v of [1, 0, -1]) label(o, (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v), x0 - 6, Y(v), 'right');
      const show = W > 380 ? [2, 5, 8, 11, 14, 17, 20, 23, 26, 29] : [5, 11, 17, 23, 29], nm = ['31', '63', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
      [2, 5, 8, 11, 14, 17, 20, 23, 26, 29].forEach((i, j) => { if (show.includes(i)) label(o, nm[j], x0 + (i + 0.5) * bw, H - 10, 'center'); });
    }
  }

  /* ---------- Loudness ---------- */
  // cibles : t = intégré, tol = tolérance (LU), tp = true peak maximal (dBTP), dlg = mesure du dialogue seul chez la plateforme
  const LP = {
    r128: { t: -23, tol: 0.5, tp: -1, u: 'LUFS', n: 'EBU R128' },
    a85: { t: -24, tol: 2, tp: -2, u: 'LKFS', n: 'ATSC A/85' },
    nfx: { t: -27, tol: 2, tp: -2, u: 'LKFS', n: 'Netflix', dlg: "Netflix measures dialogue only (BS.1770-1). This meter reads the full programme: confirm with a dialogue-gated meter.", tip: "Netflix: −27 LKFS ±2 LU dialogue-gated (BS.1770-1), true peak −2 dBTP, limiters at −2.3 recommended." },
    dsn: { t: -27, tol: 2, tp: -2, u: 'LKFS', n: 'Disney+', dlg: "Disney+ measures dialogue only. This meter reads the full programme: confirm with a dialogue-gated meter." },
    apv: { t: -24, tol: 2, tp: -2, u: 'LKFS', n: 'Prime Video', dlg: "Prime Video measures dialogue on long-form content. This meter reads the full programme." },
    m16: { t: -16, tol: 1, tp: -1, u: 'LUFS', n: '−16 LUFS' },
    m14: { t: -14, tol: 1, tp: -1, u: 'LUFS', n: '−14 LUFS' },
  };
  const preset = () => LP[$('target').value] || LP.r128;
  const cLh = $('cLh'), cLhO = $('cLhO'); let lastLoudTxt = 0;
  // numbers and meters: updated every 100 ms whatever the panel's canvas visibility
  function updateMeters(now) {
    if (now - lastLoudTxt <= 100) return false;
    lastLoudTxt = now;
    const P = preset(), tg = P.t;
    {
      const I = loud.I, tpl = 20 * Math.log10(Math.max(loud.tpL.max, loud.tpR.max, 1e-9)), spk = 20 * Math.log10(Math.max(loud.tpL.smax, loud.tpR.smax, 1e-9));
      $('lI').textContent = fr(I); $('lM').textContent = fr(loud.M); $('lS').textContent = fr(loud.S);
      $('lR').textContent = fr(loud.LRA); $('lT').textContent = total ? fr(tpl) : '−∞'; $('lP').textContent = total ? fr(spk) : '−∞';
      $('lI').style.color = !isFinite(I) ? COL.dim : Math.abs(I - tg) <= P.tol ? COL.ok : I > tg ? COL.anti : COL.warn;
      $('lT').style.color = tpl > P.tp ? COL.anti : COL.ink;
      $('lTu').textContent = `dBTP (max ${fr(P.tp, 0)})`;
      $('lD').textContent = (isFinite(I) ? `${I - tg >= 0 ? '+' : '−'}${fr(Math.abs(I - tg))} LU · ` : '') + `target ${fr(tg, 0)} ${P.u} ±${fr(P.tol, P.tol % 1 ? 1 : 0)}`;
      $('lN').hidden = !P.dlg; $('lN').textContent = P.dlg || ''; $('lN').title = P.tip || '';
      const c = corr.value; $('cv').textContent = (c >= 0 ? '+' : '−') + Math.abs(c).toFixed(2);
      $('cm').style.left = ((c + 1) / 2 * 100) + '%'; $('cm').style.background = c < 0 ? COL.anti : c < 0.3 ? COL.warn : COL.ok;
      const b = Math.max(-12, Math.min(12, corr.balance));
      $('bv').textContent = Math.abs(corr.balance) < 0.05 ? '0.0 dB' : (corr.balance < 0 ? 'L ' : 'R ') + fr(Math.abs(corr.balance)) + ' dB';
      $('bm').style.left = ((b + 12) / 24 * 100) + '%';
    }
    return true;
  }
  function renderLoud() {
    const P = preset(), tg = P.t;
    {
      const d = dpr(); fit(cLh, d);
      const W = cLh._w, H = cLh._h, x0 = 34, pw = W - 40, ph = H - 8, top = tg + 12, bot = tg - 24, g = ctx2(cLh, d);
      const Y = v => 4 + ph * (top - Math.max(bot, Math.min(top, v))) / (top - bot);
      g.clearRect(0, 0, W, H);
      const h = loud.hist, n = 600, line = (idx, col, lw) => { g.strokeStyle = col; g.lineWidth = lw; g.beginPath(); let on = false; for (let i = 0; i < h.length; i++) { const v = h[i][idx], x = x0 + pw * (n - h.length + i) / (n - 1); if (!isFinite(v)) { on = false; continue; } on ? g.lineTo(x, Y(v)) : g.moveTo(x, Y(v)); on = true; } g.stroke(); };
      line(0, 'rgba(160,175,190,.45)', 1); line(1, COL.l, 1.8);
      if (fit(cLhO, d) || ov.lh) {
        ov.lh = false; const o = ctx2(cLhO, d); o.clearRect(0, 0, W, H);
        o.fillStyle = 'rgba(95,211,138,.09)'; o.fillRect(x0, Y(tg + P.tol), pw, Math.max(1, Y(tg - P.tol) - Y(tg + P.tol))); // fenêtre de tolérance
        o.strokeStyle = COL.ok; o.globalAlpha = 0.6; o.setLineDash([4, 4]); o.lineWidth = 1; o.beginPath(); o.moveTo(x0, Y(tg)); o.lineTo(x0 + pw, Y(tg)); o.stroke(); o.setLineDash([]); o.globalAlpha = 1;
        label(o, fr(tg, 0), x0 - 6, Y(tg), 'right', COL.ok); label(o, fr(top, 0), x0 - 6, Y(top) + 6, 'right'); label(o, fr(bot, 0), x0 - 6, Y(bot) - 6, 'right');
      }
    }
  }

  // un panneau hors de l'écran n'est pas redessiné ; une erreur dans un panneau ne bloque pas les autres
  const seen = new Map();
  const io = new IntersectionObserver(es => { for (const e of es) seen.set(e.target, e.isIntersecting); });
  document.querySelectorAll('main > section').forEach(el => { seen.set(el, true); io.observe(el); });
  const vis = el => seen.get(el.closest('section')) && el.clientWidth > 20 && el.clientHeight > 20;
  const safe = (el, fn) => { if (vis(el)) try { fn(); } catch (err) { console.error(err); } };
  function render(fresh, now) {
    safe(cNeb, () => renderNeb(now)); safe(cSpec, renderSpec); safe(cSg, renderSg); safe(cVec, () => renderVec(fresh)); safe(cBc, renderBc);
    if (updateMeters(now) || ov.lh) safe(cLh, renderLoud);
  }

  /* ---------- Audio input ---------- */
  let ctx = null, cap = null, stream = null, live = null, running = false;
  const status = (t, warn) => { $('status').textContent = t; $('status').classList.toggle('warn', !!warn); };
  // 256-sample blocks (about 5 ms): frequent enough for 90+ analyses per second
  const WORKLET = `class Cap extends AudioWorkletProcessor{constructor(){super();this.n=0;this.L=new Float32Array(256);this.R=new Float32Array(256)}
process(i,o){const a=i[0];if(a&&a.length){const l=a[0],r=a[1]||a[0];this.L.set(l,this.n);this.R.set(r,this.n);this.n+=l.length;
if(this.n>=256){this.port.postMessage({L:this.L,R:this.R},[this.L.buffer,this.R.buffer]);this.L=new Float32Array(256);this.R=new Float32Array(256);this.n=0}}return true}}
registerProcessor('cap',Cap);`;
  async function ensureCtx() {
    if (ctx) { if (ctx.state === 'suspended') await ctx.resume(); return; }
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    const mute = ctx.createGain(); mute.gain.value = 0; mute.connect(ctx.destination); // nothing is played back
    const urls = [() => URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' })), () => 'data:application/javascript;base64,' + btoa(WORKLET)];
    for (const u of urls) {
      try {
        await ctx.audioWorklet.addModule(u());
        cap = new AudioWorkletNode(ctx, 'cap', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
        cap.port.onmessage = e => onSamples(e.data.L, e.data.R);
        break;
      } catch (err) { cap = null; }
    }
    if (!cap) {
      cap = ctx.createScriptProcessor(512, 2, 2); cap.channelCount = 2; cap.channelCountMode = 'explicit';
      cap.onaudioprocess = e => { const i = e.inputBuffer, l = i.getChannelData(0), r = i.numberOfChannels > 1 ? i.getChannelData(1) : l; onSamples(new Float32Array(l), new Float32Array(r)); };
    }
    cap.connect(mute);
    if (ctx.state === 'suspended') await ctx.resume();
  }
  const DEVKEY = 'betteranalyse-device';
  function stopLive() { if (live) { live.disconnect(); live = null; } if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } }
  async function startLive(auto) {
    try { await ensureCtx(); } catch (e) { status('Audio could not start.', true); return; }
    stopLive();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { status('Audio input is not available here.', true); return; }
    let id = $('dev').value;
    if (!id) try { id = localStorage.getItem(DEVKEY) || ''; } catch (e) {}
    const want = id => ({ audio: { deviceId: id ? { exact: id } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } } });
    try { stream = await navigator.mediaDevices.getUserMedia(want(id)); }
    catch (e) {
      try { if (id) stream = await navigator.mediaDevices.getUserMedia(want('')); else throw e; }
      catch (e2) { status(auto ? 'Click Start input and allow microphone access.' : 'Audio input access was refused. Allow it in System Settings > Privacy > Microphone.', true); return; }
    }
    live = ctx.createMediaStreamSource(stream); live.connect(cap);
    fs = ctx.sampleRate; initEngines(); running = true;
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(x => x.kind === 'audioinput'), sel = $('dev'), cur = stream.getAudioTracks()[0];
    const curId = cur && cur.getSettings ? cur.getSettings().deviceId : '';
    sel.innerHTML = devs.map((x, i) => `<option value="${x.deviceId.replace(/"/g, '&quot;')}">${(x.label || 'Input ' + (i + 1)).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</option>`).join('');
    sel.value = curId; sel.hidden = devs.length < 1;
    try { localStorage.setItem(DEVKEY, curId); } catch (e) {}
    $('live').hidden = true;
    status(`Input: ${cur && cur.label ? cur.label : 'default input'} · ${ctx.sampleRate / 1000} kHz`);
  }

  /* ---------- Controls ---------- */
  $('live').addEventListener('click', () => startLive(false));
  $('dev').addEventListener('change', () => startLive(false));
  $('fftn').addEventListener('change', e => { N = +e.target.value; initEngines(true); });
  $('fpsT').addEventListener('change', () => { showRes(); acc = 0; });
  for (const id of ['ncm', 'focus', 'fgrid', 'wgrid', 'flab', 'smode', 'tilt', 'hold', 'agc', 'target']) $(id).addEventListener('change', () => { dirty = true; ov.lh = true; ov.neb = true; lastLoudTxt = 0; });
  const setRange = () => { NBF.min = +$('fmin').value; NBF.max = Math.max(NBF.min * 2, +$('fmax').value); nebClear = true; ov.neb = true; dirty = true; };
  $('fmin').addEventListener('change', setRange); $('fmax').addEventListener('change', setRange);
  $('focus').addEventListener('change', () => { nebClear = true; });
  const duo = () => { $('duo').hidden = $('ncm').value !== 'duo'; }; $('ncm').addEventListener('change', duo);
  // settings open in a floating window beside the panorama, so its size never changes
  const nsetp = $('nsetp'); document.body.appendChild(nsetp);
  function placeSet() {
    if (nsetp.hidden) return;
    const r = SEC_NEB.getBoundingClientRect(), w = nsetp.offsetWidth, h = nsetp.offsetHeight, vw = innerWidth, vh = innerHeight;
    let x = r.right + 10; if (x + w > vw - 8) x = r.left - w - 10; if (x < 8) x = Math.max(8, vw - w - 8);
    const y = Math.max(8, Math.min(r.top, vh - h - 8));
    nsetp.style.left = x + 'px'; nsetp.style.top = y + 'px';
  }
  const SEC_NEB = document.querySelector('section.neb');
  $('nset').addEventListener('click', () => { nsetp.hidden = !nsetp.hidden; $('nset').setAttribute('aria-pressed', !nsetp.hidden); placeSet(); });
  $('nsetx').addEventListener('click', () => { nsetp.hidden = true; $('nset').setAttribute('aria-pressed', false); });
  addEventListener('scroll', placeSet, { passive: true }); addEventListener('resize', placeSet);
  new ResizeObserver(placeSet).observe(SEC_NEB);
  $('reset').addEventListener('click', () => { loud.reset(); for (const k in pk) pk[k].fill(-200); nebClear = true; lastLoudTxt = 0; dirty = true; });
  // panorama settings are remembered
  const NKEYS = ['nsens', 'ngam', 'ndr', 'ncm', 'dtA', 'dtB', 'focus', 'fmin', 'fmax', 'fading', 'blurk', 'passes', 'psize', 'pscale', 'autos', 'autor', 'lblend', 'logb', 'wgrid', 'fgrid', 'flab', 'smode', 'smooth', 'resp', 'tilt', 'hold', 'sgch', 'agc', 'fftn', 'fpsT'];
  try {
    const st = JSON.parse(localStorage.getItem('betteranalyse-settings') || '{}');
    for (const k of NKEYS) if (k in st) { const el = $(k); if (el.type === 'checkbox') el.checked = !!st[k]; else el.value = st[k]; }
    N = +$('fftn').value; NBF.min = +$('fmin').value; NBF.max = +$('fmax').value; duo();
  } catch (e) {}
  const saveSettings = () => { try { const st = {}; for (const k of NKEYS) { const el = $(k); st[k] = el.type === 'checkbox' ? el.checked : el.value; } localStorage.setItem('betteranalyse-settings', JSON.stringify(st)); } catch (e) {} };
  for (const k of NKEYS) { $(k).addEventListener('change', saveSettings); $(k).addEventListener('input', saveSettings); }

  /* ---------- Boucle d'affichage : cadence plafonnée au réglage Images/s ---------- */
  let last = performance.now(), acc = 0, pending = false, dirty = true;
  const ro = new ResizeObserver(() => { dirty = true; }); ro.observe(document.querySelector('main'));
  function frame(now) {
    const dms = now - last; last = now;
    if (pump()) pending = true;
    const target = +$('fpsT').value, iv = target ? 1000 / target : 0;
    acc += dms;
    if (!iv || acc >= iv - 0.5) {
      acc = iv ? Math.min(Math.max(acc - iv, 0), iv) : 0;
      if (pending || dirty) { render(pending, now); pending = false; dirty = false; }
    }
    requestAnimationFrame(frame);
  }
  /* ---------- Disposition libre : afficher, déplacer et redimensionner chaque panneau ---------- */
  const main = document.querySelector('main'), COLS = 24, RU = 10, GAP = 10, NARROW = 1000, KEY = 'analyseur-disposition-v1';
  const SEC = {}; main.querySelectorAll(':scope > section').forEach(el => { SEC[el.dataset.id] = el; });
  const DEF = [
    { id: 'neb', x: 0, y: 0, w: 8, h: 64 }, { id: 'spec', x: 8, y: 0, w: 16, h: 32 }, { id: 'sg', x: 8, y: 32, w: 16, h: 32 },
    { id: 'vec', x: 0, y: 64, w: 8, h: 48 }, { id: 'bc', x: 8, y: 64, w: 8, h: 48 }, { id: 'loud', x: 16, y: 64, w: 8, h: 48 },
  ].map(o => ({ ...o, on: true }));
  const MIN = { neb: [4, 24], spec: [6, 16], sg: [6, 14], vec: [4, 22], bc: [5, 16], loud: [5, 26] };
  const clone = a => a.map(o => ({ ...o }));
  let LAY = clone(DEF);
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (Array.isArray(v) && DEF.every(d => v.some(o => o.id === d.id))) LAY = DEF.map(d => ({ ...d, ...v.find(o => o.id === d.id) })); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(LAY)); } catch (e) {} };
  const item = id => LAY.find(o => o.id === id);
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  // place les panneaux : celui qu'on tient reste où il est, les autres remontent au plus haut sans le chevaucher
  function settle(fixed) {
    const its = LAY.filter(o => o.on && o !== fixed).sort((a, b) => a.y - b.y || a.x - b.x), placed = fixed ? [fixed] : [];
    for (const it of its) {
      while (it.y > 0 && !placed.some(p => hit(p, { ...it, y: it.y - 1 }))) it.y--;
      while (placed.some(p => hit(p, it))) it.y++;
      placed.push(it);
    }
  }
  const wide = () => main.clientWidth >= NARROW;
  const ghost = document.createElement('div'); ghost.className = 'ghost'; main.appendChild(ghost);
  let held = null;
  function apply() {
    const W = main.clientWidth, cw = (W + GAP) / COLS;
    main.classList.toggle('lay', wide());
    let bottom = 0;
    const order = LAY.filter(o => o.on).sort((a, b) => a.y - b.y || a.x - b.x);
    for (const it of LAY) {
      const el = SEC[it.id]; el.hidden = !it.on;
      if (!it.on) continue;
      if (!wide()) { el.style.cssText = ''; el.style.order = order.indexOf(it); continue; }
      bottom = Math.max(bottom, it.y + it.h);
      if (held && held.el === el) continue;
      Object.assign(el.style, { left: it.x * cw + 'px', top: it.y * RU + 'px', width: it.w * cw - GAP + 'px', height: it.h * RU - GAP + 'px', order: '' });
    }
    main.style.height = wide() ? bottom * RU + 'px' : '';
    if (held && wide()) { const it = held.it; Object.assign(ghost.style, { display: 'block', left: it.x * cw + 'px', top: it.y * RU + 'px', width: it.w * cw - GAP + 'px', height: it.h * RU - GAP + 'px' }); }
    else ghost.style.display = 'none';
    for (const it of LAY) { const sz = SEC[it.id].querySelector('.ehead small'); if (sz) sz.textContent = wide() ? `${it.w} × ${it.h}` : ''; }
    dirty = true;
  }
  // barre de saisie, bouton masquer et coin de redimensionnement sur chaque panneau
  const ICON_X = '<svg viewBox="0 0 20 20" width="16" height="16"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const ICON_GRIP = '<svg viewBox="0 0 12 18" width="10" height="16" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="3" r="1.6"/><circle cx="9" cy="3" r="1.6"/><circle cx="3" cy="9" r="1.6"/><circle cx="9" cy="9" r="1.6"/><circle cx="3" cy="15" r="1.6"/><circle cx="9" cy="15" r="1.6"/></g></svg>';
  for (const id in SEC) {
    const el = SEC[id], h = document.createElement('div'), r = document.createElement('div');
    h.className = 'ehead'; h.innerHTML = `${ICON_GRIP}<b></b><small class="num"></small><button type="button" aria-label="Hide panel">${ICON_X}</button>`;
    h.querySelector('b').textContent = el.dataset.name;
    r.className = 'rsz'; r.setAttribute('aria-hidden', 'true');
    el.append(h, r);
    h.querySelector('button').addEventListener('click', e => { e.stopPropagation(); item(id).on = false; settle(); apply(); save(); chips(); });
    h.addEventListener('pointerdown', e => grab(e, id, 'move'));
    r.addEventListener('pointerdown', e => grab(e, id, 'size'));
  }
  function grab(e, id, kind) {
    if (!wide() || e.button > 0 || e.target.closest('button')) return;
    e.preventDefault();
    const el = SEC[id], cw = (main.clientWidth + GAP) / COLS, base = clone(LAY), b0 = base.find(o => o.id === id);
    const st = { px: e.clientX, py: e.clientY, l: b0.x * cw, t: b0.y * RU, w: b0.w * cw - GAP, h: b0.h * RU - GAP };
    held = { el, it: item(id) }; el.classList.add('drag'); el.setPointerCapture(e.pointerId);
    const move = ev => {
      const dx = ev.clientX - st.px, dy = ev.clientY - st.py;
      LAY = clone(base); const it = item(id); held.it = it;
      if (kind === 'move') {
        it.x = Math.max(0, Math.min(COLS - it.w, Math.round((st.l + dx) / cw)));
        it.y = Math.max(0, Math.round((st.t + dy) / RU));
        Object.assign(el.style, { left: st.l + dx + 'px', top: Math.max(0, st.t + dy) + 'px' });
      } else {
        const [mw, mh] = MIN[id];
        it.w = Math.max(mw, Math.min(COLS - it.x, Math.round((st.w + dx + GAP) / cw)));
        it.h = Math.max(mh, Math.round((st.h + dy + GAP) / RU));
        Object.assign(el.style, { width: Math.max(mw * cw - GAP, st.w + dx) + 'px', height: Math.max(mh * RU - GAP, st.h + dy) + 'px' });
      }
      settle(it); apply();
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.classList.remove('drag'); held = null; settle(); apply(); save();
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  // cases à cocher des panneaux affichés
  function chips() {
    $('layChips').innerHTML = LAY.map(o => `<label><input type="checkbox" data-id="${o.id}"${o.on ? ' checked' : ''}>${SEC[o.id].dataset.name}</label>`).join('');
  }
  $('layChips').addEventListener('change', e => {
    const it = item(e.target.dataset.id); if (!it) return;
    it.on = e.target.checked;
    if (it.on) { it.y = Math.max(0, ...LAY.filter(o => o.on && o !== it).map(o => o.y + o.h)); it.x = Math.min(it.x, COLS - it.w); }
    settle(); apply(); save();
  });
  const editMode = on => { document.body.classList.toggle('edit', on); $('layBar').hidden = !on; $('layBtn').setAttribute('aria-pressed', on); if (on) chips(); };
  $('layBtn').addEventListener('click', () => editMode(!document.body.classList.contains('edit')));
  $('layDone').addEventListener('click', () => editMode(false));
  $('layReset').addEventListener('click', () => { LAY = clone(DEF); apply(); save(); chips(); });
  window.addEventListener('resize', apply);
  document.querySelectorAll('main > section').forEach(el => ro.observe(el));
  settle(); apply();
  // la norme de loudness choisie est retenue d'une visite à l'autre
  try { const t = localStorage.getItem('analyseur-norme'); if (t && LP[t]) $('target').value = t; } catch (e) {}
  $('target').addEventListener('change', e => { try { localStorage.setItem('analyseur-norme', e.target.value); } catch (err) {} });

  initEngines();
  requestAnimationFrame(frame);
  startLive(true); // the app starts listening right away (the browser may need a click on Start input)
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { for (const k in ov) ov[k] = true; dirty = true; });
}
