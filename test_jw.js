#!/usr/bin/env node
/* 選字分段：送り假名要跟漢字同一詞；「んでいます」不可單獨成詞。 */
'use strict';
const fs = require('fs');
const assert = require('assert');
const vm = require('vm');
const path = require('path');
const app = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
const start = app.indexOf('const JW_SKIP =');
const end = app.indexOf('function jaHTML');
if(start < 0 || end < 0) throw new Error('cannot extract tokenizer from app.js');
function esc(s){ return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
vm.runInNewContext(esc.toString() + ';\n' + app.slice(start, end), global);

function dec(s){ return s.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'); }
function tokens(html){
  const out = [];
  const re = /class="jw" data-ja="([^"]*)" data-kana="([^"]*)"/g;
  let m;
  while((m = re.exec(html))) out.push({ja: dec(m[1]), kana: dec(m[2])});
  return out;
}
function has(toks, ja, kana){ return toks.some(t => t.ja === ja && (kana == null || t.kana === kana)); }
function jas(toks){ return toks.map(t => t.ja); }

let n = 0, fail = 0;
function t(name, fn){
  n++;
  try{ fn(); console.log('ok', name); }
  catch(e){ fail++; console.error('FAIL', name, '\n ', e.message); }
}

const bug = '【祖母《そぼ》】は田舎《いなか》に住《す》んでいます。';
t('L11 19-1 祖母・田舎・住んで', () => {
  const toks = tokens(furiTapHTML(bug));
  assert.ok(has(toks, '祖母', 'そぼ'), jas(toks));
  assert.ok(has(toks, '田舎', 'いなか'), jas(toks));
  assert.ok(has(toks, '住んで', 'すんで'), jas(toks));
  assert.ok(!has(toks, 'んでいます'), 'should not offer んでいます: ' + jas(toks));
  assert.ok(!has(toks, '住'), 'okurigana should attach: ' + jas(toks));
  assert.ok(!has(toks, 'います'), jas(toks));
  assert.deepStrictEqual(jas(toks), ['祖母','田舎','住んで']);
});

t('同一句沒有振り仮名時也要切成 住んで', () => {
  const toks = tokens(plainTapHTML('祖母は田舎に住んでいます。'));
  assert.ok(has(toks, '祖母'));
  assert.ok(has(toks, '田舎'));
  assert.ok(has(toks, '住んで'));
  assert.ok(!has(toks, 'んでいます'));
  assert.ok(!has(toks, 'います'));
});

t('食べています → 食べて', () => {
  const toks = tokens(furiTapHTML('パンを食べ《たべ》ています。'));
  assert.ok(has(toks, 'パン'));
  assert.ok(has(toks, '食べて', 'たべて'));
  assert.ok(!has(toks, 'ています'));
});

t('行きました → 行き', () => {
  const toks = tokens(furiTapHTML('学校《がっこう》へ行《い》きました。'));
  assert.ok(has(toks, '学校', 'がっこう'));
  assert.ok(has(toks, '行き', 'いき'));
  assert.ok(!has(toks, 'ました'));
});

t('高いです → 高い', () => {
  const toks = tokens(furiTapHTML('これは高《たか》いです。'));
  assert.ok(has(toks, '高い', 'たかい'));
  assert.ok(!has(toks, 'いです'));
});

t('歴史例句', () => {
  const toks = tokens(furiTapHTML('日本《にほん》の歴史《れきし》に興味《きょうみ》がありますか。'));
  assert.ok(has(toks, '日本', 'にほん'));
  assert.ok(has(toks, '歴史', 'れきし'));
  assert.ok(has(toks, '興味', 'きょうみ'));
  assert.ok(!has(toks, 'がありますか'));
});

t('祖父と一緒に釣りに行きました → 釣り／つり、一緒／いっしょ', () => {
  const fu = '【祖父《そふ》】と一緒《いっしょ》に釣《つ》りに行《い》きました。';
  const toks = tokens(furiTapHTML(fu));
  assert.ok(has(toks, '祖父', 'そふ'), jas(toks));
  assert.ok(has(toks, '一緒', 'いっしょ'), jas(toks));
  assert.ok(has(toks, '釣り', 'つり'), jas(toks));
  assert.ok(!has(toks, '釣'), 'should not be bare 釣/つ: ' + jas(toks));
  assert.ok(!has(toks, '釣りに'), jas(toks));
  assert.ok(!has(toks, '一緒に'), jas(toks));
  assert.ok(has(toks, '行き', 'いき') || has(toks, '行く', 'いく'), 'masu-stem or dict: ' + jas(toks));
});

t('同じ文（振り仮名なし）も 釣り と 行き', () => {
  const toks = tokens(plainTapHTML('祖父と一緒に釣りに行きました。'));
  assert.ok(has(toks, '祖父'), jas(toks));
  assert.ok(has(toks, '一緒'), jas(toks));
  assert.ok(has(toks, '釣り'), jas(toks));
  assert.ok(!has(toks, '釣'), jas(toks));
  assert.ok(has(toks, '行き') || has(toks, '行く'), jas(toks));
});

t('行きました：詞庫有 行く 時改用辭書形', () => {
  global.jwLookup = (ja, kana) => (ja === '行く' && (!kana || kana === 'いく')) ? {ja:'行く', kana:'いく', zh:'去'} : null;
  try{
    const toks = tokens(furiTapHTML('学校《がっこう》へ行《い》きました。'));
    assert.ok(has(toks, '行く', 'いく'), jas(toks));
    assert.ok(has(toks, '学校', 'がっこう'), jas(toks));
    assert.ok(!has(toks, '行き'), jas(toks));
  } finally { delete global.jwLookup; }
});

t('釣り 不可因詞庫有 釣る 就被改成動詞辭書形', () => {
  global.jwLookup = (ja, kana) => (ja === '釣る' && kana === 'つる') ? {ja:'釣る', kana:'つる'} : null;
  try{
    const toks = tokens(furiTapHTML('釣《つ》りに行《い》きました。'));
    assert.ok(has(toks, '釣り', 'つり'), jas(toks));
    assert.ok(!has(toks, '釣る'), jas(toks));
  } finally { delete global.jwLookup; }
});

t('会いました → 会い（い＋ました，不是 いました）', () => {
  const toks = tokens(furiTapHTML('林《はやし》さんに会《あ》いました。'));
  assert.ok(has(toks, '会い', 'あい') || has(toks, '会う', 'あう'), jas(toks));
  assert.ok(has(toks, '林さん', 'はやしさん') || has(toks, '林', 'はやし'), jas(toks));
});

t('売店にいます：に 是助詞，不要黏在 売店 上', () => {
  const toks = tokens(furiTapHTML('売店《ばいてん》にいます。'));
  assert.ok(has(toks, '売店', 'ばいてん'), jas(toks));
  assert.ok(!has(toks, '売店に'), jas(toks));
  assert.ok(!has(toks, '売店にい'), jas(toks));
});

t('ください、かかります 不要被助詞切碎', () => {
  const a = tokens(furiTapHTML('新橋《しんばし》で【乗《の》り換《か》えて】ください。'));
  assert.ok(has(a, 'ください'), jas(a));
  assert.ok(!has(a, 'くだ'), jas(a));
  const b = tokens(furiTapHTML('【時間《じかん》がかかります】か。'));
  assert.ok(has(b, '時間', 'じかん'), jas(b));
  assert.ok(has(b, 'かかり') || has(b, 'かかる') || has(b, 'かかります'), jas(b));
  assert.ok(!has(b, 'り'), jas(b));
});

t('助詞不列入可點的字', () => {
  const toks = tokens(furiTapHTML(bug));
  for(const p of ['は','に','。']) assert.ok(!has(toks, p), p);
});

t('tango-ex 裡不該再出現 んでいます／ています 單獨成詞', () => {
  const src = fs.readFileSync(path.join(__dirname, 'tango-ex.js'), 'utf8');
  const re = /furi:'([^']*)'/g;
  const bad = [];
  let m, count = 0;
  while((m = re.exec(src))){
    count++;
    const toks = tokens(furiTapHTML(m[1]));
    const hit = toks.filter(t => /^(んで|て|で)?います$/.test(t.ja) || t.ja === 'んでいます' || t.ja === 'ています');
    if(hit.length) bad.push(m[1] + ' → ' + hit.map(t=>t.ja).join(','));
  }
  assert.ok(count > 100, 'expected many furi strings, got ' + count);
  assert.deepStrictEqual(bad, []);
});

t('app.js 要先按＋字才選字', () => {
  assert.ok(app.includes('data-act="jwpick"'));
  assert.ok(app.includes('＋字'));
  assert.ok(app.includes('按「＋字」') || app.includes('再點例句裡的單字可單獨加入'));
  assert.ok(app.includes("if(!JW_PICK || JW_PICK !== key) return;"));
});

const hitStart = app.indexOf('function myStrip');
const hitEnd = app.indexOf('function jwPaintMine');
if(hitStart < 0 || hitEnd < 0) throw new Error('cannot extract jwMineHit');
vm.runInNewContext(app.slice(hitStart, hitEnd), global);

t('已加入的字可用日文＋假名對到，句中要顯示標籤相關程式', () => {
  assert.ok(app.includes('function jwPaintMine'));
  assert.ok(app.includes('jwtag'));
  assert.ok(app.includes('jw-mine'));
  assert.ok(app.includes('只加這一句為出處'));
  assert.ok(app.includes('data-act="jwgo"') || app.includes("data-act=\"jwgo\"") || app.includes("act==='jwgo'"));
  assert.ok(app.includes('<b>⭐</b> 已在我的單語'));
  assert.ok(app.includes('.jwtag'));
  assert.ok(/cpyClean[\s\S]*jwtag/.test(app) || app.includes('.stag,.jwtag') || app.includes('.jwtag'));
});

t('jwMineHit：釣り／つり 用日文＋假名對到', () => {
  const items = { a:{ja:'釣り', kana:'つり', zh:'釣魚', src:{'t11e:59':{t:1,u:1,on:1}}} };
  assert.strictEqual(jwMineHit('釣り','つり','t11e:59', items), 'a');
  assert.strictEqual(jwMineHit('釣り','つり','', items), 'a');
  assert.strictEqual(jwMineHit('祖父','そふ','t11e:59', items), null);
});

t('jwMineHit：這一句已是出處時，行き／行く 也能對到', () => {
  const items = { b:{ja:'行き', kana:'いき', zh:'去', src:{'t11e:59':{t:1,u:1,on:1}}} };
  assert.strictEqual(jwMineHit('行く','いく','t11e:59', items), 'b');
  assert.strictEqual(jwMineHit('行く','いく','t11e:1', items), null);
});

t('jwMineHit：出處已關閉（on:0）不對', () => {
  const items = { c:{ja:'釣り', kana:'つり', src:{'t11e:59':{t:1,u:1,on:0}}} };
  assert.strictEqual(jwMineHit('釣り','つり','t11e:59', items), 'c'); // still matches by ja+kana
  const items2 = { c:{ja:'行って', kana:'いって', src:{'t11e:59':{t:1,u:1,on:0}}} };
  assert.strictEqual(jwMineHit('行く','いく','t11e:59', items2), null);
});

t('もらいました → 辭書形 もらう，助詞不可點', () => {
  const a = tokens(furiTapHTML('【姉《あね》】に洋服《ようふく》をもらいました。'));
  const b = tokens(plainTapHTML('姉に洋服をもらいました。'));
  for(const toks of [a, b]){
    assert.ok(has(toks, 'もらう', 'もらう') || has(toks, 'もらう'), jas(toks));
    assert.ok(has(toks, '姉') || has(toks, '姉', 'あね'), jas(toks));
    assert.ok(has(toks, '洋服') || has(toks, '洋服', 'ようふく'), jas(toks));
    assert.ok(!has(toks, 'ら'), 'should not offer ら: ' + jas(toks));
    assert.ok(!has(toks, 'もらいました'), 'dict form expected, got ' + jas(toks));
    for(const p of ['に','を','は','が','も']) assert.ok(!has(toks, p), p);
  }
});

t('あげました・くれました・します・できます・わかりました・あります・います', () => {
  assert.ok(has(tokens(plainTapHTML('友達にあげました。')), 'あげる'));
  assert.ok(has(tokens(plainTapHTML('母がくれました。')), 'くれる'));
  assert.ok(has(tokens(furiTapHTML('勉強《べんきょう》をします。')), 'する'));
  assert.ok(has(tokens(plainTapHTML('日本語ができます。')), 'できる'));
  const w = tokens(plainTapHTML('よくわかりました。'));
  assert.ok(has(w, 'わかる'), jas(w));
  assert.ok(has(w, 'よく'), jas(w));
  assert.ok(has(tokens(furiTapHTML('本《ほん》があります。')), 'ある'));
  const iru = tokens(plainTapHTML('あそこにいます。'));
  assert.ok(has(iru, 'いる'), jas(iru));
  assert.ok(!has(iru, 'います'), jas(iru));
});

t('住んでいます 的 います 是補助動詞，不要單獨成詞', () => {
  const toks = tokens(furiTapHTML('【祖母《そぼ》】は田舎《いなか》に住《す》んでいます。'));
  assert.ok(has(toks, '住んで', 'すんで') || has(toks, '住む'), jas(toks));
  assert.ok(!has(toks, 'いる') && !has(toks, 'います') && !has(toks, 'んでいます'), jas(toks));
});

t('YouTube 行きたい／みたい／いたい：たい 和 い 不可單獨成詞', () => {
  const a = tokens(furiTapHTML('どこか遠《とお》くへ行《い》き【たい】'));
  assert.ok(!has(a, 'たい'), jas(a));
  assert.ok(!has(a, 'い'), jas(a));
  assert.ok(has(a, '行き') || has(a, '行く') || has(a, '行きたい'), jas(a));
  const b = tokens(furiTapHTML('知《し》らない街《まち》を歩《ある》いて【みたい】'));
  assert.ok(!has(b, 'たい') && !has(b, 'みたい') && !has(b, 'い'), jas(b));
  const c = tokens(furiTapHTML('知《し》らない海《うみ》を眺《なが》めて【いたい】'));
  assert.ok(!has(c, 'たい') && !has(c, 'いたい') && !has(c, 'い'), jas(c));
});


t('いちばん下《した》在【】裡是一個字，不是 いちばん＋下', () => {
  const toks = tokens(furiTapHTML('私《わたし》は家族《かぞく》で【いちばん下《した》】です。'));
  assert.ok(has(toks, 'いちばん下', 'いちばんした'), jas(toks));
  assert.ok(!has(toks, 'いちばん'), 'should not split off いちばん: ' + jas(toks));
  assert.ok(!has(toks, '下') && !has(toks, '下', 'した'), jas(toks));
  const a = tokens(furiTapHTML('本《ほん》は【いちばん下《した》】にあります。'));
  assert.ok(has(a, 'いちばん下', 'いちばんした'), jas(a));
  assert.ok(!has(a, 'いちばん'), jas(a));
  const b = tokens(furiTapHTML('【いちばん下《した》】の弟《おとうと》は五歳《ごさい》です。'));
  assert.ok(has(b, 'いちばん下', 'いちばんした'), jas(b));
  assert.ok(has(b, '弟', 'おとうと'), jas(b));
  assert.ok(!has(b, 'いちばん'), jas(b));
});

t('jwMineHit：いちばん下 不可標到只寫 いちばん 的字，反向也不行', () => {
  const under = { a:{ja:'いちばん下', kana:'いちばんした', zh:'最下面', src:{'t11e:87':{t:1,u:1,on:1}}} };
  assert.strictEqual(jwMineHit('いちばん下','いちばんした','t11e:87', under), 'a');
  assert.strictEqual(jwMineHit('いちばん','いちばん','t11e:87', under), null);
  assert.strictEqual(jwMineHit('いちばん','いちばん','t11e:1', under), null);
  const most = { b:{ja:'いちばん', kana:'いちばん', zh:'最', src:{'t11e:87':{t:1,u:1,on:1}}} };
  assert.strictEqual(jwMineHit('いちばん','いちばん','t11e:87', most), 'b');
  assert.strictEqual(jwMineHit('いちばん下','いちばんした','t11e:87', most), null);
  assert.strictEqual(jwMineHit('いちばん下','いちばんした','', most), null);
});


t('下の弟／上の姉 在【】裡是一個字（の 可以當複合連字）', () => {
  const a = tokens(furiTapHTML('【下《した》の弟《おとうと》】は三歳《さんさい》です。'));
  assert.ok(has(a, '下の弟', 'したのおとうと'), jas(a));
  assert.ok(!has(a, '下') && !has(a, '下', 'した'), 'should not split 下: ' + jas(a));
  assert.ok(!has(a, '弟', 'おとうと'), 'should not split 弟: ' + jas(a));
  const b = tokens(furiTapHTML('【上《うえ》の姉《あね》】は大学生《だいがくせい》です。'));
  assert.ok(has(b, '上の姉', 'うえのあね'), jas(b));
  assert.ok(!has(b, '上') && !has(b, '上', 'うえ'), 'should not split 上: ' + jas(b));
  assert.ok(!has(b, '姉', 'あね'), 'should not split 姉: ' + jas(b));
});

t('【時間《じかん》がかかります】仍要切開（只允許 の 當複合連字，不能連 が）', () => {
  const b = tokens(furiTapHTML('【時間《じかん》がかかります】か。'));
  assert.ok(has(b, '時間', 'じかん') || has(b, '時間'), jas(b));
  assert.ok(!has(b, '時間がかかります'), 'must not glue が: ' + jas(b));
});

t('jwOpen 已知單字也走完整表單（詞性／分類／用途）', () => {
  const app = fs.readFileSync(path.join(__dirname, 'app.js'), 'utf8');
  assert.ok(app.includes('可改假名、中文，或選詞性、分類、用途'));
  assert.ok(app.includes("data-dim=\"pos\"" ) || app.includes("data-dim='pos'") || app.includes('data-dim="pos"'));
  assert.ok(!/if\(info\.known\)\{[\s\S]*jwsadd/.test(app) || !/info\.known\)\{\s*const w = rubyOf/.test(app));
});

if(fail){ console.error('\n' + fail + ' failed / ' + n); process.exit(1); }
console.log('\n' + n + ' passed');
