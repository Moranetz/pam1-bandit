'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('../model.js');

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} is not within ${eps} of ${b}`);
const mean = (w, idx) => idx.reduce((s, i) => s + w[i], 0) / idx.length;
const snapshot = fly => ({ fApp: [...fly.fApp], fAv: [...fly.fAv], sApp: [...fly.sApp], sAv: [...fly.sAv] });

// ---------- the fly ----------

test('a seed fixes the fly, so two flies with one seed play identical games', () => {
  const a = m.newFly(42), b = m.newFly(42);
  assert.deepEqual(a.cues, b.cues);
  const cfg = { ...m.BASE, nm: 0.4 };
  for (let i = 0; i < 200; i++) assert.deepEqual(m.trial(a, i % 3, cfg), m.trial(b, i % 3, cfg));
});

test('each lever cue lights 5% of the Kenyon cells and no two levers share a cell', () => {
  assert.equal(m.SPARSE / m.NKC, 0.05);
  for (let seed = 0; seed < 25; seed++) {
    const fly = m.newFly(seed);
    assert.equal(fly.cues.length, 3);
    for (const cue of fly.cues) {
      assert.equal(new Set(cue).size, m.SPARSE);
      for (const i of cue) assert.ok(Number.isInteger(i) && i >= 0 && i < m.NKC);
    }
    assert.equal(new Set(fly.cues.flat()).size, 3 * m.SPARSE);
  }
});

test('a near-miss cue shares 60% of its cells with the win cue and none with the other levers', () => {
  for (let seed = 0; seed < 25; seed++) {
    const fly = m.newFly(seed);
    assert.equal(fly.near.length, 2);
    fly.near.forEach((near, arm) => {
      assert.equal(new Set(near).size, m.SPARSE);
      const own = new Set(fly.cues[arm]);
      const others = new Set(fly.cues.filter((_, a) => a !== arm).flat());
      assert.equal(near.filter(i => own.has(i)).length, 12);
      assert.equal(near.filter(i => others.has(i)).length, 0);
    });
  }
});

test('a naive fly values every lever at zero', () => {
  const fly = m.newFly(1);
  for (const cue of fly.cues) assert.equal(m.value(fly, cue), 0);
});

// ---------- the learning rule ----------

test('reward dopamine weakens only the avoid synapses of the active Kenyon cells', () => {
  const fly = m.newFly(3), cue = fly.cues[0], active = new Set(cue);
  m.learn(fly, cue, 0.3, 0);
  for (let i = 0; i < m.NKC; i++) {
    close(fly.fAv[i], active.has(i) ? 1 - m.ETA * 0.3 : 1);
    assert.equal(fly.fApp[i], 1);
    assert.equal(fly.sAv[i], 1);   // 0.3 is under the consolidation threshold
    assert.equal(fly.sApp[i], 1);
  }
  assert.ok(m.value(fly, cue) > 0);
});

test('omission dopamine weakens only the approach synapses of the active Kenyon cells', () => {
  const fly = m.newFly(3), cue = fly.cues[1], active = new Set(cue);
  m.learn(fly, cue, 0, 0.3);
  for (let i = 0; i < m.NKC; i++) {
    close(fly.fApp[i], active.has(i) ? 1 - m.ETA * 0.3 : 1);
    assert.equal(fly.fAv[i], 1);
  }
  assert.ok(m.value(fly, cue) < 0);
});

test('only drive above the threshold writes the consolidated copy, in proportion to the excess', () => {
  const fly = m.newFly(4), cue = fly.cues[0];
  m.learn(fly, cue, m.THETA, m.THETA);
  for (const i of cue) { assert.equal(fly.sAv[i], 1); assert.equal(fly.sApp[i], 1); }
  m.learn(fly, cue, m.THETA + 1, 0);
  for (const i of cue) { close(fly.sAv[i], 1 - m.ETA_S); assert.equal(fly.sApp[i], 1); }
});

test('learning never strengthens a synapse and never drives one below zero', () => {
  const fly = m.newFly(5), cue = fly.cues[0];
  for (let k = 0; k < 400; k++) {
    const before = snapshot(fly);
    m.learn(fly, cue, 40 * (k % 2), 40 * ((k + 1) % 2));
    for (const key of Object.keys(before)) {
      for (let i = 0; i < m.NKC; i++) {
        assert.ok(fly[key][i] <= before[key][i], `${key}[${i}] grew`);
        assert.ok(fly[key][i] >= 0, `${key}[${i}] went negative`);
      }
    }
  }
});

test('synapses drift back toward full strength, the consolidated copy 25 times slower', () => {
  const fly = m.newFly(6);
  fly.fAv.fill(0.5); fly.sAv.fill(0.5); fly.fApp.fill(0.5); fly.sApp.fill(0.5);
  m.recover(fly);
  close(fly.fAv[0], 0.5 + m.RHO_F * 0.5);
  close(fly.sAv[0], 0.5 + m.RHO_S * 0.5);
  close((fly.fApp[0] - 0.5) / (fly.sApp[0] - 0.5), 25, 0.05);
  for (let k = 0; k < 20000; k++) m.recover(fly);
  assert.ok(fly.fAv[0] <= 1 && fly.sAv[0] <= 1);
  close(fly.fAv[0], 1, 1e-4);
});

// ---------- one pull ----------

test('dopamine is the prediction error: PAM = max(0, r - V) and PPL1 = max(0, V - r)', () => {
  const fly = m.newFly(7);
  const pay = { ...m.BASE, sp: 1, sm: 1 }, dead = { ...pay, extinct: true };
  for (let i = 0; i < 300; i++) {
    const cfg = i % 5 === 4 ? dead : pay, r = cfg.extinct ? 0 : 1;
    const expected = m.value(fly, fly.cues[0]);
    const o = m.trial(fly, 0, cfg);
    assert.equal(o.V, expected);
    close(o.dp, Math.max(0, r - o.V));
    close(o.dn, Math.max(0, o.V - r));
    assert.ok(o.dp === 0 || o.dn === 0);
  }
});

test('a sure payout stops surprising the fly: PAM falls as V climbs toward the payout', () => {
  const fly = m.newFly(1), cfg = { ...m.BASE, sp: 1, sm: 0.5 };
  const first = m.trial(fly, 0, cfg);
  let last;
  for (let i = 0; i < 100; i++) last = m.trial(fly, 0, cfg);
  assert.equal(first.dp, 0.5);
  assert.ok(last.dp < 0.05, `PAM still ${last.dp}`);
  assert.ok(last.V > 0.45 && last.V < 0.5, `V settled at ${last.V}`);
  // 0.5 never crosses the consolidation threshold for long, so little is kept
  assert.ok(1 - mean(fly.sAv, fly.cues[0]) < 0.02);
});

test('the opto pulse is dopamine no prediction cancels: PAM never falls below the pulse', () => {
  const fly = m.newFly(1), cfg = { ...m.BASE, op: 1, om: 0.5 };
  for (let i = 0; i < 300; i++) {
    const o = m.trial(fly, 1, cfg);
    assert.equal(o.kind, 'opto');
    assert.ok(o.dp >= 0.5, `pull ${i}: PAM ${o.dp}`);
  }
  // the same schedule in sugar consolidates almost nothing (previous test)
  assert.ok(1 - mean(fly.sAv, fly.cues[1]) > 0.5);
});

test('a late payout teaches less: PAM is scaled by exp(-delay / 2 s)', () => {
  const now = m.trial(m.newFly(8), 0, { ...m.BASE, sp: 1, sm: 1, delay: 0 });
  const late = m.trial(m.newFly(8), 0, { ...m.BASE, sp: 1, sm: 1, delay: 3 });
  assert.equal(now.dp, 1);
  close(late.dp, Math.exp(-3 / m.TAU_DELAY));
});

test('shock on a gamble pull drives PPL1 and makes the lever aversive, and the food cup is never shocked', () => {
  const fly = m.newFly(3), cfg = { ...m.BASE, sp: 1, sm: 0, K: 0.5 };
  const o = m.trial(fly, 0, cfg);
  assert.equal(o.dn, 0.5);
  assert.equal(o.dp, 0);
  for (let i = 0; i < 50; i++) m.trial(fly, 0, cfg);
  assert.ok(m.value(fly, fly.cues[0]) < -0.4);
  const food = m.trial(fly, 2, cfg);
  assert.equal(food.K, 0);
  assert.equal(food.kind, 'food');
  close(food.dp, cfg.food);
});

test('win odds are honoured, and losses turn into near-misses at the set rate', () => {
  const fly = m.newFly(9), cfg = { ...m.BASE, sp: 0.25, sm: 2, nm: 0.4 };
  const n = { win: 0, near: 0, lose: 0 };
  for (let i = 0; i < 8000; i++) n[m.trial(fly, 0, cfg).kind]++;
  close(n.win / 8000, 0.25, 0.02);
  close(n.near / (n.near + n.lose), 0.4, 0.03);
});

test('a near-miss is read through its own cue, so it inherits 60% of the win cue value', () => {
  const fly = m.newFly(10);
  m.learn(fly, fly.cues[0], 1, 0);
  close(m.value(fly, fly.near[0]), 0.6 * m.value(fly, fly.cues[0]), 1e-6);
});

test('a machine that stops paying loses its value, and the other levers are untouched', () => {
  const fly = m.newFly(2), cfg = { ...m.BASE, sp: 1, sm: 1 };
  for (let i = 0; i < 100; i++) m.trial(fly, 0, cfg);
  assert.ok(m.value(fly, fly.cues[0]) > 0.8);
  for (let i = 0; i < 100; i++) {
    const o = m.trial(fly, 0, { ...cfg, extinct: true });
    assert.equal(o.kind, 'lose');
    assert.equal(o.dp, 0);
  }
  assert.ok(Math.abs(m.value(fly, fly.cues[0])) < 0.05);
  assert.equal(m.value(fly, fly.cues[1]), 0);
  assert.equal(m.value(fly, fly.cues[2]), 0);
});

// ---------- choosing ----------

test('a naive fly mostly sits still, and never picks a lever it was not offered', () => {
  let idle = 0, n = 0;
  for (let seed = 0; seed < 200; seed++) {
    const fly = m.newFly(seed);
    for (let i = 0; i < 20; i++) {
      const c = m.choose(fly, [0, 2]);
      assert.ok([-1, 0, 2].includes(c.arm));
      n++; if (c.arm < 0) idle++;
    }
  }
  close(idle / n, 1 - m.engage(0), 0.03);
});

test('after training, the fly picks the lever that pays more', () => {
  let rich = 0, pulls = 0;
  for (let seed = 0; seed < 20; seed++) {
    const fly = m.newFly(seed), cfg = { ...m.BASE, sp: 1, sm: 1, food: 0.35 };
    for (let i = 0; i < 100; i++) { m.trial(fly, 0, cfg); if (i % 3 === 0) m.trial(fly, 2, cfg); }
    for (let i = 0; i < 50; i++) {
      const c = m.choose(fly, [0, 2]);
      if (c.arm < 0) continue;
      pulls++; if (c.arm === 0) rich++;
    }
  }
  assert.ok(pulls > 900, `the trained fly only pulled ${pulls} of 1000 times`);
  assert.ok(rich / pulls > 0.8, `picked the richer lever on ${rich / pulls} of pulls`);
});
