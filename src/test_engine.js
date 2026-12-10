const E = require('./engine.js');
let fails = 0;
const ok = (name, cond, info) => { console.log((cond ? 'OK   ' : 'FAIL ') + name + (info !== undefined ? '  -> ' + info : '')); if (!cond) fails++; };

// 1. FFT contre DFT naïve
{
  const N = 64, re = new Float64Array(N), im = new Float64Array(N), x = [], y = [];
  for (let i = 0; i < N; i++) { x[i] = Math.random() - .5; y[i] = Math.random() - .5; re[i] = x[i]; im[i] = y[i]; }
  E.makeFFT(N)(re, im);
  let err = 0;
  for (let k = 0; k < N; k++) {
    let sr = 0, si = 0;
    for (let n = 0; n < N; n++) { const a = -2 * Math.PI * k * n / N; sr += x[n] * Math.cos(a) - y[n] * Math.sin(a); si += x[n] * Math.sin(a) + y[n] * Math.cos(a); }
    err = Math.max(err, Math.abs(sr - re[k]), Math.abs(si - im[k]));
  }
  ok('FFT = DFT', err < 1e-9, err.toExponential(2));
}

// 2. Spectre stéréo : séparation L/R, amplitude, pan
{
  const fs = 48000, N = 8192, sp = new E.StereoSpectrum(N, fs), k0 = 171, f = k0 * fs / N;
  const L = new Float32Array(N), R = new Float32Array(N);
  for (let n = 0; n < N; n++) { L[n] = 0.5 * Math.sin(2 * Math.PI * f * n / fs); R[n] = 0.25 * Math.cos(2 * Math.PI * 3 * f * n / fs); }
  sp.compute(L, R);
  const mag = (r, i, k) => Math.hypot(r[k], i[k]);
  ok('L : 0.5 au bin du sinus', Math.abs(mag(sp.Lr, sp.Li, k0) - 0.5) < 1e-3, mag(sp.Lr, sp.Li, k0).toFixed(4));
  ok('R : 0.25 au bin 3f', Math.abs(mag(sp.Rr, sp.Ri, 3 * k0) - 0.25) < 1e-3, mag(sp.Rr, sp.Ri, 3 * k0).toFixed(4));
  ok('pas de fuite L dans R', mag(sp.Rr, sp.Ri, k0) < 1e-6, mag(sp.Rr, sp.Ri, k0).toExponential(1));
  ok('pan bin L = -1', Math.abs(E.panOf(mag(sp.Lr, sp.Li, k0), mag(sp.Rr, sp.Ri, k0)) + 1) < 1e-4);
  ok('pan bin R = +1', Math.abs(E.panOf(mag(sp.Lr, sp.Li, 3 * k0), mag(sp.Rr, sp.Ri, 3 * k0)) - 1) < 1e-4);
  ok('pan centre = 0', Math.abs(E.panOf(1, 1)) < 1e-12);
}

// 3. Coefficients de pondération K à 48 kHz contre la norme BS.1770
{
  const k = E.kWeighting(48000);
  const ref1 = [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585];
  const ref2 = [1, -2, 1, -1.99004745483398, 0.99007225036621];
  const e1 = Math.max(...ref1.map((v, i) => Math.abs(v - k[0][i]))), e2 = Math.max(...ref2.map((v, i) => Math.abs(v - k[1][i])));
  ok('K-weighting étage 1', e1 < 1e-8, e1.toExponential(1));
  ok('K-weighting étage 2', e2 < 1e-8, e2.toExponential(1));
}

// fondu d'entrée de 10 ms : une attaque brutale crée une vraie crête inter-échantillon qui fausserait le test
const sine = (fs, sec, f, amp, ph = 0) => { const n = fs * sec, a = new Float32Array(n), nf = fs / 100; for (let i = 0; i < n; i++) a[i] = amp * Math.sin(2 * Math.PI * f * i / fs + ph) * (i < nf ? 0.5 - 0.5 * Math.cos(Math.PI * i / nf) : 1); return a; };
const feed = (m, L, R, blk = 1024) => { for (let i = 0; i < L.length; i += blk) m.push(L.subarray(i, i + blk), R.subarray(i, i + blk)); };

// 4. Loudness : références BS.1770 / EBU Tech 3341 / 3342
for (const fs of [44100, 48000, 96000]) {
  const m = new E.Loudness(fs), s = sine(fs, 10, 997, 1), z = new Float32Array(s.length);
  feed(m, s, z);
  ok(`997 Hz 0 dBFS sur L seul @${fs} = -3.01 LKFS`, Math.abs(m.I + 3.01) < 0.05, m.I.toFixed(3));
}
{
  const fs = 48000, m = new E.Loudness(fs), a = Math.pow(10, -23 / 20), s = sine(fs, 20, 1000, a);
  feed(m, s, s);
  ok('Tech 3341 cas 1 : M', Math.abs(m.M + 23) < 0.1, m.M.toFixed(2));
  ok('Tech 3341 cas 1 : S', Math.abs(m.S + 23) < 0.1, m.S.toFixed(2));
  ok('Tech 3341 cas 1 : I', Math.abs(m.I + 23) < 0.1, m.I.toFixed(2));
}
{
  // Tech 3341 cas 3 : -36 / -23 / -36 dBFS (10 s chacun) -> I = -23 (la porte relative élimine les -36)
  const fs = 48000, m = new E.Loudness(fs), A = d => Math.pow(10, d / 20);
  const parts = [sine(fs, 10, 1000, A(-36)), sine(fs, 60, 1000, A(-23)), sine(fs, 10, 1000, A(-36))];
  for (const p of parts) feed(m, p, p);
  ok('Tech 3341 cas 3 : porte relative', Math.abs(m.I + 23) < 0.1, m.I.toFixed(2));
}
{
  // Tech 3342 cas 1 : 20 s à -20 dBFS puis 20 s à -30 dBFS -> LRA = 10 LU
  const fs = 48000, m = new E.Loudness(fs), A = d => Math.pow(10, d / 20);
  for (const d of [-20, -30]) { const p = sine(fs, 20, 1000, A(d)); feed(m, p, p); }
  ok('Tech 3342 cas 1 : LRA = 10 LU', Math.abs(m.LRA - 10) < 1, m.LRA.toFixed(2));
}
{
  // Tech 3342 cas 2 : -20 puis -15 dBFS -> LRA = 5 LU
  const fs = 48000, m = new E.Loudness(fs), A = d => Math.pow(10, d / 20);
  for (const d of [-20, -15]) { const p = sine(fs, 20, 1000, A(d)); feed(m, p, p); }
  ok('Tech 3342 cas 2 : LRA = 5 LU', Math.abs(m.LRA - 5) < 1, m.LRA.toFixed(2));
}

// 5. True peak : sinus à fs/4 déphasé de 45° -> échantillons à 0.707, crête vraie à 1.0
{
  const fs = 48000, m = new E.Loudness(fs), s = sine(fs, 1, fs / 4, 1, Math.PI / 4), z = new Float32Array(s.length);
  feed(m, s, z);
  const tp = 20 * Math.log10(m.tpL.max), sp = 20 * Math.log10(m.tpL.smax);
  ok('crête échantillon = -3.01 dBFS', Math.abs(sp + 3.01) < 0.01, sp.toFixed(2));
  ok('true peak ≈ 0 dBTP', Math.abs(tp) < 0.2, tp.toFixed(2));
}
{
  // Tech 3341 cas 15-19 : sinus 0.5 dBFS sous la pleine échelle à fs/4 et fs/6 avec phases diverses
  const fs = 48000;
  for (const [f, ph] of [[fs / 4, 0], [fs / 4, Math.PI / 4], [fs / 6, Math.PI / 3], [fs / 8, Math.PI / 8], [1000, 0.3]]) {
    const m = new E.Loudness(fs), s = sine(fs, 1, f, Math.pow(10, -0.5 / 20), ph), z = new Float32Array(s.length);
    feed(m, s, z);
    const tp = 20 * Math.log10(m.tpL.max);
    ok(`true peak ${Math.round(f)} Hz φ=${ph.toFixed(2)} ≈ -0.5`, Math.abs(tp + 0.5) < 0.3, tp.toFixed(2));
  }
}

// 6. Corrélation
{
  const fs = 48000, s = sine(fs, 2, 440, .5), inv = s.map(v => -v), c1 = new E.Correlation(fs), c2 = new E.Correlation(fs);
  feed(c1, s, s); feed(c2, s, inv);
  ok('corrélation mono = +1', Math.abs(c1.value - 1) < 1e-6, c1.value.toFixed(4));
  ok('corrélation opposition = -1', Math.abs(c2.value + 1) < 1e-6, c2.value.toFixed(4));
}

// 7. Signal de test : position mesurée de chaque source
{
  const fs = 48000, N = 8192, sp = new E.StereoSpectrum(N, fs), t = E.testSignal(fs, 1);
  sp.compute(t.L.subarray(0, N), t.R.subarray(0, N));
  const at = f => { const k = Math.round(f / sp.df); return E.panOf(Math.hypot(sp.Lr[k], sp.Li[k]), Math.hypot(sp.Rr[k], sp.Ri[k])); };
  ok('80 Hz au centre', Math.abs(at(80)) < 0.05, at(80).toFixed(3));
  ok('660 Hz à gauche', at(660) < -0.95, at(660).toFixed(3));
  ok('2,5 kHz à 40 % droite', Math.abs(at(2500) - 0.4) < 0.05, at(2500).toFixed(3));
  const k = Math.round(6000 / sp.df), c = (sp.Lr[k] * sp.Rr[k] + sp.Li[k] * sp.Ri[k]) / (Math.hypot(sp.Lr[k], sp.Li[k]) * Math.hypot(sp.Rr[k], sp.Ri[k]));
  ok('6 kHz en opposition de phase', c < -0.95, c.toFixed(3));
}

// 8. Performance : une trame d'analyse
{
  const fs = 48000, N = 16384, sp = new E.StereoSpectrum(N, fs), t = E.testSignal(fs, 1);
  const t0 = process.hrtime.bigint();
  for (let i = 0; i < 100; i++) sp.compute(t.L.subarray(0, N), t.R.subarray(0, N));
  console.log('FFT 16384 stéréo :', (Number(process.hrtime.bigint() - t0) / 1e8).toFixed(2), 'ms');
  const m = new E.Loudness(fs), t1 = process.hrtime.bigint();
  feed(m, t.L, t.R);
  console.log('Loudness + true peak, 1 s de stéréo 48 kHz :', (Number(process.hrtime.bigint() - t1) / 1e6).toFixed(1), 'ms');
}
console.log(fails ? `\n${fails} échec(s)` : '\nTous les tests passent');
process.exit(fails ? 1 : 0);
