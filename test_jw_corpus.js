#!/usr/bin/env node
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');
const ROOT = '/workspace/nh-study';

function esc(s){ return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function dec(s){ return s.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&'); }

function loadTokenizer(appSrc) {
  const start = appSrc.indexOf('const JW_SKIP =');
  const end = appSrc.indexOf('function jaHTML');
  if (start < 0 || end < 0) throw new Error('tokenizer not found');
  const ctx = {};
  vm.runInNewContext(esc.toString() + ';\n' + appSrc.slice(start, end), ctx);
  return ctx;
}
function tokens(html) {
  const out = [];
  const re = /class="jw" data-ja="([^"]*)" data-kana="([^"]*)"/g;
  let m;
  while ((m = re.exec(html))) out.push({ ja: dec(m[1]), kana: dec(m[2]) });
  return out;
}

const newTok = loadTokenizer(fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8'));
const sandbox = { console };
sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
for (const f of ['mine-core.js','data.js','tango.js','tango-ex.js','mix.js','vfex.js','mine.js']) {
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f });
}
const B = sandbox.BOOK;
const MineCore = sandbox.MineCore || (sandbox.window && sandbox.window.MineCore) || sandbox.module && sandbox.module.exports;
// mine-core uses factory
let MC = sandbox.MineCore;
if (!MC && typeof sandbox.module !== 'undefined') MC = sandbox.module.exports;
// The IIFE may attach to window or return
if (!MC) {
  // require
  MC = require(path.join(ROOT, 'mine-core.js'));
}

function furiOf(ja, kana) {
  if (ja && kana && MC && MC.furiOf) {
    const fu = MC.furiOf(ja, kana);
    if (fu && fu !== ja) return fu;
  }
  return '';
}

function tokenize(ctx, ln) {
  const fu = ln.furi || furiOf(ln.ja, ln.kana);
  if (fu) return { toks: tokens(ctx.furiTapHTML(fu)), via: 'furi', fu };
  return { toks: tokens(ctx.plainTapHTML(ln.ja || '')), via: 'plain', fu: '' };
}


const OKURI_RE = /^(っ?て|んで|いて|いで|い|しい|き|ぎ|ち|に|び|み|り|べ|え|せ|っ?た|んだ|いた|した|さない|ない)*$/;
function problems(ln, toks, fu) {
  const issues = [];
  const src = fu || ln.furi || '';
  for (const t of toks) {
    if (/^(んでいます|ています|でいます|んでいました|ていました)$/.test(t.ja) ||
        (/^(んで|て|で)?(います|いました|いません)$/.test(t.ja) && t.ja.length >= 3)) {
      issues.push({ type: 'stray-tail', ja: t.ja, kana: t.kana });
    }
    if (/[一-龯]/.test(t.ja) && /[はがをにとのへやも]$/.test(t.ja) && !/(って|んで|いて|いで|て)$/.test(t.ja)) {
      issues.push({ type: 'particle-glued', ja: t.ja, kana: t.kana });
    }
  }
  const re = /([0-9０-９]*[一-龯々〆ヵヶ]+[ぁ-ゖー]*[0-9０-９]*)《([^》]*)》([ぁ-ゖー]+)?/g;
  let m;
  while ((m = re.exec(src))) {
    const kanji = m[1], reading = m[2];
    let okuri = m[3] || '';
    const aux = ['ませんでした','ませんか','ましたか','でしたか','いませんでした','いません','いました','います','ありません','ました','ません','ましょう','ますか','ますが','ます','でした','ですか','ですよ','です','だった','だろう','でしょう','いる','いた'];
    for (const a of aux) {
      if (okuri === a) { okuri = ''; break; }
      if (okuri.endsWith(a) && okuri.length > a.length) { okuri = okuri.slice(0, -a.length); break; }
    }
    if (/^(います|いました|いません)$/.test(m[3] || '') ) okuri = 'い';
    if (/^(たり|たら)/.test(okuri) || (/^[はがをにとのへやもか]/.test(okuri) && !/^(て|で|って|んで|いて|いで)/.test(okuri))) okuri = '';
    else {
      while (okuri.length > 1 && 'はがをにとのへやもか'.includes(okuri.slice(-1)) && !/(って|んで|いて|いで|て)$/.test(okuri)) okuri = okuri.slice(0, -1);
      if (okuri.length === 1 && 'はがをにとのへやもか'.includes(okuri) && !/^(て|で)$/.test(okuri)) okuri = '';
    }
    // さん等は接尾辞として期待
    const rawAfter = m[3] || '';
    let suffix = '';
    const sm = /^(さん|ちゃん|くん|さま)/.exec(rawAfter);
    if (sm) suffix = sm[1];
    if (okuri && !OKURI_RE.test(okuri)) okuri = '';
    const expected = okuri ? kanji + okuri : (suffix ? kanji + suffix : '');
    if (!expected) continue;
    const hasWord = toks.some(t => t.ja === expected || t.ja.startsWith(expected) || (okuri && t.ja === kanji + 'る') || (okuri==='き' && t.ja===kanji.replace(/き$/,'')+'く') || (okuri && t.kana === reading + okuri));
    const hasBare = toks.some(t => t.ja === kanji && (t.kana === reading || t.kana === ''));
    if (hasBare && !hasWord) issues.push({ type: 'split-okuri', ja: kanji, kana: reading, expect: expected, expectKana: reading + (okuri||suffix) });
  }
  return issues;
}

const sents = [];
function add(src, id, ln) {
  if (!ln) return;
  const ja = ln.ja || (Array.isArray(ln) ? ln[0] : '') || '';
  const furi = ln.furi || (Array.isArray(ln) ? ln[0] : '') || '';
  const kana = ln.kana || (Array.isArray(ln) ? ln[1] : '') || '';
  if (!ja && !furi) return;
  // skip scene-only
  if (ln.scene && (!ja || /[（(]/.test(ja) && ja.length < 12)) return;
  sents.push({ src, id, ja: ln.ja || ja, furi: ln.furi || (typeof furi === 'string' && furi.includes('《') ? furi : ''), kana: ln.kana || kana, zh: ln.zh || (Array.isArray(ln) ? ln[2] : '') || '' });
}

// 單語例句
Object.entries(B.tangoEx || {}).forEach(([n, arr]) => {
  (arr || []).forEach((ln, i) => add('例句', `t${n}e:${i} L${n}#${ln.w}-${ln.ex}`, ln));
});

// 本文／會話 dialogues
Object.entries(B.dialogues || {}).forEach(([id, d]) => {
  const kind = (d.src && d.src.kind) || (d.title && /會話|会話/.test(d.title) ? '會話' : '本文');
  (d.lines || []).forEach((ln, i) => add(kind, `${id}:${i} ${d.title||id}`, ln));
});

// 場合 situ
Object.entries(B.situ || {}).forEach(([id, groups]) => {
  (Array.isArray(groups) ? groups : Object.values(groups)).forEach((g, gi) => {
    (g.lines || []).forEach((ln, i) => add('會話(場合)', `${id}/${gi}:${i}`, ln));
  });
});

// 文型 drills
Object.entries(B.drills || {}).forEach(([k, items]) => {
  (items || []).forEach((ln, i) => add('文型', `g${k}:${i}`, ln));
});

// mix
(B.mix || []).forEach((ln, i) => add('綜合聽力', `mx:${i}`, ln));

// vfex / 造句  B.vfx[lesson][n] = [furi, kana, zh]
Object.entries(B.vfx || {}).forEach(([n, map]) => {
  Object.entries(map || {}).forEach(([wi, arr]) => {
    if (!Array.isArray(arr)) return;
    // could be one triple or list of triples
    const triples = (arr.length && typeof arr[0] === 'string') ? [arr] : arr;
    triples.forEach((t, i) => {
      if (!t || !t[0]) return;
      add('造句', `vfx${n}:${wi}${i?'.'+i:''}`, { furi: t[0], ja: t[0].replace(/《[^》]*》/g,'').replace(/【|】/g,''), kana: t[1], zh: t[2] });
    });
  });
});

// 我的單語 examples
Object.entries((B.mine) || {}).forEach(([id, b]) => {
  add('我的單語', `my_${id}`, { ja: b.ja, kana: b.k, furi: b.ja && b.k ? '' : '' });
  (b.ex || []).forEach((e, i) => add('我的單語例句', `mye_${id}_${i}`, e));
});

console.log('sentences', sents.length, 'by src:');
const by = {};
sents.forEach(s => { by[s.src] = (by[s.src]||0)+1; });
console.log(by);

function run(label, ctx) {
  const rows = [];
  for (const ln of sents) {
    const { toks, fu } = tokenize(ctx, ln);
    const iss = problems(ln, toks, fu || ln.furi);
    if (iss.length) rows.push({ ln, toks, iss, fu: fu || ln.furi });
  }
  const counts = {};
  let segs = 0;
  rows.forEach(r => r.iss.forEach(i => { counts[i.type] = (counts[i.type]||0)+1; segs++; }));
  return { rows, counts, segs, sents: rows.length };
}


const after = run('new', newTok);
if (after.segs !== 0) {
  console.error('remaining issues', after.segs, after.counts);
  after.rows.slice(0, 15).forEach(r => {
    r.iss.forEach(i => console.error('['+i.type+']', i.ja, i.expect||'', r.ln.src, r.ln.id, r.ln.ja));
  });
  process.exit(1);
}
console.log('ok  corpus: '+sents.length+' sentences, 0 stray-tail / split-okuri / particle-glued');
