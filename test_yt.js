#!/usr/bin/env node
'use strict';
// v3.61／v3.63 YouTube 逐句聽力：資料完整性（含詳細解說、聽力造句與音檔）（時間、振り仮名、中文）＋載入順序＋不轉存影音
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
// v3.63 📖 詳細解說＋🗣 聽力造句
const BARE = f => f.replace(/[0-9０-９]*[一-龯々〆ヵヶ]+[ぁ-ゖー]*[0-9０-９]*《[^》]*》/g, '');
Y.videos.forEach(v => {
  t(`${v.id}: every sentence has a detailed explanation`, () => v.items.forEach(it => {
    const x = it.ex; assert.ok(x && x.w.length >= 2 && x.s.length >= 2 && x.m && x.L.length >= 1, it.id);
    x.w.forEach(w => assert.ok(!KJ.test(BARE(w[0])), `${it.id} word without reading: ${w[0]}`));
    x.L.forEach(l => assert.ok(/^\d+-\d+$/.test(l[0]) && +l[0].split('-')[0] >= 1 && +l[0].split('-')[0] <= 18, it.id + ' lesson link ' + l[0]));
  }));
  t(`${v.id}: 3–4 practice sentences each, furigana/kana/zh OK`, () => v.items.forEach((it, i) => {
    assert.ok(it.px && it.px.length >= 3 && it.px.length <= 4, it.id);
    it.px.forEach((p, k) => {
      assert.ok(!KJ.test(BARE(p.furi)), `${it.id}/${k} kanji without reading: ${p.furi}`);
      assert.strictEqual(p.furi.replace(/《[^》]*》/g, '').replace(/[【】]/g, ''), p.ja, `${it.id}/${k}`);
      assert.ok(/【[^】]+】/.test(p.furi), `${it.id}/${k} no 【】 key point`);
      assert.ok(p.kana && !KJ.test(p.kana) && p.zh, `${it.id}/${k}`);
      if(/[嗎？]$/.test(p.zh) && !/[か]。$/.test(p.ja)) assert.fail(`${it.id}/${k} question should end with か。: ${p.ja}`);
      ['', '_s'].forEach(sx => { const f = `${__dirname}/audio/ytx_${v.id}_${i}_${k}${sx}.mp3`; assert.ok(fs.existsSync(f) && fs.statSync(f).size > 3000, 'missing audio ' + f); });
    });
  }));
});
t('practice audio is in the offline download list', () => assert.ok(/add\(`audio\/ytx_\$\{v\.id\}_\$\{i\}_\$\{k\}`\)/.test(app)));
t('offline video panel hides the black frame', () => assert.ok(/ytdock\$\{isOff\(\)\?' off':''\}/.test(app) && /\.ytdock\.off \.ytframe/.test(fs.readFileSync(__dirname + '/style.css', 'utf8'))));
// v3.64 單字拆解的動詞／形容詞變化表
global.window.BOOK.vf = undefined; eval(fs.readFileSync(__dirname + '/vforms.js', 'utf8').replace('typeof window !== \'undefined\' ? window : globalThis', 'window'));
const VFB = window.BOOK.vf, YV = Y.vf || [];
t('verb tables exist; shared verbs point at 單語頁 vf<j> with the same 原形', () => {
  assert.ok(YV.length >= 10);
  YV.forEach((v, n) => {
    if(v.vf != null){ assert.ok(VFB[v.vf] && VFB[v.vf].w === v.w, `ytvf${n} shared ${v.w}`); assert.ok(!v.f); assert.strictEqual(v.m.length, VFB[v.vf].f.length, v.w + ' meanings'); return; }
    assert.ok(!VFB.some(x => x.w === v.w), `${v.w} already in vforms.js — share it instead`);
    assert.ok(v.f.length >= 12 && v.m.length === v.f.length, v.w);
    v.f.forEach((f, k) => {
      assert.ok(!KJ.test(BARE(f[1])), `${v.w} ${f[0]} kanji without reading`);
      assert.strictEqual(f[1].replace(/《[^》]*》/g, ''), f[2]); assert.ok(!KJ.test(f[3]) && v.m[k], `${v.w} ${f[0]}`);
      ['', '_s'].forEach(sx => { const p = `${__dirname}/audio/ytvf${n}_${k}${sx}.mp3`; assert.ok(fs.existsSync(p) && fs.statSync(p).size > 1200, "missing " + p); });
    });
  });
});
t('知る table has 知らない／知っています／知りません with meanings', () => {
  const v = YV.find(x => x.w === '知る'), plain = v.f.map(f => f[2]);
  ['知る','知らない','知ります','知りません','知って','知った','知らなかった','知っている','知っています','知りたい','知れる','知ろう'].forEach(x => assert.ok(plain.includes(x), x));
  const nt = v.note.replace(/《[^》]*》/g, ''); assert.ok(/知っています/.test(nt) && /知りません/.test(nt));
});
t('every verb / い形容詞 in 單字拆解 has a table, and the lyric form is highlighted', () => Y.videos.forEach(vd => vd.items.forEach(it => it.ex.w.forEach(w => {
  if(/^動詞|補助動詞|い形容詞/.test(w[1]) && w[1] !== '同上'){
    const same = it.ex.w.filter(x => x[0] === w[0]); if(same[0] !== w) return;
    assert.ok(w[3] && YV[w[3].v], `${it.id} ${w[0]} has no table`);
    const v = YV[w[3].v], labs = v.f ? v.f.map(f => f[0]) : VFB[v.vf].f.map(f => f[0]);
    assert.ok(labs.some(l => l.startsWith(w[3].hit)), `${it.id} ${w[0]} hit ${w[3].hit}`);
  }
}))));
t('verb-table audio is in the offline download list', () => assert.ok(/add\(`audio\/ytvf\$\{n\}_\$\{k\}`\)/.test(app)));
// v3.66 🧩 完整說法拆解（夢は遥かだ、いつの日か幸せを…）
t('omitted 完整說法 notes are broken down, every example has audio', () => {
  let cnt = 0;
  Y.videos.forEach(v => v.items.forEach((it, i) => it.ex.p.forEach(p => {
    if(/完整說法|省略/.test(p[0] + p[1]) && !/^（沒有助詞）$/.test(p[0])) assert.ok(p[2] && p[2].tb.length >= 3 && p[2].g.length >= 1, `${it.id} ${p[0]} needs a breakdown`);
    if(!p[2]) return;
    p[2].tb.forEach(r => assert.ok(!KJ.test(BARE(r[0])), `${it.id} ${r[0]}`));
    p[2].g.forEach(g => g.s.forEach(x => { cnt++;
      assert.ok(!KJ.test(BARE(x.furi)) && !KJ.test(x.kana) && x.zh, `${it.id} ${x.furi}`);
      assert.strictEqual(x.furi.replace(/《[^》]*》/g, ''), x.ja);
      ['', '_s'].forEach(sx => { const f = `${__dirname}/audio/ytf_${v.id}_${i}_${x.k}${sx}.mp3`; assert.ok(fs.existsSync(f) && fs.statSync(f).size > 1200, 'missing ' + f); });
    }));
  })));
  assert.ok(cnt >= 8);
});
t('夢は遥かだ breakdown has the requested lines', () => {
  const it = Y.videos[0].items[5], F = it.ex.p.find(p => p[2])[2], ja = F.g.flatMap(g => g.s.map(x => x.ja));
  ['夢は遥かです。', '夢は遥かだ。', '夢遥か', '町は静かだ。', '先生は親切だ。', '遥かな夢'].forEach(x => assert.ok(ja.includes(x), x));
});
t('完整說法 audio is in the offline download list', () => assert.ok(/add\(`audio\/ytf_\$\{v\.id\}_\$\{i\}_\$\{k\}`\)/.test(app)));
// v3.67 影片高度拖拉
t('video panel has a drag handle (pointer events, overlay during drag, own storage key)', () => {
  const css = fs.readFileSync(__dirname + '/style.css', 'utf8');
  assert.ok(/class="ytgrip/.test(app) && /role="slider"/.test(app), 'handle markup');
  assert.ok(/\.ytgrip\{[^}]*touch-action:none/.test(css), 'handle must not scroll the page');
  assert.ok(/setPointerCapture/.test(app) && /'pointermove'/.test(app) && /'pointercancel'/.test(app), 'pointer events');
  assert.ok(/className = 'ytcover'/.test(app) && /\.ytcover\{[^}]*position:absolute;inset:0/.test(css), 'overlay over the iframe while dragging');
  assert.ok(/const YTH_KEY = 'nhStudy\.ytH'/.test(app) && !/YTH_KEY = 'bunkaListen/.test(app), 'separate storage key');
  assert.ok(/YTH_MIN = 90/.test(app) && /ythMax = \(\) =>/.test(app), 'min / max bounds');
  assert.ok(/ythReset\(\)/.test(app) && /act === 'ytsize'\)\{[^}]*YTH = 0/.test(app), 'double-tap reset + S/M/L presets clear custom height');
  assert.ok(/const LS_KEY = 'bunkaListen\.v2'/.test(app), 'LS_KEY unchanged');
});

// v3.71 📚 單語（整首歌一個區塊，放在第 12 句下面）
t('vw: 23 words, 3 examples each, furigana, headword 【】 in every example', () => {
  assert.strictEqual(Y.vw.length, 23);
  Y.vw.forEach(w => {
    assert.ok(w.zh && w.furi && w.kana && w.say && w.hw, 'fields ' + w.ja);
    assert.ok(!KJ.test(w.kana) && !KJ.test(w.sayk), 'kana ' + w.ja);
    assert.strictEqual(w.ex.length, 3, w.ja);
    w.ex.forEach(p => {
      assert.ok(p.zh && !KJ.test(p.kana) && !KJ.test(BARE(p.furi)), `${w.ja} ${p.furi}`);
      assert.strictEqual(p.furi.replace(/《[^》]*》/g, '').replace(/[【】]/g, ''), p.ja);
      assert.ok(/【[^】]+】/.test(p.furi), `${w.ja} 沒有【】: ${p.furi}`);
      assert.ok(p.ja.includes(w.hw.replace(/[〜～]/g, '').replace(/[（）]/g, '')) || /〜|～/.test(w.hw), `${w.ja} 沒用到單語本身: ${p.ja}`);
    });
  });
});
t('vw: audio ytw_<影片>_<n>_<k> (+_s) exists for the word and its 3 examples', () => {
  Y.vw.forEach((w, n) => [0, 1, 2, 3].forEach(k => ['', '_s'].forEach(sx => { const f = `${__dirname}/audio/ytw_${Y.videos[0].id}_${n}_${k}${sx}.mp3`; assert.ok(fs.existsSync(f) && fs.statSync(f).size > 1200, 'missing ' + f); })));
});
t('vw: every sentence index in vl is valid and all 23 words are used once as a source', () => {
  const seen = new Set(); Y.videos[0].items.forEach(it => (it.vl || []).forEach(n => { assert.ok(n >= 0 && n < 23); seen.add(n); }));
  assert.strictEqual(seen.size, 23);
});
t('vw: ONE collapsible block after the sentence list, registered + offline + 我的單語 wired', () => {
  assert.ok(/<details class="ytvw"/.test(app) && /📚 單語（\$\{W\.length\}）/.test(app), 'block');
  assert.ok(/\$\{ytVwHTML\(d\)\}/.test(app) && app.indexOf('ytVwHTML(d)}') > app.indexOf("ytPxHTML(d, i)).join('')}</div>"), 'placed after the lines');
  assert.ok(/DLG\[id\] = \{id, l:'yt', ytx:v0, ytw:w/.test(app), 'DLG registered');
  assert.ok(/add\(`audio\/ytw_\$\{v\.id\}_\$\{n\}_\$\{k\}`\)/.test(app), 'offline list');
  assert.ok(/y:\(yt\[xw\]_/.test(app) && /if\(Y\.ytw && \+b === 0\)/.test(app), '我的單語 ref for word + examples');
  assert.ok(!/ytVwHTML\(d, i\)/.test(app), 'not per sentence');
  assert.ok(/const LS_KEY = 'bunkaListen\.v2'/.test(app) && /nh-audio-v9/.test(sw));
});

// v3.72 單語編號
t('vw: each word card shows its number 1–23 before ▶', () => {
  const css = fs.readFileSync(__dirname + '/style.css', 'utf8');
  assert.ok(/<b class="ytwno">\$\{n\+1\}<\/b><button[^>]*ytwpb/.test(app), 'number before ▶');
  assert.ok(/\.ytwno\{[^}]*font-weight:800/.test(css), 'big bold');
});
console.log(n + ' tests passed');
