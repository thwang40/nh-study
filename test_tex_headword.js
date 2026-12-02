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

/* 下（の弟）／上（の姉）：例句必須出現完整「下の弟」「上の姉」，【】包整個詞，且②③用新音檔。 */
function kin(lesson, no, ja, kana, furiWrap, au2, au3){
  const W = B.tango[lesson].lines.find(w => w.no === no);
  assert.ok(W && W.ja === ja, W && W.ja);
  const ex = (B.tangoEx[lesson] || []).filter(x => x.w === no);
  assert.strictEqual(ex.length, 3);
  ex.forEach(x => {
    const full = ja.replace(/[（）()]/g, '');
    const fullK = kana.replace(/[（）()]/g, '');
    assert.ok(x.ja.includes(full), 'must contain ' + full + ': ' + x.ja);
    assert.ok(x.kana.includes(fullK), x.kana);
    assert.ok(x.furi.includes(furiWrap), '【】 should wrap the whole word: ' + x.furi);
  });
  assert.ok(!ex[0].au, 'ex1 text unchanged, keep original audio');
  assert.strictEqual(ex[1].au, au2);
  assert.strictEqual(ex[2].au, au3);
}
kin(11, 31, '下（の弟）', 'した（のおとうと）', '【下《した》の弟《おとうと》】', 'audio/t11e_91b', 'audio/t11e_92b');
kin(11, 32, '上（の姉）', 'うえ（のあね）', '【上《うえ》の姉《あね》】', 'audio/t11e_94b', 'audio/t11e_95b');

/* 全庫檢查：
   - いちばん（下）這類「實詞＋方位」複合詞：例句必須出現完整形。
   - 下（の弟）、上（の姉）這類親屬複合詞：必須出現完整「Xの弟／姉」。
   - 括號用來定出意思的搭配（クーラーを／専門学校に入る／デザイナーになる）：不可用另一個意思。
   模式槽（（一）番目、（見）たい、ずっと（にぎやか）、（ファッション）関係、（横浜に）住む）仍可替換槽位。 */
function isLexicalCompound(ja){
  const m = String(ja||'').match(/^(.+)（([^）]+)）$/);
  if(!m) return false;
  return /^(上|下|中|前|後|左|右|内|外)$/.test(m[2]);
}
function isKinshipCompound(ja){
  return /^(.+)（の(弟|姉|兄|妹)）$/.test(String(ja||''));
}
let nCheck = 0, bad = [];
for(const [lesson, words] of Object.entries(B.tango || {})){
  const items = B.tangoEx[lesson] || [];
  for(const w of words.lines || []){
    if(!isLexicalCompound(w.ja) && !isKinshipCompound(w.ja)) continue;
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
  console.error('compounds missing full form:\n  ' + bad.join('\n  '));
  process.exit(1);
}

/* 括號定出意思：不可用另一個意思的搭配。 */
function findWord(lesson, ja){
  return (B.tango[lesson].lines || []).find(w => w.ja === ja);
}
function exsOf(lesson, ja){
  const w = findWord(lesson, ja);
  assert.ok(w, 'missing word ' + ja);
  return (B.tangoEx[lesson] || []).filter(x => x.w === w.no);
}
const cooler = exsOf(14, '（クーラーを）つける');
cooler.forEach(x => {
  assert.ok(x.ja.includes('クーラー'), 'クーラー card must use クーラー, not another object: ' + x.ja);
  assert.ok(!x.ja.includes('電気をつけ'), x.ja);
});
assert.strictEqual(cooler[1].au, 'audio/t14e_64b');

const hairu = exsOf(11, '（専門学校に）入る');
hairu.forEach(x => {
  assert.ok(!/部屋に入/.test(x.ja), 'enter-school card must not use 部屋に入る: ' + x.ja);
  assert.ok(/大学|専門学校|学校/.test(x.ja), 'should be entering a school: ' + x.ja);
});
assert.strictEqual(hairu[2].au, 'audio/t11e_227b');

const naru = exsOf(11, '（デザイナーに）なる');
naru.forEach(x => {
  assert.ok(!/春にな/.test(x.ja), 'become-a-profession card must not use 春になる: ' + x.ja);
});
assert.ok(naru[2].ja.includes('デザイナー'), naru[2].ja);
assert.strictEqual(naru[2].au, 'audio/t11e_209b');

/* （見）たい、（食べ）にくい、（歩き）やすい、（遠）すぎる：
   括號裡的動詞／形容詞是這個詞的本體，每句都必須出現這個詞（允許語尾變化）。
   （一）番目、（ファッション）関係 等可替換槽位不在此限。 */
function isStemSuffix(ja){
  return /^（.+）(たい|にくい|やすい|すぎる)$/.test(String(ja||''));
}
function hasStemSuffix(sentence, head){
  const m = String(head||'').match(/^（(.+)）(たい|にくい|やすい|すぎる)$/);
  if(!m) return false;
  const stem = m[1], suf = m[2], ja = String(sentence||'');
  if(ja.includes(stem + suf)) return true;
  if(suf === 'たい' && (ja.includes(stem+'たく') || ja.includes(stem+'たかっ') || ja.includes(stem+'たけれ'))) return true;
  if(suf === 'にくい' && (ja.includes(stem+'にくく') || ja.includes(stem+'にくかっ') || ja.includes(stem+'にくけれ'))) return true;
  if(suf === 'やすい' && (ja.includes(stem+'やすく') || ja.includes(stem+'やすかっ') || ja.includes(stem+'やすけれ'))) return true;
  if(suf === 'すぎる' && ja.includes(stem+'すぎ')) return true;
  return false;
}
let nStem = 0, stemBad = [];
for(const [lesson, words] of Object.entries(B.tango || {})){
  const items = B.tangoEx[lesson] || [];
  for(const w of words.lines || []){
    if(!isStemSuffix(w.ja)) continue;
    const exs = items.filter(x => x.w === w.no);
    for(const x of exs){
      nStem++;
      if(!hasStemSuffix(x.ja, w.ja)) stemBad.push(`L${lesson} #${w.no} ${w.ja} ex${x.ex}: ${x.ja}`);
    }
  }
}
if(stemBad.length){
  console.error('stem-suffix examples missing the headword:\n  ' + stemBad.join('\n  '));
  process.exit(1);
}

const mitai = exsOf(11, '（見）たい');
assert.strictEqual(mitai.length, 3);
mitai.forEach(x => {
  assert.ok(x.ja.includes('見たい'), 'must contain 見たい: ' + x.ja);
  assert.ok(x.furi.includes('【見《み》たい】'), '【】 should wrap 見たい: ' + x.furi);
  assert.ok(!/食べたい|休みたい/.test(x.ja), x.ja);
});
assert.ok(!mitai[0].au, 'ex1 text unchanged, keep original audio');
assert.strictEqual(mitai[1].au, 'audio/t11e_202b');
assert.strictEqual(mitai[2].au, 'audio/t11e_203b');

const nikui = exsOf(14, '（食べ）にくい');
assert.strictEqual(nikui[1].au, 'audio/t14e_37b');
assert.strictEqual(nikui[2].au, 'audio/t14e_38b');
const yasui = exsOf(14, '（歩き）やすい');
assert.strictEqual(yasui[1].au, 'audio/t14e_79b');
assert.strictEqual(yasui[2].au, 'audio/t14e_80b');
const sugiru = exsOf(15, '（遠）すぎる');
assert.strictEqual(sugiru[1].au, 'audio/t15e_121b');
assert.strictEqual(sugiru[2].au, 'audio/t15e_122b');

console.log('ok  いちばん（下） 3 sentences use the full word, new audio ids, 【】 wraps いちばん下');
console.log('ok  下（の弟）／上（の姉） exact headword + 【】 wrap + new audio');
console.log('ok  lexical/kinship compound audit:', nCheck, 'examples, 0 missing full form');
console.log('ok  sense-collocation: クーラーをつける, 専門学校に入る, デザイナーになる');
console.log('ok  stem-suffix audit:', nStem, 'examples, 0 missing headword; 見たい／食べにくい／歩きやすい／遠すぎる new audio');
