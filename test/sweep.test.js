'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const m = require('../model.js');

const rows = m.runSweep(m.BASE.food);
const byName = Object.fromEntries(rows.map(r => [r.def.name, r]));
const pct = x => Math.round(x * 100) + '%';

test('the sweep is deterministic and every measure is a fraction', () => {
  const again = m.runSweep(m.BASE.food);
  assert.equal(rows.length, 9);
  rows.forEach((r, k) => {
    for (const key of ['share', 'shareK', 'dead', 'consol']) {
      assert.equal(r[key], again[k][key]);
      assert.ok(r[key] >= 0 && r[key] <= 1, `${r.def.name} ${key} = ${r[key]}`);
    }
  });
});

test('every sucrose row has the same expected payout, so the rows differ only in risk', () => {
  for (const r of rows.filter(r => r.def.kind === 'sugar')) {
    const c = { ...m.BASE, ...r.def.c };
    assert.equal(c.sp * c.sm, 0.5);
  }
});

test('shock costs every schedule some of its share against food', () => {
  for (const r of rows) assert.ok(r.shareK < r.share, r.def.name);
});

test('at equal expected payout, longer odds consolidate more and survive a dead machine longer', () => {
  const sure = byName['Sure thing'], flip = byName['Coin flip'], long = byName['Long shot'];
  assert.ok(sure.consol < 0.05);
  assert.ok(sure.consol < flip.consol && flip.consol < long.consol);
  assert.ok(sure.dead < flip.dead && flip.dead < long.dead);
  assert.ok(sure.shareK < flip.shareK && flip.shareK < long.shareK);
});

// Under shock the opto rows do not reliably win: with 480 flies per row they win one of three.
test('each opto schedule outlasts the sucrose schedule with the same odds and size', () => {
  const pairs = [['Sure thing', 'Opto, every pull'], ['Coin flip', 'Opto coin flip'], ['Long shot', 'Opto long shot']];
  for (const [sugar, opto] of pairs) {
    assert.ok(byName[opto].dead > byName[sugar].dead, `${opto} on a dead machine`);
    assert.ok(byName[opto].consol > byName[sugar].consol, `${opto} consolidation`);
  }
});

test('a 3 s payout delay leaves sugar behind the food cup with nothing consolidated', () => {
  const slow = byName['Coin flip, slow payout'];
  assert.ok(slow.share < 0.5);
  assert.ok(slow.consol < 0.01);
  assert.ok(slow.share < byName['Coin flip'].share);
});

test('the README table is the output of this sweep', () => {
  const readme = fs.readFileSync(path.join(__dirname, '..', 'README.md'), 'utf8');
  const table = readme.split('\n').filter(l => /^\| (Sugar|Opto)\b/.test(l)).map(l => l.split('|').slice(1, -1).map(s => s.trim()));
  assert.equal(table.length, rows.length, 'README should list every schedule in the sweep');
  rows.forEach((r, k) => {
    assert.ok(table[k][0].startsWith(r.def.kind === 'opto' ? 'Opto' : 'Sugar'), `README row ${k + 1} is out of order`);
    assert.deepEqual(table[k].slice(1), [pct(r.share), pct(r.shareK), pct(r.dead), r.consol.toFixed(2)], `README row ${k + 1} (${r.def.name})`);
  });
});
