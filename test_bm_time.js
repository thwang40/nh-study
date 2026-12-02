#!/usr/bin/env node
'use strict';
/* 🏷 時間註記顯示：完整時間戳到秒；只記到分的舊資料不加假的 :00。時區 Asia/Taipei。 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const vm = require('vm');

const app = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
const m = app.match(/function bmTime\(ts\)\{[\s\S]*?\n\}/);
if (!m) throw new Error('cannot extract bmTime from app.js');
const ctx = {};
vm.runInNewContext(m[0], ctx);
const bmTime = ctx.bmTime;

function t(name, fn) { fn(); console.log('ok  ' + name); }

// 2026-12-02 17:38:05.123 in Asia/Taipei = 09:38:05.123Z
const withSec = Date.UTC(2026, 11, 2, 9, 38, 5, 123);
const minOnly = Date.UTC(2026, 11, 2, 9, 38, 0, 0);
const secZeroMs = Date.UTC(2026, 11, 2, 9, 38, 0, 500); // has sub-minute data → show :00
const jan = Date.UTC(2026, 0, 5, 1, 2, 3, 4); // 2026-01-05 09:02:03 Taipei

t('empty / 0 → blank', () => {
  assert.strictEqual(bmTime(0), '');
  assert.strictEqual(bmTime(null), '');
  assert.strictEqual(bmTime(undefined), '');
});
t('full timestamp shows M/D HH:MM:SS (Taipei)', () => {
  assert.strictEqual(bmTime(withSec), '12/2 17:38:05');
});
t('minute-aligned old note stays M/D HH:MM, no fake :00', () => {
  assert.strictEqual(bmTime(minOnly), '12/2 17:38');
  assert.ok(!bmTime(minOnly).includes(':00'));
});
t('seconds are 00 but ms present → still show :00 (data has seconds)', () => {
  assert.strictEqual(bmTime(secZeroMs), '12/2 17:38:00');
});
t('single-digit month/day, hours padded', () => {
  assert.strictEqual(bmTime(jan), '1/5 09:02:03');
});
t('new Date.now()-style values show seconds', () => {
  const now = Date.UTC(2026, 11, 2, 9, 38, 41, 7);
  assert.strictEqual(bmTime(now), '12/2 17:38:41');
});
console.log('6 tests passed');
