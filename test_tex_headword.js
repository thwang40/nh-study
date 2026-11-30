#!/usr/bin/env node
/* 單語例句必須真的用到該詞：いちばん（下）的例句要有「いちばん下」，不能只用「いちばん」。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ctx = { console };
ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'tango.js'), 'utf8'), ctx);
vm.runInNewContext(fs.readFileSync(path.join(__dirname, 'tango-ex.js'), 'utf8'), ctx);
const B = ctx.BOOK || ctx.window.BOOK;
const T = B.tango[11].lines.find(w => w.no === 30);
assert.ok(T && T.ja === 'いちばん（下）', T);
const ex = (B.tangoEx[11] || []).filter(x => x.w === 30);
assert.strictEqual(ex.length, 3);
ex.forEach(x => {
  assert.ok(x.ja.includes('いちばん下'), 'sentence must contain いちばん下: ' + x.ja);
  assert.ok(x.kana.includes('いちばんした'), x.kana);
  assert.ok(x.furi.includes('【いちばん下《した》】'), '【】 should wrap the whole word: ' + x.furi);
  assert.ok(!/【いちばん】/.test(x.furi), x.furi);
});
assert.strictEqual(ex[1].au, 'audio/t11e_88b');
assert.strictEqual(ex[2].au, 'audio/t11e_89b');
assert.ok(!ex[0].au, 'ex1 text unchanged, keep original audio');

/* 全庫檢查：像 いちばん（下）這種「兩邊都是實詞、中間沒有助詞」的複合詞，
   例句必須出現去掉括號後的完整形（いちばん下）。模式槽（（火を）つける、（一）番目）不在此限。 */
function isLexicalCompound(ja){
  /* いちばん（下）、〜（前）這類「實詞＋方位／位置」複合詞：例句必須出現完整形。
     （火を）つける、（一）番目、下（の弟）、ずっと（にぎやか）是模式槽，不在此限。 */
  const m = String(ja||'').match(/^(.+)（([^）]+)）$/);
  if(!m) return false;
  return /^(上|下|中|前|後|左|右|内|外)$/.test(m[2]);
}
let nCheck = 0, bad = [];
for(const [lesson, words] of Object.entries(B.tango || {})){
  const items = B.tangoEx[lesson] || [];
  for(const w of words.lines || []){
    if(!isLexicalCompound(w.ja)) continue;
    const full = w.ja.replace(/[（）()]/g, '');
    const fullK = (w.kana || '').replace(/[（）()]/g, '');
    const exs = items.filter(x => x.w === w.no);
    for(const x of exs){
      nCheck++;
      if(!(x.ja.includes(full) || (fullK && x.kana.includes(fullK)))){
        bad.push(`L${lesson} #${w.no} ${w.ja} ex${x.ex}: ${x.ja}`);
      }
    }
  }
}
if(bad.length){
  console.error('lexical compounds missing full form:\n  ' + bad.join('\n  '));
  process.exit(1);
}
console.log('ok  いちばん（下） 3 sentences use the full word, new audio ids, 【】 wraps いちばん下');
console.log('ok  lexical-compound audit:', nCheck, 'examples, 0 missing full form');
