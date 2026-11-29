#!/usr/bin/env node
'use strict';
// v3.61 YouTube 逐句聽力：資料完整性（時間、振り仮名、中文）＋載入順序＋不轉存影音
const fs = require('fs'); const assert = require('assert');
global.window = {}; eval(fs.readFileSync(__dirname + '/yt-data.js', 'utf8'));
const Y = window.BOOK.youtube, app = fs.readFileSync(__dirname + '/app.js', 'utf8');
const html = fs.readFileSync(__dirname + '/index.html', 'utf8'), sw = fs.readFileSync(__dirname + '/sw.js', 'utf8');
const KJ = /[一-龯々〆ヵヶ]/;
let n = 0; const t = (name, fn) => { fn(); n++; console.log('ok  ' + name); };
t('has videos', () => assert.ok(Y && Array.isArray(Y.videos) && Y.videos.length >= 1));
Y.videos.forEach(v => {
  t(`${v.id}: videoId / title / duration`, () => { assert.ok(/^[\w-]{11}$/.test(v.videoId)); assert.ok(v.title && v.duration > 0 && v.items.length > 0); assert.ok(!KJ.test(v.kana || '')); });
  t(`${v.id}: times increase, no overlap, inside the video`, () => v.items.forEach((it, i) => {
    assert.ok(it.end > it.start, it.id); assert.ok(it.end <= v.duration + 0.5, it.id);
    if(i) assert.ok(it.start >= v.items[i-1].end - 0.01, it.id + ' overlaps previous');
  }));
  t(`${v.id}: every kanji has furigana, furi matches ja`, () => v.items.forEach(it => {
    const bare = it.furi.replace(/[0-9０-９]*[一-龯々〆ヵヶ]+[ぁ-ゖー]*[0-9０-９]*《[^》]*》/g, '');
    assert.ok(!KJ.test(bare), `${it.id} kanji without reading: ${bare}`);
    assert.strictEqual(it.furi.replace(/《[^》]*》/g, '').replace(/[【】]/g, ''), it.ja, it.id);
  }));
  t(`${v.id}: kana line + Chinese`, () => v.items.forEach(it => { assert.ok(it.kana && !KJ.test(it.kana), it.id); assert.ok(it.zh, it.id); }));
  t(`${v.id}: ids unique`, () => assert.strictEqual(new Set(v.items.map(x => x.id)).size, v.items.length));
});
t('yt-data.js loads before app.js', () => assert.ok(html.indexOf('src="yt-data.js"') > 0 && html.indexOf('src="yt-data.js"') < html.indexOf('src="app.js"')));
t('yt-data.js is in the offline shell', () => assert.ok(/'yt-data\.js'/.test(sw)));
t('registerYt runs before myRegister (我的單語 sources resolve)', () => assert.ok(app.indexOf('\nregisterYt();') > 0 && app.indexOf('\nregisterYt();') < app.indexOf('\nmyRegister();')));
t('no re-hosted YouTube audio/video', () => {
  const bad = fs.readdirSync(__dirname + '/audio').filter(f => /^yt_/.test(f));
  assert.deepStrictEqual(bad, []);
  assert.ok(!/googlevideo|\.webm|\.m4a/.test(fs.readFileSync(__dirname + '/yt-data.js', 'utf8')));
});
t('YouTube category sits right after the lesson list (below 第18課)', () => assert.ok(/\.join\(''\) \+ ytSideHTML\(cur\)/.test(app) && /\.join\(''\)\}\$\{ytHomeHTML\(\)\}<\/div>/.test(app)));

const vm = require('vm');
function loadTok(){
  const start = app.indexOf('const JW_SKIP =');
  const end = app.indexOf('function jaHTML');
  function esc(s){ return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  const ctx = {};
  vm.runInNewContext(esc.toString() + ';\n' + app.slice(start, end), ctx);
  return ctx;
}
t('YouTube sentences: たい / い are not standalone words', () => {
  const ctx = loadTok();
  const dec = s => s.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
  const tokens = html => {
    const out = []; const re = /data-ja="([^"]*)"/g; let m;
    while((m = re.exec(html))) out.push(dec(m[1]));
    return out;
  };
  Y.videos.forEach(v => v.items.forEach(it => {
    const jas = tokens(ctx.furiTapHTML(it.furi));
    assert.ok(!jas.includes('たい'), it.id + ' standalone たい: ' + jas.join(','));
    assert.ok(!jas.includes('い'), it.id + ' standalone い: ' + jas.join(','));
  }));
});
console.log(n + ' tests passed');
