// PAM-1 Bandit: the mushroom-body model and the schedule sweep, with no DOM in it.
// index.html loads this file as a plain script and reads window.PAM1.
// Node loads the same file with require('./model.js'), which is how test/ runs it.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PAM1 = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // ---------------- model ----------------
  const NKC = 400, SPARSE = 20, S = 2;          // value scale: V in [-2, 2]
  const ETA = 0.07, ETA_S = 0.025, THETA = 0.35;
  const RHO_F = 0.006, RHO_S = RHO_F / 25, TAU_DELAY = 2.0;
  const SOFT_T = 0.3, GATE_MID = 0.12, GATE_W = 0.1;
  const NEAR_SHARE = 0.6, SHOCK_TEST = 0.4;

  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function pickCue(r, exclude) {
    const s = new Set();
    while (s.size < SPARSE) { const i = Math.floor(r() * NKC); if (!exclude || !exclude.has(i)) s.add(i); }
    return [...s];
  }

  function newFly(seed) {
    const r = rng(seed);
    const used = new Set();
    const cues = [];
    for (let a = 0; a < 3; a++) { const c = pickCue(r, used); c.forEach(i => used.add(i)); cues.push(c); }
    // near-miss cues share NEAR_SHARE of the arm's win-cue Kenyon cells
    const near = cues.slice(0, 2).map(c => {
      const keep = c.slice(0, Math.round(SPARSE * NEAR_SHARE));
      const extra = pickCue(r, new Set([...used, ...keep])).slice(0, SPARSE - keep.length);
      return keep.concat(extra);
    });
    const f32 = () => new Float32Array(NKC).fill(1);
    return { r, cues, near, fApp: f32(), fAv: f32(), sApp: f32(), sAv: f32(), t: 0 };
  }

  function value(fly, cue) {
    let app = 0, av = 0;
    for (const i of cue) { app += Math.min(fly.fApp[i], fly.sApp[i]); av += Math.min(fly.fAv[i], fly.sAv[i]); }
    return S * (app - av) / cue.length;
  }
  function recover(fly) {
    const { fApp, fAv, sApp, sAv } = fly;
    for (let i = 0; i < NKC; i++) {
      fApp[i] += RHO_F * (1 - fApp[i]); fAv[i] += RHO_F * (1 - fAv[i]);
      sApp[i] += RHO_S * (1 - sApp[i]); sAv[i] += RHO_S * (1 - sAv[i]);
    }
  }
  function learn(fly, cue, dp, dn) {
    const e = ETA, es = ETA_S;
    for (const i of cue) {
      fly.fAv[i] -= e * dp * fly.fAv[i];
      fly.fApp[i] -= e * dn * fly.fApp[i];
      if (dp > THETA) fly.sAv[i] -= es * (dp - THETA) * fly.sAv[i];
      if (dn > THETA) fly.sApp[i] -= es * (dn - THETA) * fly.sApp[i];
      if (fly.fAv[i] < 0) fly.fAv[i] = 0; if (fly.fApp[i] < 0) fly.fApp[i] = 0;
    }
  }

  // cfg: { sp, sm, op, om, nm, delay, K, food, extinct }
  function trial(fly, arm, cfg) {
    const r = fly.r;
    let kind = 'lose', R = 0, D = 0, K = 0, cue = fly.cues[arm], gain = 1;
    if (arm === 2) {
      R = cfg.extinct ? 0 : cfg.food; kind = R > 0 ? 'food' : 'lose';
    } else {
      const p = arm === 0 ? cfg.sp : cfg.op, m = arm === 0 ? cfg.sm : cfg.om;
      K = cfg.K;
      const win = !cfg.extinct && r() < p;
      if (win) { if (arm === 0) R = m; else D = m; kind = arm === 0 ? 'win' : 'opto'; gain = Math.exp(-cfg.delay / TAU_DELAY); }
      else if (r() < cfg.nm) { kind = 'near'; cue = fly.near[arm]; }
    }
    const V = value(fly, cue);
    const felt = R - K;
    // PAM: surprise plus any dopamine no prediction can cancel. PPL1: disappointment.
    // A delayed payout reaches the Kenyon cells after their activity has faded, so it counts for less.
    const dp = (Math.max(0, felt - V) + D) * gain;
    const dn = Math.max(0, V - felt);
    learn(fly, cue, dp, dn);
    recover(fly);
    fly.t++;
    return { arm, kind, dp, dn, V, K };
  }

  function engage(v) { return 1 / (1 + Math.exp(-(v - GATE_MID) / GATE_W)); }
  function choose(fly, arms) {
    const vs = arms.map(a => value(fly, fly.cues[a]));
    const vmax = Math.max(...vs);
    if (fly.r() > engage(vmax)) return { arm: -1, vs };
    const ex = vs.map(v => Math.exp(v / SOFT_T)); const tot = ex.reduce((a, b) => a + b, 0);
    let u = fly.r() * tot; for (let k = 0; k < arms.length; k++) { u -= ex[k]; if (u <= 0) return { arm: arms[k], vs }; }
    return { arm: arms[arms.length - 1], vs };
  }

  // ---------------- sweep ----------------
  const BASE = { sp: 0.5, sm: 1, op: 0.5, om: 1, nm: 0, delay: 0, K: 0, food: 0.35, extinct: false };
  const CONFIGS = [
    { kind: 'sugar', name: 'Sure thing', sub: 'win 100% · pays 0.5', arm: 0, c: { sp: 1, sm: 0.5 } },
    { kind: 'sugar', name: 'Coin flip', sub: 'win 50% · pays 1.0', arm: 0, c: { sp: 0.5, sm: 1 } },
    { kind: 'sugar', name: 'Long shot', sub: 'win 25% · pays 2.0', arm: 0, c: { sp: 0.25, sm: 2 } },
    { kind: 'sugar', name: 'Coin flip + near-misses', sub: '50% · 40% of losses show two-of-three', arm: 0, c: { sp: 0.5, sm: 1, nm: 0.4 } },
    { kind: 'sugar', name: 'Coin flip, slow payout', sub: '50% · sugar lands 3 s after the pull', arm: 0, c: { sp: 0.5, sm: 1, delay: 3 } },
    { kind: 'opto', name: 'Opto, every pull', sub: 'fires 100% · strength 0.5', arm: 1, c: { op: 1, om: 0.5 } },
    { kind: 'opto', name: 'Opto coin flip', sub: 'fires 50% · strength 1.0', arm: 1, c: { op: 0.5, om: 1 } },
    { kind: 'opto', name: 'Opto long shot', sub: 'fires 25% · strength 2.0', arm: 1, c: { op: 0.25, om: 2 } },
    { kind: 'opto', name: 'Opto, every pull, strong', sub: 'fires 100% · strength 1.0', arm: 1, c: { op: 1, om: 1 } },
  ];
  const SEEDS = 32, TRAIN = 300, CHOICE = 120, EXT_LEN = 300;

  function runConfig(cfgDef, seed, food) {
    const fly = newFly(seed);
    const cfg = Object.assign({}, BASE, { food }, cfgDef.c);
    const arm = cfgDef.arm;
    for (let i = 0; i < TRAIN; i++) { trial(fly, arm, cfg); if (i % 3 === 0) trial(fly, 2, cfg); }
    let pulls = 0, onArm = 0;
    for (let i = 0; i < CHOICE; i++) { const c = choose(fly, [arm, 2]); if (c.arm < 0) { recover(fly); continue; } pulls++; if (c.arm === arm) onArm++; trial(fly, c.arm, cfg); }
    const share = pulls ? onArm / pulls : 0;
    const shocked = Object.assign({}, cfg, { K: SHOCK_TEST });
    pulls = 0; onArm = 0;
    for (let i = 0; i < CHOICE; i++) { const c = choose(fly, [arm, 2]); if (c.arm < 0) { recover(fly); continue; } pulls++; if (c.arm === arm) onArm++; trial(fly, c.arm, shocked); }
    const shareK = pulls ? onArm / pulls : 0;
    // extinction: retrain briefly without shock, then the machine stops paying
    for (let i = 0; i < 60; i++) trial(fly, arm, cfg);
    let consol = 0; for (const i of fly.cues[arm]) consol += 1 - fly.sAv[i]; consol /= SPARSE;
    // the machine stops paying; score how often it still pulls over unpaid trials 100–300
    const ext = Object.assign({}, cfg, { extinct: true });
    let late = 0;
    for (let i = 0; i < EXT_LEN; i++) {
      const v = value(fly, fly.cues[arm]);
      const pulled = fly.r() < engage(v);
      if (pulled) trial(fly, arm, ext); else recover(fly);
      if (pulled && i >= 100) late++;
    }
    return { share, shareK, dead: late / (EXT_LEN - 100), consol };
  }

  function runSweep(food) {
    return CONFIGS.map((def, k) => {
      const acc = { share: 0, shareK: 0, dead: 0, consol: 0 };
      for (let s = 0; s < SEEDS; s++) { const o = runConfig(def, 1000 + k * 97 + s * 13, food); for (const key in acc) acc[key] += o[key] / SEEDS; }
      return Object.assign({ def }, acc);
    });
  }

  // The page ranks schedules by this: play under shock, then play on a dead machine.
  const hookScore = row => row.shareK * 0.6 + row.dead * 0.4;

  return {
    NKC, SPARSE, S, ETA, ETA_S, THETA, RHO_F, RHO_S, TAU_DELAY, SOFT_T, GATE_MID, GATE_W,
    NEAR_SHARE, SHOCK_TEST,
    rng, newFly, value, recover, learn, trial, engage, choose,
    BASE, CONFIGS, SEEDS, TRAIN, CHOICE, EXT_LEN, runConfig, runSweep, hookScore,
  };
});
