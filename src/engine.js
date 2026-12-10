/* Moteur d'analyse : FFT stéréo, pan par bin, corrélation, loudness BS.1770 / R128, true peak 4x */
var ENG = (function () {
  'use strict';

  /* ---------- FFT complexe radix 2 (en place) ---------- */
  function makeFFT(N) {
    var lv = Math.round(Math.log2(N));
    if ((1 << lv) !== N) throw new Error('taille FFT non puissance de 2');
    var cs = new Float64Array(N / 2), sn = new Float64Array(N / 2), rev = new Uint32Array(N);
    for (var i = 0; i < N / 2; i++) { cs[i] = Math.cos(2 * Math.PI * i / N); sn[i] = Math.sin(2 * Math.PI * i / N); }
    for (i = 0; i < N; i++) { var r = 0, x = i; for (var j = 0; j < lv; j++) { r = (r << 1) | (x & 1); x >>>= 1; } rev[i] = r; }
    return function (re, im) {
      var i, j, t;
      for (i = 0; i < N; i++) { j = rev[i]; if (j > i) { t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (var size = 2; size <= N; size <<= 1) {
        var half = size >> 1, step = N / size;
        for (i = 0; i < N; i += size) {
          for (var a = i, k = 0; a < i + half; a++, k += step) {
            var b = a + half, c = cs[k], s = sn[k];
            var tr = re[b] * c + im[b] * s, ti = im[b] * c - re[b] * s;
            re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          }
        }
      }
    };
  }

  /* ---------- Spectre stéréo : une seule FFT pour L et R (z = L + iR) ---------- */
  function StereoSpectrum(N, fs) {
    this.N = N; this.fs = fs; this.nb = N / 2 + 1; this.df = fs / N;
    this.fft = makeFFT(N);
    this.win = new Float64Array(N);
    var ws = 0;
    for (var n = 0; n < N; n++) { // Blackman-Harris 4 termes
      var p = 2 * Math.PI * n / N;
      this.win[n] = 0.35875 - 0.48829 * Math.cos(p) + 0.14128 * Math.cos(2 * p) - 0.01168 * Math.cos(3 * p);
      ws += this.win[n];
    }
    this.scale = 2 / ws; // un sinus pleine échelle centré sur un bin lit 1.0 (0 dBFS)
    this.re = new Float64Array(N); this.im = new Float64Array(N);
    this.Lr = new Float64Array(this.nb); this.Li = new Float64Array(this.nb);
    this.Rr = new Float64Array(this.nb); this.Ri = new Float64Array(this.nb);
  }
  StereoSpectrum.prototype.compute = function (L, R) {
    var N = this.N, re = this.re, im = this.im, w = this.win, sc = this.scale * 0.5;
    for (var n = 0; n < N; n++) { re[n] = L[n] * w[n]; im[n] = R[n] * w[n]; }
    this.fft(re, im);
    for (var k = 0; k < this.nb; k++) {
      var k2 = (N - k) % N, zr = re[k], zi = im[k], cr = re[k2], ci = -im[k2];
      this.Lr[k] = (zr + cr) * sc; this.Li[k] = (zi + ci) * sc;
      this.Rr[k] = (zi - ci) * sc; this.Ri[k] = -(zr - cr) * sc;
    }
  };
  // position panoramique d'un bin : -1 = gauche, 0 = centre, +1 = droite (loi d'amplitude)
  function panOf(magL, magR) { return Math.atan2(magR, magL) * 4 / Math.PI - 1; }

  /* ---------- Biquad (forme directe II transposée) ---------- */
  function Biquad(c) { this.b0 = c[0]; this.b1 = c[1]; this.b2 = c[2]; this.a1 = c[3]; this.a2 = c[4]; this.z1 = 0; this.z2 = 0; }
  Biquad.prototype.run = function (x) {
    var y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  };
  // Pondération K (BS.1770) recalculée pour toute fréquence d'échantillonnage (formulation De Man)
  function kWeighting(fs) {
    var f0 = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196;
    var K = Math.tan(Math.PI * f0 / fs), Vh = Math.pow(10, G / 20), Vb = Math.pow(Vh, 0.4996667741545416);
    var a0 = 1 + K / Q + K * K;
    var s1 = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0];
    f0 = 38.13547087602444; Q = 0.5003270373238773; K = Math.tan(Math.PI * f0 / fs);
    var d = 1 + K / Q + K * K;
    var s2 = [1, -2, 1, 2 * (K * K - 1) / d, (1 - K / Q + K * K) / d];
    return [s1, s2];
  }

  /* ---------- True peak : suréchantillonnage x4 par sinus cardinal fenêtré ---------- */
  var TP_HALF = 8, TP_TAPS = 16;
  var TP_KER = (function () {
    var ks = [];
    for (var ph = 1; ph < 4; ph++) {
      var f = ph / 4, k = new Float64Array(TP_TAPS), s = 0;
      for (var j = 0; j < TP_TAPS; j++) {
        var t = (j - TP_HALF + 1) - f; // distance entre l'échantillon j et le point interpolé
        var sinc = t === 0 ? 1 : Math.sin(Math.PI * t) / (Math.PI * t);
        var u = t / (TP_HALF + 0.5); // fenêtre de Kaiser approchée par Blackman étirée
        var win = Math.abs(u) >= 1 ? 0 : 0.42 + 0.5 * Math.cos(Math.PI * u) + 0.08 * Math.cos(2 * Math.PI * u);
        k[j] = sinc * win; s += k[j];
      }
      for (j = 0; j < TP_TAPS; j++) k[j] /= s;
      ks.push(k);
    }
    return ks;
  })();
  function TruePeak() { this.buf = new Float64Array(TP_TAPS); this.pos = 0; this.max = 0; this.smax = 0; }
  TruePeak.prototype.push = function (x) {
    var b = this.buf; b[this.pos] = x; this.pos = (this.pos + 1) % TP_TAPS;
    var ax = Math.abs(x); if (ax > this.smax) this.smax = ax;
    if (ax > this.max) this.max = ax;
    // point interpolé entre l'échantillon (TP_HALF-1) et TP_HALF de la fenêtre
    for (var p = 0; p < 3; p++) {
      var k = TP_KER[p], acc = 0;
      for (var j = 0; j < TP_TAPS; j++) acc += b[(this.pos + j) % TP_TAPS] * k[j];
      acc = Math.abs(acc); if (acc > this.max) this.max = acc;
    }
  };

  /* ---------- Loudness : momentané 400 ms, court terme 3 s, intégré à double porte, LRA ---------- */
  function Loudness(fs) {
    this.fs = fs; this.sub = Math.round(fs / 10);
    var k = kWeighting(fs);
    this.fL = [new Biquad(k[0]), new Biquad(k[1])]; this.fR = [new Biquad(k[0]), new Biquad(k[1])];
    this.tpL = new TruePeak(); this.tpR = new TruePeak();
    this.reset();
  }
  Loudness.prototype.reset = function () {
    this.acc = 0; this.cnt = 0; this.subs = []; this.blocks = []; this.st = []; this.nSub = 0;
    this.M = -Infinity; this.S = -Infinity; this.I = -Infinity; this.LRA = 0; this.hist = [];
    if (this.tpL) { this.tpL.max = this.tpR.max = this.tpL.smax = this.tpR.smax = 0; }
  };
  function lufs(z) { return z > 0 ? -0.691 + 10 * Math.log10(z) : -Infinity; }
  Loudness.prototype.push = function (L, R) {
    var n = L.length, fL = this.fL, fR = this.fR;
    for (var i = 0; i < n; i++) {
      var l = fL[1].run(fL[0].run(L[i])), r = fR[1].run(fR[0].run(R[i]));
      this.acc += l * l + r * r;
      this.tpL.push(L[i]); this.tpR.push(R[i]);
      if (++this.cnt === this.sub) { this.subBlock(this.acc / this.sub); this.acc = 0; this.cnt = 0; }
    }
  };
  Loudness.prototype.subBlock = function (z) {
    var s = this.subs; s.push(z); if (s.length > 30) s.shift();
    this.nSub++;
    if (s.length >= 4) {
      var m = (s[s.length - 1] + s[s.length - 2] + s[s.length - 3] + s[s.length - 4]) / 4;
      this.M = lufs(m);
      if (this.M > -70) this.blocks.push(m); // porte absolue
      this.integrate();
    }
    if (s.length === 30) {
      var t = 0; for (var i = 0; i < 30; i++) t += s[i];
      t /= 30; this.S = lufs(t);
      if (this.nSub % 10 === 0) { this.st.push(t); this.range(); } // blocs LRA toutes les secondes
    } else this.S = -Infinity;
    this.hist.push([this.M, this.S]); if (this.hist.length > 600) this.hist.shift();
  };
  Loudness.prototype.integrate = function () {
    var b = this.blocks, n = b.length; if (!n) { this.I = -Infinity; return; }
    var t = 0, i; for (i = 0; i < n; i++) t += b[i];
    var gate = lufs(t / n) - 10, zg = Math.pow(10, (gate + 0.691) / 10), s = 0, c = 0;
    for (i = 0; i < n; i++) if (b[i] > zg) { s += b[i]; c++; }
    this.I = c ? lufs(s / c) : -Infinity;
  };
  Loudness.prototype.range = function () {
    var v = [], i, s = 0;
    for (i = 0; i < this.st.length; i++) if (lufs(this.st[i]) > -70) { v.push(this.st[i]); s += this.st[i]; }
    if (v.length < 2) { this.LRA = 0; return; }
    var gate = lufs(s / v.length) - 20, w = [];
    for (i = 0; i < v.length; i++) { var x = lufs(v[i]); if (x > gate) w.push(x); }
    if (w.length < 2) { this.LRA = 0; return; }
    w.sort(function (a, b) { return a - b; });
    var q = function (p) { var r = p * (w.length - 1), lo = Math.floor(r); return w[lo] + (w[Math.min(lo + 1, w.length - 1)] - w[lo]) * (r - lo); };
    this.LRA = q(0.95) - q(0.10);
  };

  /* ---------- Corrélation et balance globales (lissage ~300 ms) ---------- */
  function Correlation(fs) { this.fs = fs; this.lr = 0; this.ll = 0; this.rr = 0; this.value = 1; this.balance = 0; }
  Correlation.prototype.push = function (L, R) {
    var a = Math.exp(-L.length / (0.3 * this.fs)), lr = 0, ll = 0, rr = 0;
    for (var i = 0; i < L.length; i++) { lr += L[i] * R[i]; ll += L[i] * L[i]; rr += R[i] * R[i]; }
    this.lr = this.lr * a + lr; this.ll = this.ll * a + ll; this.rr = this.rr * a + rr;
    var d = Math.sqrt(this.ll * this.rr);
    this.value = d > 1e-12 ? this.lr / d : 1;
    this.balance = (this.ll > 1e-12 && this.rr > 1e-12) ? 10 * Math.log10(this.rr / this.ll) : 0;
  };

  /* ---------- Bandes de tiers d'octave (20 Hz - 20 kHz) ---------- */
  function thirdOctaves() {
    var b = [];
    for (var k = -17; k <= 13; k++) { var fc = 1000 * Math.pow(10, k / 10); b.push({ fc: fc, lo: fc * Math.pow(10, -0.05), hi: fc * Math.pow(10, 0.05) }); }
    return b;
  }

  /* ---------- Signal de test : sources placées à des positions connues ---------- */
  function testSignal(fs, seconds) {
    var n = Math.round(fs * seconds), L = new Float32Array(n), R = new Float32Array(n), seed = 12345;
    var rnd = function () { seed = (seed * 16807) % 2147483647; return seed / 2147483647 * 2 - 1; };
    var pinkGen = function () { // bruit rose, filtre de Paul Kellet
      var b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      return function () {
        var w = rnd();
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.96900 * b2 + w * 0.1538520;
        b3 = 0.86650 * b3 + w * 0.3104856; b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
        var o = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926; return o;
      };
    };
    var pc = pinkGen(), pl = pinkGen(), pr = pinkGen();
    var g = function (db) { return Math.pow(10, db / 20); };
    var pan = function (p) { var t = (p + 1) * Math.PI / 4; return [Math.cos(t), Math.sin(t)]; };
    var p25 = pan(0.4), TAU = 2 * Math.PI, gc = g(-26), gw = g(-31);
    for (var i = 0; i < n; i++) {
      var t = i / fs, nc = pc() * gc; // bruit rose centré + ambiance décorrélée (bruits L et R indépendants)
      var c80 = g(-18) * Math.sin(TAU * 80 * t);
      var l660 = g(-22) * Math.sin(TAU * 660 * t);
      var s25 = g(-24) * Math.sin(TAU * 2500 * t);
      var sw = pan(Math.sin(TAU * 0.15 * t)), s12 = g(-24) * Math.sin(TAU * 1200 * t);
      var ph = g(-30) * Math.sin(TAU * 6000 * t);
      L[i] = nc + pl() * gw + c80 + l660 + s25 * p25[0] + s12 * sw[0] + ph;
      R[i] = nc + pr() * gw + c80 + s25 * p25[1] + s12 * sw[1] - ph;
    }
    return { L: L, R: R };
  }

  return { makeFFT: makeFFT, StereoSpectrum: StereoSpectrum, panOf: panOf, kWeighting: kWeighting, Biquad: Biquad,
    TruePeak: TruePeak, Loudness: Loudness, lufs: lufs, Correlation: Correlation, thirdOctaves: thirdOctaves, testSignal: testSignal };
})();
if (typeof module !== 'undefined') module.exports = ENG;
