{
  const $ = id => document.getElementById(id);
  const cs = getComputedStyle(document.documentElement);
  const V = n => cs.getPropertyValue(n).trim();
  const COL = { bg: V('--bg'), ink: V('--ink'), dim: V('--dim'), grid: V('--grid'), l: V('--l'), r: V('--r'), m: V('--m'), s: V('--s'), anti: V('--anti'), ok: V('--ok'), warn: V('--warn') };
  const hexRGB = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const BG = hexRGB(COL.bg), ANTI = hexRGB(COL.anti);
  const FONT = '600 12px "Barlow Semi Condensed", "Arial Narrow", sans-serif';
  const fr = (v, d = 1) => !isFinite(v) ? '−∞' : (v < 0 ? '−' : '') + Math.abs(v).toFixed(d).replace('.', ',');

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
  let pL, pR, cx, pM, pS, cL, cR, cM, cS, rowK, rowW, rowStart;
  const bal = { l: new Float64Array(G), r: new Float64Array(G), m: new Float64Array(G), s: new Float64Array(G) };
  const pk = { l: new Float64Array(G), r: new Float64Array(G), m: new Float64Array(G), s: new Float64Array(G) };
  const nebE = new Float32Array(NC * NR), nebP = new Float32Array(NC * NR);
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

  function initEngines(keepMeters) {
    spec = new ENG.StereoSpectrum(N, fs);
    if (!keepMeters || !loud || loud.fs !== fs) { loud = new ENG.Loudness(fs); corr = new ENG.Correlation(fs); }
    nb = spec.nb; df = spec.df;
    pL = new Float64Array(nb); pR = new Float64Array(nb); cx = new Float64Array(nb); pM = new Float64Array(nb); pS = new Float64Array(nb);
    cL = new Float64Array(nb + 1); cR = new Float64Array(nb + 1); cM = new Float64Array(nb + 1); cS = new Float64Array(nb + 1);
    const ks = [], ws = []; rowStart = new Int32Array(NR + 1);
    for (let r = 0; r < NR; r++) {
      rowStart[r] = ks.length;
      const lo = fAt(r / NR), hi = fAt((r + 1) / NR), k0 = Math.ceil(lo / df), k1 = Math.ceil(hi / df) - 1;
      if (k1 >= k0) for (let k = k0; k <= k1; k++) { ks.push(k); ws.push(1); }
      else { const fk = (lo + hi) / 2 / df, k = Math.floor(fk), u = fk - k, w = (hi - lo) / df; ks.push(k, k + 1); ws.push(w * (1 - u), w * u); } // interpolation entre bins voisins
    }
    rowStart[NR] = ks.length; rowK = Int32Array.from(ks); rowW = Float32Array.from(ws);
    bands = ENG.thirdOctaves().map(b => {
      let k0 = Math.ceil(b.lo / df), k1 = Math.ceil(b.hi / df) - 1;
      if (k1 < k0) k0 = k1 = Math.round(b.fc / df);
      return { fc: b.fc, k0, k1, num: 0, dl: 0, dr: 0 };
    });
    nebE.fill(0); nebP.fill(0); rL.fill(0); rR.fill(0); wpos = total = anaPos = 0;
    for (const k in bal) { bal[k].fill(1e-12); pk[k].fill(-200); }
    sgKey = ''; vgain = 1;
    if (sgOff) { const g = sgOff.getContext('2d'); g.fillStyle = COL.bg; g.fillRect(0, 0, sgOff.width, sgOff.height); }
    showRes();
  }
  // l'analyse tourne 1,5 fois plus vite que l'affichage : chaque image affichée contient une analyse neuve
  const anaRate = () => Math.round((+$('fpsT').value || 120) * 1.5);
  function showRes() { $('res').textContent = `${(fs / 1000).toLocaleString('fr-FR')} kHz · FFT ${N} · ${fr(df)} Hz par bin · fenêtre ${Math.round(N / fs * 1000)} ms · ${anaRate()} analyses/s`; }

  function onSamples(L, R) {
    const n = L.length;
    for (let i = 0; i < n; i++) { rL[wpos] = L[i]; rR[wpos] = R[i]; wpos = (wpos + 1) & (RING - 1); }
    total += n; loud.push(L, R); corr.push(L, R);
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
  const tauNeb = () => 0.05 * Math.pow(40, $('pers').value / 100);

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
    // nuage panoramique
    const dec = Math.exp(-dt / tauNeb()), add = 1 - dec;
    for (let i = 0; i < nebE.length; i++) { nebE[i] *= dec; nebP[i] *= dec; }
    for (let r = 0; r < NR; r++) {
      for (let j = rowStart[r]; j < rowStart[r + 1]; j++) {
        const k = rowK[j], e = pL[k] + pR[k];
        if (e < 1e-13) continue;
        const pan = Math.atan2(Math.sqrt(pR[k]), Math.sqrt(pL[k])) * 4 / Math.PI - 1;
        const idx = r * NC + Math.round((pan + 1) / 2 * (NC - 1)), w = e * rowW[j] * add;
        nebE[idx] += w; nebP[idx] += w * (2 * cx[k] / e);
      }
    }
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
  const ROWRGB = Array.from({ length: NR }, (_, r) => hueAt((r + 0.5) / NR));
  const HUEN = 96, HUECSS = Array.from({ length: HUEN }, (_, i) => `rgb(${hueAt(i / (HUEN - 1)).map(v => Math.round(v + (255 - v) * 0.3)).join(',')})`);

  /* ---------- Nebula : fréquence verticale, panoramique horizontal ---------- */
  const cNeb = $('cNeb'), cNebO = $('cNebO'), nebImg = document.createElement('canvas'); nebImg.width = NC; nebImg.height = NR;
  const nebCtx = nebImg.getContext('2d'), nebData = nebCtx.createImageData(NC, NR);
  const h1 = document.createElement('canvas'), h2 = document.createElement('canvas');
  h1.width = Math.ceil(NC / 2); h1.height = Math.ceil(NR / 2); h2.width = Math.ceil(NC / 5); h2.height = Math.ceil(NR / 5);
  const h1c = h1.getContext('2d'), h2c = h2.getContext('2d');
  const nebGeo = (W, H) => ({ x0: 34, y0: 22, pw: W - 68, ph: H - 32 });
  const NEB_S = 1.25; // le nuage est flou par nature : résolution réduite, 2,5 fois moins de pixels qu'en Retina
  function renderNeb() {
    const s = Math.min(dpr(), NEB_S); fit(cNeb, s);
    const W = cNeb._w, H = cNeb._h, { x0, y0, pw, ph } = nebGeo(W, H), g = ctx2(cNeb, s);
    const floor = +$('floor').value, rainbow = $('ncol').value === 'f', px = nebData.data, top = rainbow ? -18 : 0, span = top - floor;
    for (let r = 0; r < NR; r++) {
      const y = NR - 1 - r, hc = ROWRGB[r];
      for (let c = 0; c < NC; c++) {
        const i = r * NC + c, e = nebE[i], o = (y * NC + c) * 4;
        let v = (10 * Math.log10(e + 1e-20) - floor) / span; v = v < 0 ? 0 : v > 1 ? 1 : v;
        let R, G2, B;
        if (rainbow) {
          const b = v * Math.sqrt(v), w = v > 0.7 ? (v - 0.7) / 0.3 * 0.7 : 0;
          R = hc[0] * b; G2 = hc[1] * b; B = hc[2] * b;
          R += (255 * b - R) * w; G2 += (255 * b - G2) * w; B += (255 * b - B) * w;
        } else {
          const ci = (v * 255) | 0; R = CMAP[ci * 3]; G2 = CMAP[ci * 3 + 1]; B = CMAP[ci * 3 + 2];
          if (v > 0 && e > 0) {
            const q = nebP[i] / e;
            if (q < -0.05) { const m = Math.min(1, -q * 1.3) * Math.min(1, v * 2.2), k = 0.35 + 0.65 * v; R += (ANTI[0] * k - R) * m; G2 += (ANTI[1] * k - G2) * m; B += (ANTI[2] * k - B) * m; }
          }
        }
        px[o] = R; px[o + 1] = G2; px[o + 2] = B; px[o + 3] = 255;
      }
    }
    nebCtx.putImageData(nebData, 0, 0);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    g.fillStyle = COL.bg; g.fillRect(0, 0, W, H);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'low';
    if (rainbow) {
      const bgG = g.createLinearGradient(x0, 0, x0 + pw, 0);
      bgG.addColorStop(0, '#0f1c3a'); bgG.addColorStop(0.5, '#04060b'); bgG.addColorStop(1, '#0f1c3a');
      g.fillStyle = bgG; g.fillRect(x0, y0, pw, ph);
      h1c.drawImage(nebImg, 0, 0, h1.width, h1.height); h2c.drawImage(h1, 0, 0, h2.width, h2.height);
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.95; g.drawImage(h2, x0, y0, pw, ph);
      g.globalAlpha = 0.6; g.drawImage(h1, x0, y0, pw, ph);
      g.globalAlpha = 0.85; g.drawImage(nebImg, x0, y0, pw, ph);
      if ($('parts').checked) drawParticles(g, x0, y0, pw, ph, floor);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    } else g.drawImage(nebImg, x0, y0, pw, ph);
    if ($('cent').checked) {
      g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 1.25; g.beginPath(); let on = false;
      for (let r = 0; r < NR; r++) {
        let se = 0, sp = 0;
        for (let c = 0; c < NC; c++) { const e = nebE[r * NC + c]; se += e; sp += e * (c / (NC - 1) * 2 - 1); }
        const y = y0 + ph * (1 - (r + 0.5) / NR);
        if (dbOf(se) > floor + 18) { const x = x0 + pw * (sp / se + 1) / 2; on ? g.lineTo(x, y) : g.moveTo(x, y); on = true; } else on = false;
      }
      g.stroke();
    }
    const d = dpr();
    if (fit(cNebO, d) || ov.neb) {
      ov.neb = false; const o = ctx2(cNebO, d); o.clearRect(0, 0, W, H);
      freqGrid(o, x0, y0, pw, ph, true);
      o.strokeStyle = 'rgba(200,215,235,.18)'; o.beginPath(); o.moveTo(x0 + pw / 2, y0); o.lineTo(x0 + pw / 2, y0 + ph); o.stroke();
      for (const f in NLAB) { const y = y0 + ph * (1 - tOf(+f)); label(o, NLAB[f], x0 - 6, y, 'right'); label(o, NLAB[f], x0 + pw + 6, y, 'left'); }
      label(o, 'L', x0, 10, 'left'); label(o, 'C', x0 + pw / 2, 10, 'center', COL.ink); label(o, 'R', x0 + pw, 10, 'right');
    }
  }
  // chaque bin FFT de l'instant devient un point ; dans le grave, les bins espacés sont reliés en traînée.
  // Les points sont écrits pixel par pixel dans une image, posée en une seule fois : quelques milliers de points ne coûtent qu'un transfert.
  const HUERGB = Array.from({ length: HUEN }, (_, i) => hueAt(i / (HUEN - 1)).map(v => v + (255 - v) * 0.3));
  const pCv = document.createElement('canvas'), pCtx = pCv.getContext('2d'); let pImg = null;
  function drawParticles(g, x0, y0, pw, ph, floor) {
    const s = g._s, IW = Math.max(1, Math.round(pw * s)), IH = Math.max(1, Math.round(ph * s));
    if (!pImg || pImg.width !== IW || pImg.height !== IH) { pCv.width = IW; pCv.height = IH; pImg = pCtx.createImageData(IW, IH); }
    const px = pImg.data; px.fill(0);
    const thr = floor + 30, ptop = -18, k0 = Math.max(1, Math.ceil(FMIN / df)), k1 = Math.min(nb - 1, Math.floor(FMAX / df));
    const kLine = Math.floor(1 / (Math.exp(3 * LSP / ph) - 1));
    g.lineCap = 'round';
    let pxp = 0, pyp = 0, pup = 0, has = false;
    for (let k = k0; k <= k1; k++) {
      const e = pL[k] + pR[k];
      if (e < 1e-14) { has = false; continue; }
      const f = k * df, t = tOf(f), u = (dbOf(e) + 3 * Math.log2(f / 1000) - thr) / (ptop - thr);
      const fx = Math.atan2(Math.sqrt(pR[k]), Math.sqrt(pL[k])) * 2 / Math.PI, fy = 1 - t; // 0..1 dans la zone de tracé
      const hi = Math.min(HUEN - 1, Math.round(t * (HUEN - 1)));
      if (k <= kLine) {
        const x = x0 + pw * fx, y = y0 + ph * fy;
        if (has && u > 0 && pup > 0) {
          const a = Math.min(1, Math.min(u, pup) * 1.3);
          g.strokeStyle = HUECSS[hi];
          g.globalAlpha = a * 0.35; g.lineWidth = 8; g.beginPath(); g.moveTo(pxp, pyp); g.lineTo(x, y); g.stroke();
          g.globalAlpha = Math.min(1, a * 1.2); g.lineWidth = 2.2; g.stroke();
        }
        pxp = x; pyp = y; pup = u; has = true;
      }
      if (u <= 0) continue;
      const uu = Math.min(1, u), al = uu < 0.45 ? 0.45 : 0.95, r = ((k <= kLine ? 2 + 2 * uu : 1.3 + 1.9 * uu) * s) / 2, c = HUERGB[hi];
      const cx = fx * (IW - 1), cy = fy * (IH - 1);
      const xa = Math.max(0, Math.round(cx - r)), xb = Math.min(IW - 1, Math.max(xa, Math.round(cx + r) - 1));
      const ya = Math.max(0, Math.round(cy - r)), yb = Math.min(IH - 1, Math.max(ya, Math.round(cy + r) - 1));
      const R = c[0] * al, G = c[1] * al, B = c[2] * al;
      for (let yy = ya; yy <= yb; yy++) for (let xx = xa, o = (yy * IW + xa) * 4; xx <= xb; xx++, o += 4) { px[o] += R; px[o + 1] += G; px[o + 2] += B; px[o + 3] = 255; }
    }
    pCtx.putImageData(pImg, 0, 0);
    g.globalAlpha = 1; g.drawImage(pCv, x0, y0, pw, ph);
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
    nfx: { t: -27, tol: 2, tp: -2, u: 'LKFS', n: 'Netflix', dlg: "Netflix mesure le dialogue seul (BS.1770-1). Ici : tout le programme, à confirmer avec un meter à porte dialogue.", tip: "Netflix : −27 LKFS ±2 LU sur le dialogue (BS.1770-1, porte dialogue), true peak −2 dBTP, limiteurs conseillés à −2,3. Meters cités par Netflix : Dolby Media Meter, NUGEN VisLM." },
    dsn: { t: -27, tol: 2, tp: -2, u: 'LKFS', n: 'Disney+', dlg: "Disney+ mesure le dialogue seul. Ici : tout le programme, à confirmer avec un meter à porte dialogue." },
    apv: { t: -24, tol: 2, tp: -2, u: 'LKFS', n: 'Prime Video', dlg: "Prime Video mesure le dialogue sur les programmes longs. Ici : tout le programme." },
    m16: { t: -16, tol: 1, tp: -1, u: 'LUFS', n: '−16 LUFS' },
    m14: { t: -14, tol: 1, tp: -1, u: 'LUFS', n: '−14 LUFS' },
  };
  const preset = () => LP[$('target').value] || LP.r128;
  const cLh = $('cLh'), cLhO = $('cLhO'); let lastLoudTxt = 0;
  function renderLoud(now) {
    const P = preset(), tg = P.t;
    if (now - lastLoudTxt > 100) {
      lastLoudTxt = now;
      const I = loud.I, tpl = 20 * Math.log10(Math.max(loud.tpL.max, loud.tpR.max, 1e-9)), spk = 20 * Math.log10(Math.max(loud.tpL.smax, loud.tpR.smax, 1e-9));
      $('lI').textContent = fr(I); $('lM').textContent = fr(loud.M); $('lS').textContent = fr(loud.S);
      $('lR').textContent = fr(loud.LRA); $('lT').textContent = total ? fr(tpl) : '−∞'; $('lP').textContent = total ? fr(spk) : '−∞';
      $('lI').style.color = !isFinite(I) ? COL.dim : Math.abs(I - tg) <= P.tol ? COL.ok : I > tg ? COL.anti : COL.warn;
      $('lT').style.color = tpl > P.tp ? COL.anti : COL.ink;
      $('lTu').textContent = `dBTP (max ${fr(P.tp, 0)})`;
      $('lD').textContent = (isFinite(I) ? `${I - tg >= 0 ? '+' : '−'}${fr(Math.abs(I - tg))} LU · ` : '') + `cible ${fr(tg, 0)} ${P.u} ±${fr(P.tol, P.tol % 1 ? 1 : 0)}`;
      $('lN').hidden = !P.dlg; $('lN').textContent = P.dlg || ''; $('lN').title = P.tip || '';
      const c = corr.value; $('cv').textContent = (c >= 0 ? '+' : '−') + Math.abs(c).toFixed(2).replace('.', ',');
      $('cm').style.left = ((c + 1) / 2 * 100) + '%'; $('cm').style.background = c < 0 ? COL.anti : c < 0.3 ? COL.warn : COL.ok;
      const b = Math.max(-12, Math.min(12, corr.balance));
      $('bv').textContent = Math.abs(corr.balance) < 0.05 ? '0,0 dB' : (corr.balance < 0 ? 'L ' : 'R ') + fr(Math.abs(corr.balance)) + ' dB';
      $('bm').style.left = ((b + 12) / 24 * 100) + '%';
      // l'historique avance toutes les 100 ms : inutile de le redessiner plus souvent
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

  const perf = { neb: 0, rest: 0 };
  // un panneau hors de l'écran n'est pas redessiné ; une erreur dans un panneau ne bloque pas les autres
  const seen = new Map();
  const io = new IntersectionObserver(es => { for (const e of es) seen.set(e.target, e.isIntersecting); });
  document.querySelectorAll('main > section').forEach(el => { seen.set(el, true); io.observe(el); });
  const vis = el => seen.get(el.closest('section')) && el.clientWidth > 20 && el.clientHeight > 20;
  const safe = (el, fn) => { if (vis(el)) try { fn(); } catch (err) { console.error(err); } };
  function render(fresh, now) {
    const t0 = performance.now(); safe(cNeb, renderNeb); const t1 = performance.now();
    safe(cSpec, renderSpec); safe(cSg, renderSg); safe(cVec, () => renderVec(fresh)); safe(cBc, renderBc); safe(cLh, () => renderLoud(now));
    const t2 = performance.now(); perf.neb = perf.neb * 0.9 + (t1 - t0) * 0.1; perf.rest = perf.rest * 0.9 + (t2 - t1) * 0.1;
  }

  /* ---------- Audio ---------- */
  let ctx = null, cap = null, mon = null, node = null, buf = null, fileBuf = null, mode = 'preview', playing = false, startAt = 0, offset = 0, stream = null, live = null;
  const status = (t, warn) => { $('status').textContent = t; $('status').classList.toggle('warn', !!warn); };
  // blocs de 256 échantillons (environ 5 ms) : assez fréquents pour 90 analyses par seconde et plus
  const WORKLET = `class Cap extends AudioWorkletProcessor{constructor(){super();this.n=0;this.L=new Float32Array(256);this.R=new Float32Array(256)}
process(i,o){const a=i[0],b=o[0];if(a&&a.length){const l=a[0],r=a[1]||a[0];if(b[0])b[0].set(l);if(b[1])b[1].set(r);this.L.set(l,this.n);this.R.set(r,this.n);this.n+=l.length;
if(this.n>=256){this.port.postMessage({L:this.L,R:this.R},[this.L.buffer,this.R.buffer]);this.L=new Float32Array(256);this.R=new Float32Array(256);this.n=0}}return true}}
registerProcessor('cap',Cap);`;
  async function ensureCtx() {
    if (ctx) { if (ctx.state === 'suspended') await ctx.resume(); return; }
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    mon = ctx.createGain(); mon.connect(ctx.destination);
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
      cap.onaudioprocess = e => { const i = e.inputBuffer, o = e.outputBuffer, l = i.getChannelData(0), r = i.numberOfChannels > 1 ? i.getChannelData(1) : l; o.getChannelData(0).set(l); o.getChannelData(1).set(r); onSamples(new Float32Array(l), new Float32Array(r)); };
    }
    cap.connect(mon);
    if (ctx.state === 'suspended') await ctx.resume();
  }
  function fresh() { fs = ctx.sampleRate; initEngines(); }
  function stopNode() { if (node) { node.onended = null; try { node.stop(); } catch (e) {} node.disconnect(); node = null; } }
  function stopLive() { if (live) { live.disconnect(); live = null; } if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } }
  const dur = () => buf ? buf.duration : 0;
  const pos = () => { if (!buf) return 0; if (!playing) return offset; let p = ctx.currentTime - startAt; return $('loop').checked ? p % buf.duration : Math.min(p, buf.duration); };
  function play() {
    if (!buf) return; stopNode();
    const n = ctx.createBufferSource(); n.buffer = buf; n.loop = $('loop').checked; n.connect(cap);
    const off = offset % buf.duration; n.start(0, off); startAt = ctx.currentTime - off; node = n; playing = true;
    n.onended = () => { if (node === n) { playing = false; offset = 0; node = null; syncTransport(); } };
    syncTransport();
  }
  function pause() { offset = pos(); stopNode(); playing = false; syncTransport(); }
  const ICON_PLAY = '<svg viewBox="0 0 20 20" width="18" height="18"><path d="M5 3.5v13l11-6.5z" fill="currentColor"/></svg>';
  const ICON_PAUSE = '<svg viewBox="0 0 20 20" width="18" height="18"><path d="M5 3.5h3.5v13H5zM11.5 3.5H15v13h-3.5z" fill="currentColor"/></svg>';
  function syncTransport() {
    const has = !!buf && mode !== 'live';
    $('play').disabled = !has; $('seek').disabled = !has;
    $('play').innerHTML = playing ? ICON_PAUSE : ICON_PLAY; $('play').setAttribute('aria-label', playing ? 'Pause' : 'Lecture');
  }
  const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  function stereoFromFile() {
    const n = fileBuf.numberOfChannels, p = +$('pair').value || 0, a = Math.min(p * 2, n - 1), b = Math.min(p * 2 + 1, n - 1);
    const s = ctx.createBuffer(2, fileBuf.length, fileBuf.sampleRate);
    s.copyToChannel(fileBuf.getChannelData(a), 0); s.copyToChannel(fileBuf.getChannelData(n === 1 ? 0 : b), 1);
    buf = s;
  }
  async function loadFile(f) {
    if (!f) return;
    await ensureCtx(); stopNode(); stopLive(); playing = false;
    status(`Décodage de ${f.name}…`);
    let dec;
    try { dec = await ctx.decodeAudioData(await f.arrayBuffer()); }
    catch (e) { status(`${f.name} : format non lu par le navigateur. Essaie WAV, AIFF, FLAC ou MP3.`, true); return; }
    fileBuf = dec; mode = 'file';
    const n = dec.numberOfChannels, sel = $('pair'), names51 = ['L / R', 'C / LFE', 'Ls / Rs'];
    sel.innerHTML = '';
    for (let p = 0; p * 2 < n && n > 2; p++) { const o = document.createElement('option'); o.value = p; o.textContent = (n === 6 ? names51[p] + ' ' : 'Canaux ') + `${p * 2 + 1}-${Math.min(p * 2 + 2, n)}`; sel.appendChild(o); }
    sel.hidden = n <= 2; $('dev').hidden = true;
    stereoFromFile(); fresh(); offset = 0; $('mon').checked = true; mon.gain.value = 1;
    status(`Fichier : ${f.name} · ${n} canal${n > 1 ? 'aux' : ''} · ${clock(dec.duration)}${n > 2 ? ' · paire analysée au choix' : ''}${n === 1 ? ' · mono dupliqué sur L et R' : ''}`);
    play();
  }
  async function startTest() {
    await ensureCtx(); stopNode(); stopLive();
    const t = ENG.testSignal(ctx.sampleRate, 12), b = ctx.createBuffer(2, t.L.length, ctx.sampleRate);
    b.copyToChannel(t.L, 0); b.copyToChannel(t.R, 1); buf = b; fileBuf = null; mode = 'test';
    $('pair').hidden = true; $('dev').hidden = true; fresh(); offset = 0; $('loop').checked = true; $('mon').checked = true; mon.gain.value = 1;
    status('Signal de test : bruit rose centré, ambiance décorrélée, 80 Hz au centre, 660 Hz à gauche, 2,5 kHz à 40 % à droite, 1,2 kHz qui balaie, 6 kHz en opposition de phase.');
    play();
  }
  async function startLive() {
    await ensureCtx(); stopNode(); playing = false; stopLive(); buf = null; syncTransport();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { status("Entrée live indisponible ici : ouvre le fichier HTML en local dans Chrome (voir l'aide en bas).", true); return; }
    try {
      const id = $('dev').value;
      stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: id ? { exact: id } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } } });
    } catch (e) { status("Accès à l'entrée audio refusé. Dans claude.ai la fenêtre le bloque : ouvre le fichier HTML en local dans Chrome (voir l'aide en bas).", true); return; }
    live = ctx.createMediaStreamSource(stream); live.connect(cap); mode = 'live'; fresh();
    $('mon').checked = false; mon.gain.value = 0; $('pair').hidden = true;
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(x => x.kind === 'audioinput'), sel = $('dev'), cur = stream.getAudioTracks()[0];
    const curId = cur && cur.getSettings ? cur.getSettings().deviceId : '';
    sel.innerHTML = devs.map((x, i) => `<option value="${x.deviceId.replace(/"/g, '&quot;')}">${(x.label || 'Entrée ' + (i + 1)).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))}</option>`).join('');
    sel.value = curId; sel.hidden = devs.length < 1;
    status(`Entrée live : ${cur ? cur.label || 'entrée par défaut' : 'entrée par défaut'} · ${(ctx.sampleRate / 1000).toLocaleString('fr-FR')} kHz · écoute coupée pour éviter le larsen`);
  }

  /* ---------- Contrôles ---------- */
  $('file').addEventListener('change', e => loadFile(e.target.files[0]));
  $('test').addEventListener('click', startTest);
  $('live').addEventListener('click', startLive);
  $('dev').addEventListener('change', startLive);
  $('play').addEventListener('click', async () => { await ensureCtx(); playing ? pause() : play(); });
  $('seek').addEventListener('input', e => { if (!buf) return; offset = e.target.value / 1000 * dur(); if (playing) play(); });
  $('loop').addEventListener('change', () => { if (playing) { offset = pos(); play(); } });
  $('mon').addEventListener('change', e => { if (mon) mon.gain.value = e.target.checked ? 1 : 0; });
  $('pair').addEventListener('change', () => { if (!fileBuf) return; const was = playing; offset = pos(); stopNode(); stereoFromFile(); fresh(); if (was) play(); });
  $('fftn').addEventListener('change', e => { N = +e.target.value; initEngines(true); if (mode === 'preview') preview(); });
  $('fpsT').addEventListener('change', () => { showRes(); acc = 0; });
  for (const id of ['floor', 'ncol', 'parts', 'cent', 'smode', 'tilt', 'hold', 'agc', 'target']) $(id).addEventListener('change', () => { dirty = true; ov.lh = true; lastLoudTxt = 0; });
  $('reset').addEventListener('click', () => { loud.reset(); for (const k in pk) pk[k].fill(-200); lastLoudTxt = 0; });
  $('ncol').addEventListener('change', e => { $('legF').hidden = e.target.value !== 'f'; $('legP').hidden = e.target.value === 'f'; $('parts').closest('label').hidden = e.target.value !== 'f'; });
  $('pers').addEventListener('input', () => { $('persv').textContent = fr(tauNeb(), 2) + ' s'; });
  document.addEventListener('keydown', e => { if (e.code === 'Space' && !/INPUT|SELECT|BUTTON/.test(e.target.tagName) && buf && mode !== 'live') { e.preventDefault(); playing ? pause() : play(); } });
  document.addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drag'); });
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
  document.addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drag'); loadFile(e.dataTransfer.files[0]); });

  /* ---------- Aperçu figé au chargement : 6 s du signal de test passées dans le moteur ---------- */
  function preview() {
    initEngines();
    const t = ENG.testSignal(fs, 6);
    for (let i = 0; i < t.L.length; i += 256) { onSamples(t.L.subarray(i, i + 256), t.R.subarray(i, i + 256)); pump(); }
    render(true, performance.now());
  }

  /* ---------- Boucle d'affichage : cadence plafonnée au réglage Images/s ---------- */
  let last = performance.now(), acc = 0, pending = false, dirty = true, frames = 0, anas = 0, tMeas = last;
  const ro = new ResizeObserver(() => { dirty = true; }); ro.observe(document.querySelector('main'));
  function frame(now) {
    const dms = now - last; last = now;
    const n = pump(); anas += n; if (n) pending = true;
    if (buf && mode !== 'live') {
      const p = pos(); $('time').textContent = `${clock(p)} / ${clock(dur())}`;
      if (document.activeElement !== $('seek')) $('seek').value = dur() ? Math.round(p / dur() * 1000) : 0;
    } else if (mode === 'live') $('time').textContent = 'Live';
    const target = +$('fpsT').value, iv = target ? 1000 / target : 0;
    acc += dms;
    if (!iv || acc >= iv - 0.5) {
      acc = iv ? Math.min(Math.max(acc - iv, 0), iv) : 0;
      if (pending || dirty) { render(pending, now); if (pending) frames++; pending = false; dirty = false; }
    }
    if (now - tMeas >= 500) {
      const s = (now - tMeas) / 1000;
      $('fps').textContent = anas ? `${Math.round(frames / s)} i/s` : 'figé';
      $('fps').title = `Analyse : ${Math.round(anas / s)} par seconde. Rendu : ${perf.neb.toFixed(1)} ms pour la vue panoramique, ${perf.rest.toFixed(1)} ms pour le reste.`;
      frames = anas = 0; tMeas = now;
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
    h.className = 'ehead'; h.innerHTML = `${ICON_GRIP}<b></b><small class="num"></small><button type="button" aria-label="Masquer ce panneau">${ICON_X}</button>`;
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

  window.__perf = perf;

  $('persv').textContent = fr(tauNeb(), 2) + ' s';
  syncTransport();
  initEngines();
  requestAnimationFrame(() => { renderSg(); preview(); requestAnimationFrame(frame); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { for (const k in ov) ov[k] = true; dirty = true; if (mode === 'preview') { renderSg(); preview(); } });
}
