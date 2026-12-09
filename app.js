(function(){
'use strict';
const B = window.BOOK;
const $ = s => document.querySelector(s);
const APP_VER = '3.72';   // 版本號：頂端列、頁尾、有新版本提示都用這個（要和 sw.js、version.json 一致）
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LS_KEY = 'bunkaListen.v2'; // v2：內容改為依使用者課本 PDF 重建，舊進度不沿用
const S = Object.assign({speed:1, engine:'mp3', listenFirst:true, showKana:true, done:{}, quiz:{}, review:{}, unf:{}}, safeParse(localStorage.getItem(LS_KEY)));
/* v3.52 語速：0.7 用預錄 _s；0.85 用 1X 檔＋playbackRate（音高不變）；1 用 1X 檔。選擇記在既有的 S.speed（bunkaListen.v2，不改 key）。 */
const SPEEDS = [0.7, 0.85, 1];
const spdEq = (a, b) => Math.abs((+a) - (+b)) < 0.001;
const spdSlow = () => spdEq(S.speed, 0.7);
const spdRate = () => spdEq(S.speed, 0.85) ? 0.85 : 1;
function spdLabel(sp, chip){ if(spdEq(sp, 1)) return chip ? '1.0x' : '1x'; if(spdEq(sp, 0.85)) return '0.85x'; return '0.7x'; }
function speedSegHTML(kind){
  const attr = kind==='qs' ? 'data-qs' : 'data-act="spd" data-sp';
  return `<div class="seg" role="group" aria-label="速度">${SPEEDS.map(sp => `<button ${attr}="${sp}" class="${spdEq(S.speed, sp)?'on':''}">${spdLabel(sp)}</button>`).join('')}</div>`;
}
function syncSpeedUI(){
  document.querySelectorAll('[data-sp],[data-qs]').forEach(x => x.classList.toggle('on', spdEq(x.dataset.sp||x.dataset.qs, S.speed)));
  const b = document.getElementById('speedBtn'); if(b){ b.textContent = spdLabel(S.speed, true); b.classList.toggle('on', !spdEq(S.speed, 1)); }
}
function safeParse(t){ try{ return JSON.parse(t)||{}; }catch(e){ return {}; } }
// 聽力優先 is always the default. 顯示全文 is now a per-block toggle (blkBtn) that only lasts for the page you are on and is never stored.
// (Older versions saved listenFirst:false in localStorage, which made every page open with the text shown.)
S.listenFirst = true;
function save(){ try{ const o = Object.assign({}, S); delete o.listenFirst; localStorage.setItem(LS_KEY, JSON.stringify(o)); }catch(e){} updateChips(); if(!save._quiet && window.NhSync) window.NhSync.notifyLocalChange(); }
const TIMG_SIZE_KEY = 'nhStudy.tangoImgSize'; // 單語圖示大小；獨立儲存，不寫入 bunkaListen.v2
function loadTangoImgSize(){ try{ const v = localStorage.getItem(TIMG_SIZE_KEY); if(v==='sm'||v==='md'||v==='lg') return v; }catch(e){} return 'md'; }
let tangoImgSize = loadTangoImgSize();
function tangoImgSizeHTML(){
  const lab = {sm:'小', md:'中', lg:'大'};
  return `<span class="timgsz-wrap"><span class="timgsz-lab">圖示</span><div class="seg timgsz" role="group" aria-label="圖示大小">${['sm','md','lg'].map(sz => `<button type="button" data-act="timgsz" data-sz="${sz}" class="${tangoImgSize===sz?'on':''}">${lab[sz]}</button>`).join('')}</div></span>`;
}
function applyTangoImgSize(){
  document.querySelectorAll('.tlist').forEach(el => { el.classList.remove('timg-sm','timg-md','timg-lg'); el.classList.add('timg-'+tangoImgSize); });
  document.querySelectorAll('[data-act="timgsz"]').forEach(b => b.classList.toggle('on', b.dataset.sz===tangoImgSize));
}
function setTangoImgSize(sz){ if(sz!=='sm'&&sz!=='md'&&sz!=='lg') sz='md'; tangoImgSize = sz; try{ localStorage.setItem(TIMG_SIZE_KEY, sz); }catch(e){} applyTangoImgSize(); }

try{ if(JSON.parse(localStorage.getItem(LS_KEY)||'{}').listenFirst !== undefined) save(); }catch(e){}
// v3.1: default speed is 1x; reset once anyone who was left on the old 0.7x setting.
if(S.spd1 !== 1){ S.speed = 1; S.spd1 = 1; try{ save(); }catch(e){} }
// 本文改為「一張卡片＝課本一個說話輪次」(turns v1)：複習清單裡舊的逐句編號換成新卡片編號
if(!S.turns){ try{ const R = {}; Object.entries(S.review).forEach(([k, v]) => { const [id, i] = k.split(':'); const d = B.dialogues.find(x => x.id===id);
    const nk = d && d.remap ? `${id}:${d.remap[+i]}` : k; if(d && d.remap && d.remap[+i]==null) return;
    if(R[nk]){ R[nk].n = (R[nk].n||0) + (v.n||0); R[nk].t = Math.max(R[nk].t||0, v.t||0); } else R[nk] = v; });
  S.review = R; }catch(e){} S.turns = 1; save(); }
if(!S.unf || typeof S.unf!=='object') S.unf = {};
const DLG = {}; B.dialogues.forEach(d => DLG[d.id] = d);
// 逐句聽力練習：同一個人一次說兩句以上的輪次（data: ln.parts）→ 虛擬對話 <id>-s（一句一張卡片，音檔 audio/<id>-s_<k>.mp3）
// 複習 key 是 <id>-s:<index>。先放入舊規則（超過 3 句）已拆過的輪次，再附加新拆的，避免既有編號被往後擠。畫面與全部播放仍依課本輪次順序。
const SPLIT_OLD = new Set([
  "8-T1:0",
  "10-T1:2",
  "11-T2:1",
  "12-T1:8",
  "14-T1:1",
  "14-T1:2",
  "14-T2:2",
  "15-T3:0",
  "16-T3:15",
  "17-T1:0",
  "17-T1:1",
  "17-T1:2",
  "17-T1:3",
  "17-T1:4",
  "17-T1:5",
  "17-T3:10",
  "18-T1:0"
]);
const SPLITD = {};
function pushSplitParts(d, lines, groups, pred){
  d.lines.forEach((ln, ti) => { if(!ln.parts || !ln.parts.length) return; if(!pred(d, ti)) return; const g = {ti, idx:[]};
    ln.parts.forEach((p, j) => { g.idx.push(lines.length); lines.push({s:ln.s, ja:p.ja, kana:p.kana, zh:p.zh, g:p.g||[], v:p.v||[], part:[ti, j], lab:`${lineNo(d, ti).lab}之${j+1}`}); });
    groups.push(g); });
}
B.dialogues.forEach(d => { const lines = [], groups = [];
  pushSplitParts(d, lines, groups, (d, ti) => SPLIT_OLD.has(d.id+':'+ti));
  pushSplitParts(d, lines, groups, (d, ti) => !SPLIT_OLD.has(d.id+':'+ti));
  if(!lines.length) return;
  groups.sort((a,b)=>a.ti-b.ti);
  const v = {id:d.id+'-s', l:d.l, title:d.title, scene:d.scene, sp:d.sp, src:d.src, split:d.id, lines, groups};
  SPLITD[d.id] = v; DLG[v.id] = v; });
// 💬 場合使用：課外情境例句（非課本原文），每個本文 3 個情境 → 虛擬對話 <id>-x（音檔 audio/<id>-x_<k>.mp3，點開才下載）
const SITUD = {};
Object.entries(B.situ || {}).forEach(([did, sits]) => { const d = DLG[did]; if(!d) return;
  const sp = {}, lines = [], groups = [];
  sits.forEach((x, si) => { const g = {si, t:x.t, idx:[]};
    Object.entries(x.sp).forEach(([r, o]) => sp[si+r] = o);
    x.lines.forEach((ln, j) => { g.idx.push(lines.length);
      lines.push({s:si+ln.s, cls:ln.s, ja:ln.ja, kana:ln.kana, zh:ln.zh, g:x.g, v:[], w:x.w, note:x.note, si, lab:`情境${si+1}・第${j+1}句`}); });
    groups.push(g); });
  const v = {id:did+'-x', l:d.l, title:d.title, scene:d.scene, sp, src:d.src, situ:did, lines, groups};
  SITUD[did] = v; DLG[v.id] = v; });
/* 還不熟悉 checkbox: S.unf[key] = timestamp */
function ufHTML(key, scene){ if(scene) return ''; const on = !!S.unf[key];
  return `<label class="ufam" title="加入複習清單（還不熟悉）。這不是「我的單語」；要加到「我的單語」請按 ☆"><input type="checkbox" data-uf="${key}" aria-label="加入複習清單（還不熟悉）"${on?' checked':''}><span class="uflab">複習</span></label>`; }
function revCount(){ return new Set(Object.keys(S.review).concat(Object.keys(S.unf||{}))).size; }
function revKeys(){ const ok = k => { const [id,i] = k.split(':'); return DLG[id] && DLG[id].lines[+i]; };
  return { unf: Object.keys(S.unf).filter(ok).sort((a,b)=>S.unf[b]-S.unf[a]), rev: Object.keys(S.review).filter(ok).sort((a,b)=>S.review[b].t-S.review[a].t) }; }
const LESSON = {}; B.lessons.forEach(l => LESSON[l.n] = l);
// 同文型聽力練習：每個文型一組例句，當成「虛擬對話」放進 DLG，播放／顯示／測驗／複習共用同一套機制
const DRILL = {};
Object.entries(B.drills||{}).forEach(([k, items]) => { const g = B.grammar[k]; if(!g) return;
  const d = {id:'g'+k, l:g.l, drill:k, title:'同文型練習「'+g.p+'」', scene:g.zh,
    sp:{A:{name:'女',voice:'f'}, B:{name:'男',voice:'m'}},
    lines: items.map(it => ({s: it.v[0]==='m'?'B':'A', ja:it.ja, kana:it.kana, zh:it.zh, g:[k], v:[], x:it.x||null, pg:it.pg, tag:it.tag}))};
  DRILL[k] = d; DLG[d.id] = d; });
/* 單語（第10・11・12課）：虛擬對話 t12，音檔 audio/t12_<i>.mp3，複習 key 為 t12:i，可走既有同步 */
function registerTango(){
  Object.entries(B.tango || {}).forEach(([n, T]) => {
    const id = 't' + n;
    const d = {id, l:+n, tango:true, title:'單語', scene:'先聽再看・官方單語表',
      src:{label:'單語', page:(T.pages&&T.pages[0])||null, pages:T.pages||[], book:T.source||'官方單語表'},
      sp:{A:{name:'單語', voice:'f'}}, lines: (T.lines || []).map(x => Object.assign({}, x))};
    DLG[id] = d;
  });
}
registerTango();
function registerTangoEx(){
  Object.entries(B.tangoEx || {}).forEach(([n, items]) => {
    const id = 't' + n + 'e';
    const d = {id, l:+n, tangoEx:true, title:'單語例句', scene:'先聽再看・單語例句',
      src:{label:'單語例句', book:'自編聽力例句（第1～'+n+'課程度）'},
      sp:{A:{name:'例句', voice:'f'}},
      lines: (items || []).map(x => Object.assign({s:'A', kind:'ex'}, x))};
    DLG[id] = d;
  });
}
registerTangoEx();
function registerVf(){
/* 單語頁動詞變化聽力（v3.36）：BOOK.vf（vforms.js）→ 虛擬對話 vf<j>，音檔 audio/vf<j>_<k>.mp3；只在單語頁用，不進複習／測驗 */
(B.vf || []).forEach((v, j) => { DLG['vf'+j] = {id:'vf'+j, l:0, vf:true, vg:v.g, vw:v.w, vk:v.f[0][3], vfu:v.f[0][1], title:v.w+' 動詞變化', scene:'', sp:{A:{name:'動詞變化', voice:'f'}},
  lines: v.f.map(f => ({s:'A', ja:f[2], furi:f[1], kana:f[3], zh:f[0], say:f[2], lab:f[0], g:[], v:[]}))}; });
/* v3.51 🗣 造句：BOOK.vfx（vfex.js）→ DLG vfx<j>，lines 的位置＝變化形編號 k，音檔 audio/vfx<j>_<k>.mp3 */
Object.entries(B.vfx || {}).forEach(([j, m]) => { const v = (B.vf||[])[j]; if(!v) return;
  DLG['vfx'+j] = {id:'vfx'+j, l:0, vfx:true, title:v.w+' 造句', scene:'', sp:{A:{name:'造句', voice:'f'}},
    lines: v.f.map((_, k) => { const x = m[k]; return x ? {s:'A', furi:x[0], ja:x[0].replace(/《[^》]*》|[【】]/g, ''), kana:x[1], zh:x[2], say:x[0].replace(/《[^》]*》|[【】]/g, ''), g:[], v:[]} : {s:'A', ja:'', kana:'', zh:'', g:[], v:[], none:true}; })}; });
}
registerVf();
/* v3.61 YouTube 逐句聽力：BOOK.youtube（yt-data.js）→ 虛擬對話 yt_<影片id>，句子 key yt_<id>:i（複習／我的單語／🏷 都用這個 key）。
   沒有音檔：播放一律走 YouTube 內嵌播放器（本檔最後的 YouTube 區塊）；文字、翻譯離線可用。 */
const YT_LIST = () => ((B.youtube && B.youtube.videos) || []);
function registerYt(){
  /* v3.64 單字拆解的「動詞變化」：BOOK.youtube.vf[n]；單語頁已有的動詞（有 vf 欄位）共用 DLG vf<j>，其他註冊成 ytvf<n>，音檔 audio/ytvf<n>_<k>.mp3 */
  ((B.youtube && B.youtube.vf) || []).forEach((v, n) => { if(!v.f) return;
    DLG['ytvf'+n] = {id:'ytvf'+n, l:0, vf:true, ytvf:true, noHow:!!v.noHow, tts:false, vg:v.g, vw:v.w, vk:v.f[0][3], vfu:v.f[0][1], title:v.w+(v.g==='iA'?' 形容詞變化':' 動詞變化'), scene:'', sp:{A:{name:'變化', voice:'f'}},
      lines: v.f.map((f, k) => ({s:'A', ja:f[2], furi:f[1], kana:f[3], zh:f[0], m:(v.m||[])[k]||'', say:f[2], lab:f[0], g:[], v:[]}))}; });
  /* v3.71 📚 單語：BOOK.youtube.vw[n] → DLG ytw_<影片id>_<n>；lines[0]＝單語本身，lines[1..3]＝造句；音檔 audio/ytw_<影片id>_<n>_<k>.mp3（k=0..3，各有 _s 慢速） */
  const v0 = YT_LIST()[0];
  if(v0) ((B.youtube && B.youtube.vw) || []).forEach((w, n) => { const id = `ytw_${v0.id}_${n}`;
    DLG[id] = {id, l:'yt', ytx:v0, ytw:w, ytSrc:99, tts:false, title:v0.title+' 單語', scene:'', sp:{A:{name:'女', voice:'f'}, B:{name:'男', voice:'m'}},
      lines:[{s:'A', ja:w.ja, furi:w.furi, kana:w.kana, zh:w.zh, say:w.say, g:[], v:[]}].concat(w.ex.map(p => ({s: p.v === 'm' ? 'B' : 'A', ja:p.ja, furi:p.furi, kana:p.kana, zh:p.zh, say:p.ja, g:[], v:[]})))}; });
  YT_LIST().forEach(v => {
    DLG['yt_'+v.id] = {id:'yt_'+v.id, l:'yt', yt:v, tts:false, title:v.title, scene:'', sp:{A:{name:'♪', voice:'f'}},
      lines:(v.items||[]).map(it => ({s:'A', ja:it.ja, furi:it.furi||'', kana:it.kana||'', zh:it.zh||'', note:it.note||'', say:it.ja, st:+it.start, en:+it.end, g:[], v:[]}))};
    /* v3.66 🧩 完整說法拆解的例句：DLG ytf_<影片id>_<句>，lines 的位置＝k，音檔 audio/ytf_<影片id>_<句>_<k>.mp3 */
    (v.items||[]).forEach((it, i) => { const L = []; ((it.ex||{}).p||[]).forEach(p => { if(p[2]) (p[2].g||[]).forEach(g => (g.s||[]).forEach(x => { L[x.k] = {s: x.k % 2 ? 'B' : 'A', ja:x.ja, furi:x.furi, kana:x.kana, zh:x.zh, say:x.ja, g:[], v:[]}; })); });
      if(L.length) DLG[`ytf_${v.id}_${i}`] = {id:`ytf_${v.id}_${i}`, l:'yt', ytf:v, ytSrc:i, tts:false, title:v.title+' 完整說法', scene:'', sp:{A:{name:'女', voice:'f'}, B:{name:'男', voice:'m'}}, lines:L}; });
    /* v3.63 🗣 聽力造句：每句一組 DLG ytx_<影片id>_<句>，音檔 audio/ytx_<影片id>_<句>_<k>.mp3（VOICEVOX，1x＋_s 慢速） */
    (v.items||[]).forEach((it, i) => { if(!(it.px||[]).length) return; const id = `ytx_${v.id}_${i}`;
      DLG[id] = {id, l:'yt', ytx:v, ytSrc:i, tts:false, title:v.title+' 造句', scene:'', sp:{A:{name:'女', voice:'f'}, B:{name:'男', voice:'m'}},
        lines:it.px.map(p => ({s: p.v === 'm' ? 'B' : 'A', ja:p.ja, furi:p.furi||'', kana:p.kana||'', zh:p.zh||'', say:p.ja, g:[], v:[]}))}; });
  });
}
registerYt();
const _scriptP = {};
function loadScript(src){
  if(_scriptP[src]) return _scriptP[src];
  _scriptP[src] = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => { delete _scriptP[src]; reject(new Error('無法載入 '+src)); };
    document.head.appendChild(s);
  });
  return _scriptP[src];
}
async function ensureTangoEx(){
  if(!B.tangoEx) await loadScript('tango-ex.js');
  registerTangoEx();
}
async function ensureVf(){
  if(!B.vf) await loadScript('vforms.js');
  if(!B.vfx) await loadScript('vfex.js');
  if(!window.VRule) await loadScript('vrule.js');
  registerVf();
}
function prefetchExtras(){
  const run = () => { Promise.all([ensureMix(), ensureTangoEx(), ensureVf()]).catch(() => {}); };
  if(window.requestIdleCallback) requestIdleCallback(run, {timeout:1500});
  else setTimeout(run, 200);
}
const vfExR = {};   // 造句顯示狀態（0 隱藏／1 日文＋假名／2 加中文），只存在記憶體
function vfExHTML(vid, k){
  const xid = vid.replace(/^vf/, 'vfx'), d = /^vf\d+$/.test(vid) && DLG[xid], ln = d && d.lines[k]; if(!ln || ln.none) return '';
  const key = xid+':'+k, lv = vfExR[key] || 0;
  const body = lv ? `<span class="ja">${jaHTML(ln)}</span>${S.showKana ? `<span class="kana">${esc(ln.kana)}</span>` : ''}${lv > 1 ? `<span class="zh">${esc(ln.zh)}</span>` : '<span class="small mute vfexh">（再點一下看中文）</span>'}` : maskHTML(ln.ja);
  return `<div class="vfex${JW_PICK===key?' jw-pick':''}" data-key="${key}"><span class="vfext">🗣 造句</span><span class="vfexs${lv?'':' masked'}" data-act="vfexrv" data-k="${key}" role="button" tabindex="0" aria-label="${lv?'切換':'顯示造句'}">${body}</span><button class="ibtn s" data-act="play" data-d="${xid}" data-i="${k}" aria-label="播放造句" title="播放造句">🔊</button>${jwPickBtn(key, lv>=1)}${jwHintHTML(key)}</div>`;
}
const VF_GL = {I:'I 類（五段）', II:'II 類（一段）', III:'III 類（不規則）'};
const vfReveal = {};   // 只存在記憶體，不寫入 bunkaListen.v2
function vfJ(n, no){ const m = ((B.vfMap||{})[n]||{}); return m[no]; }
function vfTextHTML(vid, k){
  const ln = DLG[vid].lines[k], on = !!vfReveal[vid+':'+k];
  if(!on) return maskHTML(ln.ja);
  return `<span class="ja">${furiHTML(ln.furi)}</span>${S.showKana && ln.kana !== ln.ja ? `<span class="kana">${esc(ln.kana)}</span>` : ''}${ln.m ? `<span class="vfm">${esc(ln.m)}</span>` : ''}`;
}
function vfRowHTML(vid, k, hit){
  const key = vid+':'+k, ln = DLG[vid].lines[k], on = !!vfReveal[key], isHit = !!(hit && (ln.lab||'').startsWith(hit));
  const q = vfCanHow(vid, k) ? `<button type="button" class="ibtn s vfq${vfHow[key]?' on':''}" data-act="vfhow" data-k="${key}" aria-label="怎麼變" title="怎麼變（會顯示答案）">❓</button>` : '';
  return `<div class="vfrow${curPlaying===key?' playing':''}${isHit?' vfhit':''}" data-key="${key}"><span class="vflab">${q}<span class="vflt">${esc(ln.lab)}</span>${isHit?'<span class="vfhitt">歌詞用這個形</span>':''}</span>
    <span class="vftx${on?'':' masked'}" data-act="vfrv" data-k="${key}" role="button" tabindex="0" aria-label="${on?'隱藏':'顯示日文'}">${vfTextHTML(vid, k)}</span>
    <span class="vfbtn"><button class="ibtn s" data-act="play" data-d="${vid}" data-i="${k}" aria-label="播放" title="播放">🔊</button></span>${vfExHTML(vid, k)}${vfHow[key] ? vfHowHTML(vid, k) : ''}</div>`;
}
/* v3.50 ❓ 怎麼變：點了才顯示（含這個字的答案），只存在記憶體 */
const vfHow = {};
function vfKind(d){ return d && !d.noHow && d.vk && d.vg && window.VRule ? VRule.kindOf(d.vk, d.vg, d.vw) : null; }
function vfCanHow(vid, k){ const d = DLG[vid]; return !!(vfKind(d) && VRule.keyOf(d.lines[k].lab)); }
function vfHowHTML(vid, k){
  const d = DLG[vid], ln = d.lines[k], key = VRule.keyOf(ln.lab), e = key && VRule.explain(d.vk, d.vg, key, d.vw, ln.kana); if(!e) return '';
  const c = e.chg, der = key === 'dict' ? `<div class="vfhd">這就是原形：${furiHTML(d.vfu)}（${esc(d.vk)}）</div>`
    : `<div class="vfhd">${furiHTML(d.vfu)} → ${furiHTML(ln.furi)}${c.stem ? `<span class="vfhc">（…${esc(c.a)} → <b class="vfchg">${esc(c.b)}</b>）</span>` : ''}</div>`;
  return `<div class="vfhow"><div class="vfhr"><b>${esc(e.gname)}・${esc(e.name)}</b>：${esc(e.rule)}</div>${e.spec ? `<div class="vfhs">👉 ${esc(e.spec)}</div>` : ''}${der}${e.irr ? `<div class="vfhi">⚠ ${esc(e.irr)}</div>` : ''}</div>`;
}
function vfRulesHTML(vid){
  const kind = vfKind(DLG[vid]); if(!kind) return '';
  const ex = VRule.EX[kind], rows = VRule.table(kind);
  return `<details class="vfrules"><summary>📘 變化規則總表（${esc(VRule.GNAME[kind])}・例字 ${furiHTML(ex[2])}）</summary>
    <div class="vfrnote small mute">用別的字當例子，不會看到這個字的答案。${kind === 'suru' || kind === 'kuru' ? 'III 類只有「する」和「来（く）る」兩個，要整個背起來。' : kind === 'ichidan' ? 'II 類最簡單：去掉る，再接上後面的部分。' : 'I 類看最後一個字（う段）換成同一行的あ・い・え・お段。'}</div>
    <div class="vfrtab">${rows.map(r => `<div class="vfrr"><span class="vfrn">${esc(r.name)}</span><span class="vfrd">${esc(r.rule)}<span class="vfrex">例：${furiHTML(r.ex)}</span></span></div>`).join('')}</div></details>`;
}
function vfDetailsHTML(vid, glab, o){
  const d = DLG[vid]; if(!d) return ''; o = o || {};
  const all = d.lines.every((_, k) => vfReveal[vid+':'+k]);
  return `<details class="vfd${o.cls?' '+o.cls:''}" data-j="${vid}"${o.hit?` data-hit="${esc(o.hit)}"`:''}${o.yk?` data-yk="${esc(o.yk)}"`:''}${o.open?' open':''}><summary class="vfsum">🔤 ${o.adj?'形容詞':'動詞'}變化・聽力練習 <span class="vfg">${esc(glab)}・${d.lines.length} 種</span></summary>
    <div class="vfbar"><button type="button" class="btn sm" data-act="vfall" data-j="${vid}">▶ 依序播放</button><button type="button" class="btn sm ghost" data-act="vfshow" data-j="${vid}">${all?'🙈 全部隱藏':'👁 全部顯示'}</button><span class="small mute">先聽，再點灰條看答案；不懂怎麼變按 ❓；🗣 是用這個形的造句</span></div>
    ${o.note||''}${vfRulesHTML(vid)}<div class="vflist">${vfGroups(d).map(g => `<div class="vfgrp"><div class="vfgh">${esc(g.t)}</div>${g.ks.map(k => vfRowHTML(vid, k, o.hit)).join('')}</div>`).join('')}</div></details>`;
}
/* v3.49 動詞變化依「組」排：每組由上往下讀（普通形 4 種 → 禮貌形 4 種 → …），依序播放也照這個順序；音檔編號不變 */
const VF_GRP = [['普通形（現在・過去／肯定・否定）', /^(辭書形|ない形|た形|なかった形)/], ['禮貌形（ます形）', /^(ます形|ません|ました|ませんでした)/],
  ['て形（て形・ている）', /^(て形|てい)/], ['禮貌形（です）', /^(です|ないです|かったです|なかったです)/], ['く形（副詞・くなる）', /^(く形|くなる)/], ['た〜（たい：想要～）', /^たい/], ['邀約・意向（〜ましょう／〜よう）', /^(ましょう|意向形)/], ['可能・假定・命令・禁止', /^(可能形|ば形|命令形|禁止形)/],
  ['被動・使役', /^(受身形|使役形|使役受身形)/]];
function vfGroups(d){
  const used = new Set(), out = [];
  VF_GRP.forEach(([t, re]) => { const ks = d.lines.map((ln, k) => k).filter(k => !used.has(k) && re.test(d.lines[k].lab || d.lines[k].zh || ''));
    if(ks.length){ ks.forEach(k => used.add(k)); out.push({t, ks}); } });
  const rest = d.lines.map((_, k) => k).filter(k => !used.has(k)); if(rest.length) out.push({t: '其他', ks: rest});
  return out;
}
function vfOrder(d){ return vfGroups(d).flatMap(g => g.ks); }
function vfBlockHTML(n, no){
  const j = vfJ(n, no); if(j === undefined || !DLG['vf'+j]) return '';
  const v = B.vf[j]; return vfDetailsHTML('vf'+j, VF_GL[v.g]||v.g);
}
function vfRerender(vid){
  document.querySelectorAll(`details.vfd[data-j="${vid}"]`).forEach(dt => {
    dt.querySelectorAll('.vfrow').forEach(r => { const k = +r.dataset.key.split(':')[1]; const t = document.createElement('div'); t.innerHTML = vfRowHTML(vid, k, dt.dataset.hit); r.replaceWith(t.firstElementChild); });
    const all = DLG[vid].lines.every((_, k) => vfReveal[vid+':'+k]); const b = dt.querySelector('[data-act="vfshow"]'); if(b) b.textContent = all ? '🙈 全部隱藏' : '👁 全部顯示'; }); }
function vfSetAll(vid, on){ if(!DLG[vid]) return; DLG[vid].lines.forEach((_, k) => { if(on) vfReveal[vid+':'+k] = 1; else delete vfReveal[vid+':'+k]; }); vfRerender(vid); }
/* ---------------- 我的單語（v3.39） ----------------
   使用者自己輸入的字，存在獨立的 localStorage key nhStudy.mine（不寫入 bunkaListen.v2）：
     { items:{ [id]:{ja,kana,zh,note,pos,t(建立),u(更新)} }, tomb:{ [id]: 刪除時間 } }
   同步：sync.js 把它放在雲端 users/{uid}.mine，以 id 合併、較新者勝、刪除用 tombstone（sync-merge.js packMine/applyMine）。
   虛擬對話：my_<id>（單語，1 行）、mye_<id>（3 句例句）、myf_<id>（動詞變化）。
   音檔：mine.js（BOOK.mine，bake_mine.py 產生）有配好的才用 audio/my_<id>_0.mp3 等；沒有就用裝置內建日文語音（d.tts）。
   複習：key my_<id>:0、mye_<id>:<k>，走既有的 unf/review 同步。 */
const MY_KEY = 'nhStudy.mine';
const MY = (() => { try{ const o = JSON.parse(localStorage.getItem(MY_KEY)||'{}') || {};
  return {items: (o.items && typeof o.items==='object') ? o.items : {}, tomb: (o.tomb && typeof o.tomb==='object') ? o.tomb : {}}; }catch(e){ return {items:{}, tomb:{}}; } })();
const MY_POS = {'':'未指定', n:'名詞', v1:'動詞 I 類（五段）', v2:'動詞 II 類（一段）', v3:'動詞 III 類（する・来る）', ai:'い形容詞', na:'な形容詞', adv:'副詞', ex:'表現・句子', x:'其他'};
const MY_POS_CHIP = {n:'名詞', v1:'動詞 I 類', v2:'動詞 II 類', v3:'動詞 III 類', ai:'い形容詞', na:'な形容詞', adv:'副詞', ex:'表現', x:'其他'};
const MY_G = {v1:'I', v2:'II', v3:'III'};
let myFormFor = null; let myFormShown = {};   // 分組時同一個字會出現好幾次：修改表單只放第一個   // null＝沒開表單；''＝新增；id＝修改
function mySave(quiet){ try{ localStorage.setItem(MY_KEY, JSON.stringify(MY)); }catch(e){ toast('儲存失敗（裝置空間不足？）'); } if(!quiet && window.NhSync) window.NhSync.notifyLocalChange(); }
function myList(){ return Object.keys(MY.items).map(id => Object.assign({id}, MY.items[id])).sort((a, b) => (b.t||0) - (a.t||0)); }
function myBaked(id, it){
  const all = B.mine || {};
  const ok = b => b && it && b.k === it.kana && (b.ja||'') === (it.ja||'');
  if(ok(all[id])) return Object.assign({bid:id}, all[id]);
  if(!it) return null;
  for(const k of Object.keys(all)){ if(ok(all[k])) return Object.assign({bid:k}, all[k]); }
  return null;
}
/* v3.45 參考印尼語 App「My Words」：課文句子裡按 ☆ 就把那個字（連同這一句）加進我的單語；
   同一個字可以從很多句子加入，每句各自記加入時間（item.src），在我的單語裡每句都能聽（原本的課本音檔，離線可用）、跳回原句、單獨移除。
   item.ref：'v:<單字>'（本文／實用會話的單字表）或 't:<課>:<行>'（單語頁）；有 ref 的字用課本的單語音檔。 */
const VOCAB_IX = {}; Object.keys(B.vocab || {}).forEach((w, n) => { VOCAB_IX[w] = n; });
const MYV = {sort:'new', filter:'all', mode:'list', qi:0, qk:{}, group:'none', open:{}, pg:''};
/* v3.46 整理：詞性／分類／用途（tags.js 手工標註＋MineCore.effTags）。一個字可以在好幾個分類／用途裡。 */
const TAGS = B.tags || {pos:[], cat:[], use:[], v:[], t:{}};
const TAG_LAB = {pos:{}, cat:{}, use:{}}; ['pos','cat','use'].forEach(k => (TAGS[k]||[]).forEach(([c, l]) => { TAG_LAB[k][c] = l; }));
const MY_DIM = {pos:'詞性', cat:'分類', use:'用途'};
function myTags(it){
  let raw = null, les = null; const m = String((it && it.ref) || '').match(/^t:(\d+):(\d+)$/);
  if(m && DLG['t'+m[1]] && DLG['t'+m[1]].lines[+m[2]]){ raw = DLG['t'+m[1]].lines[+m[2]].ja; les = m[1]; }
  return window.MineCore && MineCore.effTags ? MineCore.effTags(TAGS, B.vocab, it, raw, les) : {pos:'x', cat:[], use:[]};
}
function myGroupKeys(it, dim){ const g = myTags(it); const ks = dim === 'pos' ? [g.pos || 'x'] : (g[dim] || []); return ks.length ? ks : ['_']; }
function myGroupLabel(dim, k){ return k === '_' ? '未分類' : (TAG_LAB[dim][k] || k); }
function myGroupOrder(dim){ return (TAGS[dim]||[]).map(x => x[0]).concat(['_']); }
function myTagChipsHTML(it){
  const g = it ? myTags(it) : {cat:[], use:[], pos:''};
  const posSel = (it && it.pos) || g.pos || '';
  const posRow = `<div class="mytagrow" data-dim="pos"><span class="mytagk">${MY_DIM.pos}</span>${Object.keys(MY_POS).filter(k => k).map(k => `<button type="button" class="mytag${posSel===k?' on':''}" data-act="mytag" data-v="${k}" aria-pressed="${posSel===k}">${esc(MY_POS_CHIP[k]||MY_POS[k])}</button>`).join('')}</div>`;
  const row = (dim, sel) => `<div class="mytagrow" data-dim="${dim}"><span class="mytagk">${MY_DIM[dim]}</span>${(TAGS[dim]||[]).map(([c, l]) => `<button type="button" class="mytag${sel.includes(c)?' on':''}" data-act="mytag" data-v="${c}" aria-pressed="${sel.includes(c)}">${esc(l)}</button>`).join('')}</div>`;
  return `<div class="mytags-edit"><div class="small mute">${MY_DIM.pos}單選；${MY_DIM.cat}和${MY_DIM.use}可以複選（一個字可以放在好幾組）${it && g.auto && !g.edited ? '・目前是依課本自動分好的' : ''}</div>${posRow}${row('cat', g.cat||[])}${row('use', g.use||[])}</div>`;
}
function myStrip(t){ return String(t||'').replace(/[（(][^）)]*[）)]/g, '').replace(/[〜~]/g, '').trim(); }
function mySrcKeys(it){ const s = (it && it.src) || {}; return Object.keys(s).filter(k => s[k] && s[k].on !== 0 && bmLine(k)).sort((a, b) => (s[a].t||0) - (s[b].t||0) || (a < b ? -1 : 1)); }
function myWordAu(it){
  const r = (it && it.ref) || ''; let m;
  if((m = r.match(/^v:(.+)$/)) && VOCAB_IX[m[1]] != null) return `audio/w_${VOCAB_IX[m[1]]}`;
  if((m = r.match(/^t:(\d+):(\d+)$/)) && DLG['t'+m[1]] && DLG['t'+m[1]].lines[+m[2]]) return `audio/t${m[1]}_${m[2]}`;
  if((m = r.match(/^y:(yt[xw]_[^:]+):(\d+)$/)) && DLG[m[1]] && DLG[m[1]].lines[+m[2]]) return `audio/${m[1]}_${m[2]}`;   // v3.63 YouTube 造句
  return '';
}
function myRefInfo(kind, a, b){
  if(kind === 'y'){ const Y = DLG[a], ln = Y && (Y.yt || Y.ytx) && Y.lines[+b]; if(!ln) return null;
    if(Y.ytw && +b === 0){ const w = Y.ytw, kn = myStrip(w.kana), jj = myStrip(w.ja); return {ref:`y:${a}:0`, ja: jj === kn ? '' : jj, kana: kn, zh: w.zh || '', l:'yt', pos: w.pos || ''}; }
    const ja = myStrip(ln.ja).replace(/\s+/g, ''), kana = myStrip(ln.kana).replace(/\s+/g, '') || ja; return {ref:`y:${a}:${+b}`, ja: ja === kana ? '' : ja, kana, zh: ln.zh || '', l:'yt', pos:'ex'}; }
  if(kind === 'v'){ const v = B.vocab[a]; if(!v) return null; const kana = v.r || a; return {ref:'v:'+a, ja: a === kana ? '' : a, kana, zh: v.zh || '', l: v.l}; }
  const T = DLG['t'+a], ln = T && T.lines[+b]; if(!ln) return null;
  const ja = myStrip(ln.ja), kana = myStrip(ln.kana) || ja;
  return {ref:`t:${a}:${+b}`, ja: ja === kana ? '' : ja, kana, zh: ln.zh || '', l: +a};
}
function myFind(info){
  const ids = Object.keys(MY.items);
  return ids.find(id => MY.items[id].ref === info.ref)
    || ids.find(id => { const it = MY.items[id]; return myStrip(it.kana) === info.kana && myStrip(it.ja || '') === (info.ja || ''); }) || null;
}
/* 句中的字是否已在我的單語：用日文＋假名對，或這一句已是該字的出處。 */
function jwSrcOn(it, key){ const s = it && it.src && key && it.src[key]; return !!(s && s.on !== 0); }
function jwMineHit(ja, kana, sentKey, items){
  items = items || (MY && MY.items) || {};
  ja = myStrip(ja||''); kana = myStrip(kana||'');
  const ids = Object.keys(items);
  const byPair = ids.find(id => { const it = items[id], ija = myStrip(it.ja||''), ik = myStrip(it.kana||''); return (ija === ja && (ik === kana || (!ik && !kana))) || (ija === ja && ik === kana); });
  if(byPair) return byPair;
  const qJa = (ja && ja !== kana) ? ja : '', qKana = kana || ja;
  const byFind = ids.find(id => { const it = items[id]; return myStrip(it.kana) === qKana && myStrip(it.ja||'') === qJa; });
  if(byFind) return byFind;
  if(!sentKey) return null;
  const stem = t => { const m = String(t||'').match(/^[一-龯々〆ヵヶ]+/); return m ? m[0] : ''; };
  /* 出處句裡允許動詞變化對上（行き／行く），但不能用 startsWith：不然 いちばん下 會標到只寫 いちばん 的句子，或反过来。 */
  const infl = (a, b) => {
    if(!a || !b) return false;
    if(a === b) return true;
    const lo = a.length >= b.length ? a : b, sh = a.length >= b.length ? b : a;
    if(!lo.startsWith(sh)) return false;
    return /^(ます|ました|ません|まして|たい|たくない|たかった|ない|なくて|なかった|て|で|た|だ|った|んだ|いて|いで|って|う|よう|れば|られる|れる|そう|すぎる|すぎます|ながら|たり|です|でした)$/.test(lo.slice(sh.length));
  };
  const hits = ids.filter(id => {
    const it = items[id]; if(!jwSrcOn(it, sentKey)) return false;
    const ija = myStrip(it.ja||''), ik = myStrip(it.kana||'') || ija;
    if(it.pos === 'ex' || /^y:/.test(it.ref||'')) return false;   // v3.63 整句加入的（YouTube 句子／造句）不要用開頭比對標到單字上
    if(ija && infl(ija, ja)) return true;
    if(stem(ija) && stem(ja) && stem(ija) === stem(ja)) return true;
    if(ik && infl(ik, kana)) return true;
    return false;
  });
  if(!hits.length) return null;
  return hits.find(id => myStrip(items[id].ja||'') === ja || myStrip(items[id].kana||'') === kana) || hits[0];
}
function jwPaintMine(){
  const items = (MY && MY.items) || {};
  document.querySelectorAll('.jw[data-ja], .jw[data-kana]').forEach(el => {
    const hidden = !!(el.closest('.masked, .mask'));
    const key = hidden ? '' : jwSrcKey(el);
    const id = hidden ? null : jwMineHit(el.dataset.ja, el.dataset.kana, key, items);
    const tag = el.querySelector('.jwtag');
    if(!id){
      el.classList.remove('jw-mine');
      el.removeAttribute('data-mid');
      if(tag) tag.remove();
      return;
    }
    el.classList.add('jw-mine');
    el.dataset.mid = id;
    if(!tag){
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'jwtag';
      b.dataset.act = 'jwgo';
      b.dataset.id = id;
      b.setAttribute('aria-label', '已在我的單語，點一下查看');
      b.title = '已在我的單語';
      b.textContent = '⭐';
      el.appendChild(b);
    } else if(tag.dataset.id !== id){
      tag.dataset.id = id;
    }
  });
}
let pendingMineHL = '';
function jwGoMine(id){
  if(!id || !MY.items[id]){ toast('在我的單語裡找不到這個字'); return; }
  jwEndPick();
  pendingMineHL = id;
  if(location.hash === '#/mine') route();
  else location.hash = '#/mine';
}
function applyMineHL(){
  const id = pendingMineHL; pendingMineHL = '';
  if(!id) return;
  const sel = '.mycard[data-my="'+cssEsc(id)+'"]';
  let card = document.querySelector(sel); if(!card) return;
  const d = DLG['my_'+id];
  if(d){ reveal[d.id+':0'] = 2; rerenderLine(d, 0, {}); card = document.querySelector(sel); }
  if(!card) return;
  card.scrollIntoView({block:'center'});
  card.classList.add('flash');
  setTimeout(() => card.classList.remove('flash'), 2200);
}
function myTime(ts){ return ts ? bmTime(ts) : '日期不明'; }
let JW_IX = null;
function jwBuildIx(){
  const ix = {ja: Object.create(null), kana: Object.create(null)};
  const add = (ja, kana, zh, ref, l) => {
    ja = myStrip(ja||''); kana = myStrip(kana||'') || ja; if(!ja && !kana) return;
    const e = {ja, kana, zh: zh||'', ref: ref||'', l};
    if(ja) (ix.ja[ja] = ix.ja[ja] || []).push(e);
    if(kana && kana !== ja) (ix.kana[kana] = ix.kana[kana] || []).push(e);
    else if(kana) (ix.kana[kana] = ix.kana[kana] || []).push(e);
  };
  Object.keys(B.vocab||{}).forEach(w => { const v = B.vocab[w]; add(w, v.r||w, v.zh||'', 'v:'+w, v.l); });
  Object.keys(B.tango||{}).forEach(n => { (B.tango[n].lines||[]).forEach((ln, i) => {
    if(ln.kind==='expr') return;
    add(ln.ja, ln.kana, ln.zh||'', `t:${n}:${i}`, +n);
  }); });
  JW_IX = ix;
}
function jwLookup(ja, kana){
  if(!JW_IX) jwBuildIx();
  ja = myStrip(ja||''); kana = myStrip(kana||'');
  let hits = (ja && JW_IX.ja[ja]) || [];
  if(kana){ const both = hits.filter(e => e.kana === kana); if(both.length) hits = both; }
  if(hits.length) return hits.find(e => e.zh) || hits[0];
  if(kana && JW_IX.kana[kana] && JW_IX.kana[kana].length === 1) return JW_IX.kana[kana][0];
  return null;
}
function jwInfo(ja, kana){
  const hit = jwLookup(ja, kana);
  if(hit) return {ja: hit.ja || ja, kana: hit.kana || kana || ja, zh: hit.zh||'', ref: hit.ref, l: hit.l, known: true};
  return {ja: ja || '', kana: kana || ja || '', zh: '', ref: '', known: false};
}
function jwQuery(info){ return {ref: info.ref||'', ja: (info.ja && info.ja !== info.kana) ? info.ja : '', kana: info.kana || info.ja}; }
function myAddWord(info, key){
  if(!info || !(info.kana || info.ja)) return null;
  const q = jwQuery(info), now = Date.now();
  let id = myFind(q);
  if(!id){
    id = MineCore.newId();
    const it = {ja: q.ja, kana: q.kana, zh: info.zh||'', t: now, u: now};
    if(info.ref) it.ref = info.ref;
    if(info.note) it.note = info.note;
    if(key) it.src = {[key]: {t: now, u: now, on: 1}};
    MY.items[id] = it; delete MY.tomb[id];
    toast('⭐ 已加入「我的單語」' + (key ? '（連同這一句）' : ''));
  } else {
    const it = MY.items[id], live = mySrcKeys(it); it.src = it.src || {};
    if(key && !live.includes(key)){ it.src[key] = {t: now, u: now, on: 1}; it.u = Math.max(now, (it.u||0)+1); toast(`⭐ 已加入這一句・「${it.ja||it.kana}」共 ${live.length+1} 句`); }
    else toast(`「${it.ja||it.kana}」已經在我的單語裡了`);
    myClearRev(id);
  }
  mySave(); myRegister(); myPaintStars(); if(current && current.type === 'mine') myRerender();
  return id;
}
function jwSrcKey(el){
  const vfex = el.closest && el.closest('.vfex[data-key]');
  if(vfex && vfex.dataset.key) return vfex.dataset.key;
  const rp = el.closest && el.closest('.rprow');
  if(rp && window.RPS && RPS.d){ const b = rp.querySelector('[data-act="rpplay"]'); if(b && b.dataset.i != null) return RPS.d.id+':'+b.dataset.i; }
  const row = el.closest && el.closest('[data-key]');
  if(row && row.dataset.key && row.dataset.key.indexOf(':') >= 0 && !/^rp/.test(row.dataset.key)) return row.dataset.key;
  const k = el.closest && el.closest('[data-k]');
  if(k && k.dataset.k && k.dataset.k.indexOf(':') >= 0 && !/^rp/.test(k.dataset.k)) return k.dataset.k;
  return '';
}
function jwClose(){ document.querySelectorAll('.jwbox').forEach(x => x.remove()); document.querySelectorAll('.jw.open').forEach(x => x.classList.remove('open')); }
function jwHost(el){
  const line = el.closest('.line, .dline, .rprow, .sres, .vfexs, .vfrow, .mxs');
  if(!line) return null;
  const after = (line.nextElementSibling && line.nextElementSibling.classList.contains('srcbox')) ? line.nextElementSibling : line;
  if(after.nextElementSibling && after.nextElementSibling.classList.contains('jwbox')) return after.nextElementSibling;
  const box = document.createElement('div'); box.className = 'jwbox'; box.setAttribute('role','dialog'); box.setAttribute('aria-label','加入我的單語');
  after.insertAdjacentElement('afterend', box);
  return box;
}
function jwOpen(el){
  const ja = el.dataset.ja || '', kana = el.dataset.kana || '';
  if(!ja && !kana) return;
  const info = jwInfo(ja, kana), key = jwSrcKey(el), exist = myFind(jwQuery(info)) || jwMineHit(ja, kana, key);
  if(el.dataset.pos && !info.pos) info.pos = el.dataset.pos;
  jwClose(); el.classList.add('open');
  const host = jwHost(el); if(!host) return;
  const sent = (key && bmLine(key) && bmLine(key).ln.ja) || '';
  const rubyOf = (j, k) => (j && j !== k) ? `<ruby>${esc(j)}<rt>${esc(k)}</rt></ruby>` : esc(k||j);
  if(exist){
    const it = MY.items[exist] || {};
    const already = !key || jwSrcOn(it, key) || mySrcKeys(it).includes(key);
    const w = rubyOf(it.ja || info.ja, it.kana || info.kana || it.ja || info.ja);
    const zh = it.zh || info.zh || '';
    host.innerHTML = `<div class="jwpop"><div class="jwpop-w">${w}</div>${zh?`<div class="jwpop-zh">${esc(zh)}</div>`:''}<div class="small mute">已在我的單語${already && key ? '（這一句也加過了）' : ''}</div><div class="jwpop-b">${(!already && key)?`<button type="button" class="btn sm" data-act="jwssrc">只加這一句為出處</button>`:''}<button type="button" class="btn sm ghost" data-act="jwgo" data-id="${esc(exist)}">查看我的單語</button><button type="button" class="btn sm ghost" data-act="jwscancel">取消</button></div></div>`;
    host._jw = {info: Object.assign({}, info, {ja: it.ja||info.ja, kana: it.kana||info.kana, zh, ref: it.ref||info.ref||''}), key, id: exist};
    host.scrollIntoView({block:'nearest'});
    return;
  }
  {
    /* v3.68 不論課本有沒有這個字，＋字卡片都顯示詞性／分類／用途和下方可改的欄位（跟「＋ 新增單語」一樣）。 */
    const surf = el.dataset.surf || '';
    const draft = {ja: info.ja||'', kana: info.kana||info.ja, zh: info.zh||'', ref: info.ref||''};
    if(el.dataset.pos) draft.pos = el.dataset.pos;
    else if(info.pos) draft.pos = info.pos;
    else { const g = myTags(draft); if(g.pos) draft.pos = g.pos; }
    draft.note = (surf && surf !== (draft.ja||'') && surf !== (draft.kana||'')) ? ('出現形：' + surf + '。' + (sent || '')) : (sent || '');
    const w = rubyOf(draft.ja, draft.kana);
    const hint = surf && surf !== (draft.ja||draft.kana) ? `這一句裡是「${esc(surf)}」，已改成辭書形。` : (info.known ? '可改假名、中文，或選詞性、分類、用途。' : '課本單字表裡沒有這個字，請補中文後儲存。');
    host.innerHTML = `<div class="jwpop"><div class="jwpop-w">${w}</div><div class="small mute">${hint}這一句會一併記成出處。</div>${myFormHTML(draft)}</div>`;
    const f = host.querySelector('form.myform'); if(f){ if(key) f.dataset.src = key; const h = f.querySelector('.myf-h'); if(h) h.textContent = '⭐ 加入我的單語'; const zh = f.querySelector('input[name="zh"]'); if(zh && !zh.value) setTimeout(() => zh.focus({preventScroll:true}), 30); }
    host._jw = {info, key};
  }
  host.scrollIntoView({block:'nearest'});
}
/* v3.59 預設點句子裡的字不會加入；要先按「＋字」才進入選字。一次只開一句。 */
let JW_PICK = '';
function jwPickBtn(key, shown){
  if(!shown || !key) return '';
  const on = JW_PICK === key;
  return `<button type="button" class="ibtn s jwpick${on?' on':''}" data-act="jwpick" data-k="${esc(key)}" aria-pressed="${on?'true':'false'}" aria-label="${on?'結束選字':'選一個字加入我的單語'}" title="${on?'結束選字':'＋字：先按這個，再點句子裡要加入的單字'}">＋字</button>`;
}
function jwHintHTML(key){
  return JW_PICK === key ? `<div class="jwhint small mute">點句子裡要加入的單字。再按一次「＋字」可取消。</div>` : '';
}
function jwPickHost(key){
  if(!key) return null;
  const vfex = document.querySelector(`.vfex[data-key="${cssEsc(key)}"]`);
  if(vfex) return vfex;
  return document.querySelector(`.line[data-key="${cssEsc(key)}"], .rprow[data-key="${cssEsc(key)}"], .bmrev[data-key="${cssEsc(key)}"]`);
}
function cssEsc(t){ return (window.CSS && CSS.escape) ? CSS.escape(t) : String(t).replace(/["\\]/g, '\\$&'); }
function jwPaintPick(){
  document.querySelectorAll('.jw-pick').forEach(el => el.classList.remove('jw-pick'));
  document.querySelectorAll('.jwhint').forEach(el => el.remove());
  document.querySelectorAll('[data-act="jwpick"]').forEach(b => {
    const on = !!(JW_PICK && b.dataset.k === JW_PICK);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.setAttribute('aria-label', on ? '結束選字' : '選一個字加入我的單語');
    b.title = on ? '結束選字' : '＋字：先按這個，再點句子裡要加入的單字';
  });
  if(!JW_PICK){
    document.querySelectorAll('.jw[tabindex]').forEach(el => { el.removeAttribute('tabindex'); el.removeAttribute('role'); });
    jwPaintMine();
    return;
  }
  const row = jwPickHost(JW_PICK);
  if(!row) return;
  row.classList.add('jw-pick');
  row.querySelectorAll('.jw').forEach(el => { el.setAttribute('role','button'); el.tabIndex = 0; el.title = '點一下可加入我的單語'; });
  if(!row.querySelector('.jwhint')){
    const h = document.createElement('div');
    h.className = 'jwhint small mute';
    h.textContent = '點句子裡要加入的單字。再按一次「＋字」可取消。';
    const body = row.querySelector('.twbody, .reveal-actions, .rptext') || row;
    body.appendChild(h);
  }
  jwPaintMine();
}
function jwEndPick(){
  JW_PICK = '';
  jwClose();
  jwPaintPick();
}
function jwTogglePick(key){
  jwClose();
  JW_PICK = (JW_PICK === key) ? '' : (key || '');
  jwPaintPick();
  if(JW_PICK){ const row = jwPickHost(JW_PICK); if(row) row.scrollIntoView({block:'nearest'}); }
}

function mySrcLabel(key){ const x = bmLine(key); return x ? (x.d.yt || x.d.ytx ? `▶ YouTube ${bmLabel(key)}` : `第${x.d.l}課 ${bmLabel(key)}`) : key; }
function myLessons(it){ const s = new Set(); mySrcKeys(it).forEach(k => { const x = bmLine(k); if(x) s.add(x.d.l); }); if(/^y:/.test(it.ref||'')) s.add('yt');
  const m = String(it.ref||'').match(/^t:(\d+):/); if(m) s.add(+m[1]); const v = /^v:/.test(it.ref||'') && B.vocab[it.ref.slice(2)]; if(v && typeof v.l === 'number') s.add(v.l); return [...s]; }
function myStarHTML(kind, a, b, key, mode){
  const info = myRefInfo(kind, a, b); if(!info) return '';
  const big = mode===true || mode==='big', ico = mode==='ico' || mode==='row';
  const id = myFind(info), ks = id ? mySrcKeys(MY.items[id]) : [], on = ks.includes(key), n = ks.length, has = !!id;
  const hint = on ? (n > 1 ? `共 ${n} 句` : '') : (n ? `已存 ${n} 句` : (has ? '已在我的單語' : ''));
  const lab = on ? '已在我的單語（按一下只移除這一句）' : '加入我的單語（連同這一句）';
  const title = hint ? lab + '・' + hint : lab;
  if(ico){
    const badge = (!on && n) ? (n + '句') : (on && n > 1 ? (n + '句') : '');
    return `<button type="button" class="ibtn s mystar ico${on?' on':''}" data-act="mystar" data-kind="${kind}" data-a="${esc(String(a))}" data-b="${esc(String(b))}" data-k="${key}" aria-pressed="${on}" aria-label="${lab}${hint?'（'+hint+'）':''}" title="${title}">${on?'★':'☆'}${badge?`<small class="msbad" title="${esc(hint||'')}">${badge}</small>`:''}</button>`;
  }
  return `<button type="button" class="mystar${big?' big':''}${on?' on':''}" data-act="mystar" data-kind="${kind}" data-a="${esc(String(a))}" data-b="${esc(String(b))}" data-k="${key}" aria-pressed="${on}" aria-label="${lab}" title="${title}">${on?'★':'☆'}${big?(on?' 已加入我的單語':' 加入我的單語'):''}${hint?`<small>${hint}</small>`:''}</button>`;
}
function myPaintStars(){ document.querySelectorAll('[data-act="mystar"]').forEach(b => { if(b.dataset.armed) return; const t = document.createElement('span');
  const mode = b.classList.contains('big') ? 'big' : (b.classList.contains('ico') || b.classList.contains('row')) ? 'ico' : false;
  t.innerHTML = myStarHTML(b.dataset.kind, b.dataset.a, b.dataset.b, b.dataset.k, mode); if(t.firstElementChild) b.replaceWith(t.firstElementChild); });
  const sl = document.querySelector('#side a[href="#/mine"]'); if(sl) sl.textContent = `⭐ 我的單語（${myList().length}）`;
  jwPaintMine(); }
function myClearRev(id){ Object.keys(reveal).forEach(k => { if(k.startsWith('mys_'+id+':')) delete reveal[k]; }); }
function myStarTap(b){
  const info = myRefInfo(b.dataset.kind, b.dataset.a, b.dataset.b), key = b.dataset.k; if(!info || !key) return;
  let id = myFind(info); const now = Date.now();
  if(!id){
    id = MineCore.newId();
    MY.items[id] = Object.assign({ja: info.ja, kana: info.kana, zh: info.zh, ref: info.ref, t: now, u: now, src: {[key]: {t: now, u: now, on: 1}}}, info.pos ? {pos: info.pos} : {}); delete MY.tomb[id];
    toast('⭐ 已加入「我的單語」（連同這一句）');
  } else {
    const it = MY.items[id], live = mySrcKeys(it); it.src = it.src || {};
    if(!live.includes(key)){ it.src[key] = {t: now, u: now, on: 1}; it.u = Math.max(now, (it.u||0) + 1); toast(`⭐ 已加入這一句・「${it.ja||it.kana}」共 ${live.length+1} 句`); }
    else if(live.length > 1 || !it.ref){ it.src[key] = {t: it.src[key].t || 0, u: now, on: 0}; it.u = Math.max(now, (it.u||0) + 1); toast(live.length > 1 ? `已移除這一句・還有 ${live.length-1} 句` : '已移除這一句（字還在「我的單語」）'); }
    else { myArm(b, id, '再按一次：刪除這個字？'); return; }
    myClearRev(id);
  }
  mySave(); myRegister(); myPaintStars(); if(current && current.type === 'mine') myRerender();
}
// 兩段確認（像印尼語 App）：第 1 次按 → 按鈕變紅「再按一次」（5 秒內有效）；第 2 次按 → 下方出現「永久刪除？」小列（不是全螢幕）
function myArm(b, id, label){
  if(b.dataset.armed){ myDisarm(b); myShowAsk(b, id); return; }
  document.querySelectorAll('[data-armed]').forEach(myDisarm);
  b.dataset.armed = '1'; b.dataset.txt = b.innerHTML; b.classList.add('armed'); b.textContent = label || '再按一次刪除';
  clearTimeout(b._t); b._t = setTimeout(() => { if(b.isConnected) myDisarm(b); }, 5000);
}
function myDisarm(b){ if(!b.dataset.armed) return; clearTimeout(b._t); delete b.dataset.armed; b.classList.remove('armed'); if(b.dataset.txt != null){ b.innerHTML = b.dataset.txt; delete b.dataset.txt; } }
function myShowAsk(b, id){
  document.querySelectorAll('.myask').forEach(x => x.remove());
  const it = MY.items[id]; if(!it) return;
  const box = document.createElement('div'); box.className = 'myask'; box.setAttribute('role', 'alert');
  box.innerHTML = `<span>確定永久刪除「${esc(it.ja || it.kana)}」？出處句子、例句和這個字的複習紀錄會一起刪掉。</span><span class="myask-b"><button type="button" class="btn sm mydelok" data-act="mydelok" data-id="${id}">🗑 永久刪除</button><button type="button" class="btn sm ghost" data-act="mydelno">取消</button></span>`;
  const row = b.closest('.myctl, .mysmeta') && b.closest('.line');
  if(row){ const sb = row.nextElementSibling && row.nextElementSibling.classList.contains('srcbox') ? row.nextElementSibling : row; sb.insertAdjacentElement('afterend', box); }
  else (b.closest('.mystarwrap, .myf-btns, .mypq-btns') || b.parentElement).insertAdjacentElement('afterend', box);
  box.scrollIntoView({block:'nearest'});
}
function mySrcRemoveTap(b){
  const id = b.dataset.id, key = b.dataset.k, it = MY.items[id]; if(!it) return;
  const live = mySrcKeys(it);
  if(live.length <= 1 && it.ref){ myArm(b, id, '再按一次：刪除這個字？'); return; }
  if(!b.dataset.armed){ myArm(b, id, '確定移除？'); return; }
  myDisarm(b); const now = Date.now(); it.src[key] = {t: (it.src[key]||{}).t || 0, u: now, on: 0}; it.u = Math.max(now, (it.u||0) + 1);
  myClearRev(id); mySave(); myRegister(); toast('已移除這一句'); myRerender();
}
function myHL(ja, it){
  const t = String(ja||''), w = myStrip((it && (it.ja || it.kana)) || '');
  if(!w) return esc(t);
  const cands = [w]; const kj = /[一-龯々〆ヵヶ]/;
  for(let n = w.length - 1; n >= 1; n--){ const c = w.slice(0, n); if(kj.test(w) ? kj.test(c) : n >= Math.max(2, w.length - 2)) cands.push(c); }
  const kana = myStrip((it && it.kana) || ''); if(kana && kana !== w) cands.push(kana);
  for(const c of cands){ const i = t.indexOf(c); if(c && i >= 0) return esc(t.slice(0, i)) + `<span class="tw">${esc(c)}</span>` + esc(t.slice(i + c.length)); }
  return esc(t);
}
function mySrcRowHTML(d, k){
  const ln = d.lines[k], key = d.id+':'+k, lv = (reveal[key]||0), it = MY.items[d.myId] || {};
  const ja = jaHTML(ln);
  const body = lv>=1 ? `<div class="ja">${ja}</div>${S.showKana&&ln.kana?`<div class="kana">${esc(ln.kana)}</div>`:''}${lv>=2?`<div class="zh">${esc(ln.zh)}</div>`:''}` : maskHTML(ln.ja);
  return `<div class="line srow trow mysrow${JW_PICK===key?' jw-pick':''}" data-key="${key}">
    <div class="tnum">${k+1}</div>
    <div class="twbody"><div class="twmain"><div class="stext${lv?'':' masked'}" data-act="rv" data-k="${key}" role="button" tabindex="0" aria-label="${lv>=2?'再點一次隱藏':lv?'顯示中文':'顯示日文'}">${body}</div>
      <div class="sbtns"><button class="ibtn s" data-act="play" data-d="${d.id}" data-i="${k}" aria-label="播放這一句" title="播放這一句（課本音檔）">🔊</button><button class="ibtn s" data-act="rep" data-d="${d.id}" data-i="${k}" aria-label="重複三次" title="重複三次">🔁</button>${jwPickBtn(key, lv>=1)}</div></div>${jwHintHTML(key)}
      <div class="mysmeta"><span class="mysfrom">${esc(mySrcLabel(ln.srcKey))}</span><span class="mystime">加入 ${esc(myTime(ln.t))}</span><button type="button" class="mysgo" data-act="mygo" data-k="${ln.srcKey}" title="跳到課本裡的這一句（字一樣先藏著）">↗ 原句</button><button type="button" class="mysrm" data-act="mysrm" data-id="${d.myId}" data-k="${ln.srcKey}" title="只移除這一句">移除</button></div></div>
  </div><div class="srcbox sx" id="src-${key.replace(':','_')}" data-for="${key}"></div>`;
}
function myRegister(){
  Object.keys(DLG).forEach(k => { if(/^my[efs]?_/.test(k)) delete DLG[k]; });
  const sp = {A:{name:'我的單語', voice:'f'}};
  Object.keys(MY.items).forEach(id => {
    const it = MY.items[id], b = myBaked(id, it);
    const ja = it.ja || it.kana, au = myWordAu(it);
    const bid = b && b.bid;
    DLG['my_'+id] = {id:'my_'+id, l:0, mine:true, myId:id, tts: !(b && b.w) && !au, title:'我的單語', scene:'', sp,
      lines:[{s:'A', ja, kana:it.kana, zh:it.zh||'', say:it.kana, g:[], v:[], note:it.note||'', au: (b && b.w && bid) ? `audio/my_${bid}_0` : au}]};
    const sk = mySrcKeys(it);
    if(sk.length) DLG['mys_'+id] = {id:'mys_'+id, l:0, mine:true, mySrc:true, myId:id, tts:false, title:'我的單語出處句子', scene:'', sp,
      lines: sk.map(k => { const x = bmLine(k), ln = x.ln; return {s:'A', ja:ln.ja, furi:ln.furi||'', kana:ln.kana||'', zh:ln.zh||'', say:ln.say||ln.ja, au:`audio/${x.d.id}_${x.i}`, srcKey:k, t:(it.src[k]||{}).t||0, g:[], v:[]}; })};
    if(b && b.ex && b.ex.length) DLG['mye_'+id] = {id:'mye_'+id, l:0, mine:true, myEx:true, myId:id, tts:false, title:'我的單語例句', scene:'', sp,
      lines: b.ex.map((e, k) => ({s:'A', ja:e.ja, furi:e.furi||'', kana:e.kana||'', zh:e.zh||'', say:e.ja, ex:k+1, w:id, g:[], v:[], au: bid ? `audio/mye_${bid}_${k}` : ''}))};
    const g = MY_G[it.pos], forms = g && window.MineCore ? MineCore.conjugate(it.ja, it.kana, g) : null;
    if(forms && forms.length) DLG['myf_'+id] = {id:'myf_'+id, l:0, mine:true, myForms:true, myId:id, vg:g, vw:forms[0][2], vk:forms[0][3], vfu:forms[0][1], tts: !(b && b.nf === forms.length && b.g === g), title:ja+' 動詞變化', scene:'', sp,
      lines: forms.map((f, k) => ({s:'A', ja:f[2], furi:f[1], kana:f[3], zh:f[0], say:f[3], lab:f[0], g:[], v:[], au: (b && b.nf === forms.length && b.g === g && bid) ? `audio/myf_${bid}_${k}` : ''}))};
  });
}
myRegister();
function myAudioIds(){
  const out = [];
  Object.keys(MY.items).forEach(id => { const b = myBaked(id, MY.items[id]); if(!b) return;
    const bid = b.bid || id;
    if(b.w) out.push(`audio/my_${bid}_0`);
    (b.ex||[]).forEach((_, k) => out.push(`audio/mye_${bid}_${k}`));
    for(let k = 0; k < (b.nf||0); k++) out.push(`audio/myf_${bid}_${k}`); });
  return out;
}
window.NhMine = { store: () => MY, save: quiet => { mySave(quiet); myRegister(); } };

/* ---------------- 🏷 時間註記（v3.42，參考印尼語 App v54） ----------------
   在本文／文型／實用會話／單語／單語例句的句子上按 🏷 就記下「日期＋時間（到秒）」；同一課可以記很多個，不會自動記。
   存在獨立的 localStorage key nhStudy.marks（不寫入 bunkaListen.v2）：
     { items:{ [句子key d.id:i]:{l 課, t 註記時間, u 更新時間} }, tomb:{ [句子key]: 刪除時間 } }
   同步：sync.js 放在雲端 users/{uid}.marks，以句子 key 合併、較新者勝、刪除用 tombstone（sync-merge.js packMarks/applyMarks）。
   範圍＝一課（像印尼語 App 的「一支影片」）：課頁上方列出本課所有註記（依課內順序）＋「從最新的繼續」。
   先聽再看：清單只顯示位置與時間，按「看句子」才顯示日文（附假名）。 */
const BM_KEY = 'nhStudy.marks';
const BM = (() => { try{ const o = JSON.parse(localStorage.getItem(BM_KEY)||'{}') || {};
  return {items: (o.items && typeof o.items==='object') ? o.items : {}, tomb: (o.tomb && typeof o.tomb==='object') ? o.tomb : {}}; }catch(e){ return {items:{}, tomb:{}}; } })();
function bmSave(quiet){ try{ localStorage.setItem(BM_KEY, JSON.stringify(BM)); }catch(e){ toast('儲存失敗（裝置空間不足？）'); } if(!quiet && window.NhSync) window.NhSync.notifyLocalChange(); }
window.NhMarks = { store: () => BM, save: quiet => bmSave(quiet) };
const bmRev = {};   // 清單裡「看句子」展開的 key（只在這次畫面有效）
let bmAsk = null;   // 目前打開「更新時間／刪除／取消」的句子 key
let pendingBM = null;
function bmTime(ts){
  /* v3.69 顯示到秒。完整時間戳（Date.now，含秒／毫秒）顯示 M/D HH:MM:SS；
     舊資料若只記到分（整分、毫秒為 0）維持 M/D HH:MM，不補假的 :00。時區固定 Asia/Taipei。 */
  if(!ts) return '';
  const minOnly = (ts % 60000 === 0);
  const z = n => String(n).padStart(2,'0');
  const out = (mo, da, h, mi, se) => `${+mo}/${+da} ${z(h)}:${z(mi)}` + (minOnly ? '' : ':'+z(se));
  try{
    const opt = {timeZone:'Asia/Taipei', month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false};
    if(!minOnly) opt.second = '2-digit';
    const p = new Intl.DateTimeFormat('en-GB', opt).formatToParts(new Date(ts));
    const g = t => ((p.find(x => x.type===t)||{}).value||'');
    if(g('month') && g('hour')) return out(g('month'), g('day'), g('hour'), g('minute'), g('second')||'0');
  }catch(e){}
  const d = new Date(ts);
  return out(d.getMonth()+1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds());
}
function bmLine(key){ const j = key.lastIndexOf(':'), d = DLG[key.slice(0, j)], i = +key.slice(j+1); return (d && d.lines && d.lines[i]) ? {d, i, ln: d.lines[i]} : null; }
function bmOk(d){ return !!(d && ((typeof d.l === 'number' && LESSON[d.l]) || d.yt) && !d.mine && !d.mix && !d.vf); }
function bmHref(d){ return d.yt || d.ytx ? `#/yt/${(d.yt || d.ytx).id}` : d.tango || d.tangoEx ? `#/t/${d.l}` : d.drill ? `#/g/${d.drill}` : `#/d/${d.id}`; }
function bmOrder(key){
  const x = bmLine(key); if(!x) return 1e12;
  const {d, i, ln} = x;
  if(d.yt) return i*10;
  if(d.ytx) return d.ytSrc*10 + 1 + i;
  if(d.tango) return i*100;                       // 單語：第 i 個字，後面接它的例句
  if(d.tangoEx){ const T = DLG['t'+d.l], wi = T ? T.lines.findIndex(l => l.no === ln.w) : -1; return (wi>=0 ? wi : 999)*100 + (ln.ex||0); }
  const fl = (FLOW[d.l]||[]), ord = fl.filter(x => x.drill||isText(x)).concat(fl.filter(x => !x.drill && !isText(x)));
  return 1e6 + Math.max(0, ord.indexOf(d))*1000 + i;
}
function bmLabel(key){
  const x = bmLine(key); if(!x) return key;
  const {d, i, ln} = x, no = lineNo(d, i);
  if(d.yt) return `${d.yt.title}・第${i+1}句・${ytClockOf(ln.st)}`;
  if(d.ytw) return i ? `${d.ytx.title}・單語「${d.ytw.ja.replace(/^〜/, '')}」造句${i}` : `${d.ytx.title}・單語「${d.ytw.ja.replace(/^〜/, '')}」`;
  if(d.ytx) return `${d.ytx.title}・第${d.ytSrc+1}句 造句${i+1}`;
  if(d.tango) return (ln.kind==='expr' ? 'いろいろな表現 ' : '單語 ') + (no.lab||'');
  if(d.tangoEx) return '單語例句 ' + (no.lab||'');
  if(d.drill) return `文型 ${d.drill}・${no.lab}`;
  if(isText(d)) return `${d.src.label||'本文'}・${no.lab}`;
  const prac = (FLOW[d.l]||[]).filter(x => !x.drill && !isText(x)), pi = prac.indexOf(d);
  return `實用會話${pi>=0 ? ' '+(pi+1) : ''}・${no.lab}`;
}
function bmList(n){ return Object.keys(BM.items).filter(k => { const it = BM.items[k], x = bmLine(k); return it && it.l === n && x && bmOk(x.d); }).sort((a, b) => bmOrder(a) - bmOrder(b)); }
function bmLatest(n){ let best = null; bmList(n).forEach(k => { if(!best || (BM.items[k].t||0) > (BM.items[best].t||0)) best = k; }); return best; }
function bmLatestAll(){ let best = null; Object.keys(BM.items).forEach(k => { const it = BM.items[k], x = bmLine(k); if(!it || !x || !bmOk(x.d) || it.l !== x.d.l) return; if(!best || (it.t||0) > (BM.items[best].t||0)) best = k; }); return best; }
function bmSet(d, i){
  const key = d.id+':'+i, old = BM.items[key]; let now = Date.now();
  if(old && now <= (old.u||0)) now = (old.u||0) + 1;
  BM.items[key] = {l: d.l, t: now, u: now}; delete BM.tomb[key]; bmSave();
  return !!old;
}
function bmDel(key){ let now = Date.now(); const old = BM.items[key]; if(old && now <= (old.u||0)) now = (old.u||0) + 1; delete BM.items[key]; BM.tomb[key] = now; bmSave(); }
function bmBtn(d, i){
  if(!bmOk(d) || !d.lines[i] || d.lines[i].scene) return '';
  const key = d.id+':'+i, it = BM.items[key], tm = it ? bmTime(it.t) : '';
  const lab = it ? `時間註記 ${tm}（按一下可更新時間或刪除）` : '加上時間註記（記下現在的日期時間）';
  return `<button type="button" class="ibtn s bmbtn${it?' on':''}" data-act="bm" data-d="${d.id}" data-i="${i}" aria-pressed="${it?'true':'false'}" aria-label="${lab}" title="${lab}">🏷${it?`<span class="bmt">${tm}</span>`:''}</button>`;
}
function bmRevHTML(key){
  const x = bmLine(key); if(!x || !bmRev[key]) return '';
  const {ln} = x, ja = ln.ja || '', kana = ln.kana || '';
  return `<div class="bmrev${JW_PICK===key?' jw-pick':''}" data-key="${key}"><div class="ja">${jaHTML(ln)}</div>${kana && kana !== ja ? `<div class="kana">${esc(kana)}</div>` : ''}${ln.zh ? `<div class="zh">${esc(ln.zh)}</div>` : ''}<div class="bmrev-acts">${jwPickBtn(key, true)}</div>${jwHintHTML(key)}</div>`;
}
function bmBarHTML(n, compact){
  if(!LESSON[n]) return '';
  const ks = bmList(n), lt = bmLatest(n);
  if(!ks.length) return compact ? `<div class="bmbar empty" data-bm-bar="${n}" data-bm-compact="1"></div>` : `<div class="bmbar empty" data-bm-bar="${n}"><span class="small mute">🏷 時間註記：在本文、文型、單語的句子按 🏷，就會記下日期時間，可以記很多個，方便下次從那裡繼續。</span></div>`;
  return `<div class="bmbar" data-bm-bar="${n}"${compact?' data-bm-compact="1"':''}>
    <div class="bmnow"><span class="small">🏷 本課 <b>${ks.length}</b> 個時間註記・最新：<b>${esc(bmLabel(lt))}</b>・${esc(bmTime(BM.items[lt].t))}</span>
      <button type="button" class="btn sm" data-act="bmgo" data-k="${esc(lt)}">從最新的繼續</button></div>
    <details class="bmdet"${!compact && ks.length<=4?' open':''}><summary class="small">全部註記（依課內順序，${ks.length}）</summary>
    <ul class="bmul">${ks.map(k => { const x = bmLine(k);
      return `<li class="bmli${k===lt?' latest':''}"><div class="bmrow"><span class="bmlab small">${esc(bmLabel(k))}<span class="mute">・${esc(bmTime(BM.items[k].t))}</span></span>
        <span class="bmacts"><button type="button" class="ibtn s" data-act="play" data-d="${x.d.id}" data-i="${x.i}" aria-label="播放這句" title="播放">🔊</button><button type="button" class="btn sm ghost" data-act="bmrv" data-k="${esc(k)}">${bmRev[k]?'隱藏':'看句子'}</button><button type="button" class="btn sm ghost" data-act="bmgo" data-k="${esc(k)}">跳過去</button></span></div>${bmRevHTML(k)}</li>`; }).join('')}</ul></details>
  </div>`;
}
function bmLessonLine(n){
  const ks = bmList(n); if(!ks.length) return '';
  const lt = bmLatest(n);
  return `<div class="small bmcard">🏷 ${ks.length} 個註記・最新 ${esc(bmLabel(lt))}・${esc(bmTime(BM.items[lt].t))}</div>`;
}
function bmHomeHTML(){
  const k = bmLatestAll(); if(!k) return `<div class="small mute bmhome-hint">🏷 在句子上按 🏷 可以記下練習到哪裡，最新的一個會顯示在這裡。</div>`;
  const x = bmLine(k), n = x.d.l, L = LESSON[n], tm = bmTime(BM.items[k].t);
  if(x.d.yt) return `<div class="card bmhome" role="region" aria-label="最新的時間註記">
    <div class="bmhome-lab small">🏷 最新的時間註記在這裡（${esc(tm)}）</div>
    <a class="bmhome-link" href="${bmHref(x.d)}" data-act="bmgo" data-k="${esc(k)}"><b>▶ YouTube ${esc(x.d.yt.title)}</b><span class="bmhome-kana">（${esc(x.d.yt.kana||'')}）</span><span class="bmhome-loc">・第${x.i+1}句・${esc(tm)} ›</span></a>
    <div class="row" style="margin-top:6px"><button type="button" class="btn sm" data-act="bmgo" data-k="${esc(k)}">從最新的繼續</button></div></div>`;
  return `<div class="card bmhome" role="region" aria-label="最新的時間註記">
    <div class="bmhome-lab small">🏷 最新的時間註記在這裡（${esc(tm)}・本課共 ${bmList(n).length} 個）</div>
    <a class="bmhome-link" href="${bmHref(x.d)}" data-act="bmgo" data-k="${esc(k)}"><b>${lessonLabel(n)} ${esc(L.t)}</b><span class="bmhome-kana">（${esc(L.r||'')}）</span><span class="bmhome-loc">・${esc(bmLabel(k))}・${esc(tm)} ›</span></a>
    <div class="row" style="margin-top:6px"><button type="button" class="btn sm" data-act="bmgo" data-k="${esc(k)}">從最新的繼續</button><a class="btn sm ghost" style="text-decoration:none" href="#/l/${n}">看本課全部註記</a></div></div>`;
}
function bmRefreshBars(){ if(window.ytRefreshMarks) try{ ytRefreshMarks(); }catch(e){} document.querySelectorAll('[data-bm-bar]').forEach(el => { const t = document.createElement('div'); t.innerHTML = bmBarHTML(+el.dataset.bmBar, !!el.dataset.bmCompact); const nn = t.firstElementChild; if(nn){ const det = el.querySelector('details.bmdet'); const nd = nn.querySelector('details.bmdet'); if(det && nd) nd.open = det.open; el.replaceWith(nn); } }); }
function bmCloseAsk(){ document.querySelectorAll('.bmask').forEach(e => e.remove()); bmAsk = null; }
function bmOpenAsk(d, i){
  const key = d.id+':'+i; bmCloseAsk();
  let anchor = document.querySelector(`.line[data-key="${key}"]`); if(!anchor) return;
  const sb = anchor.nextElementSibling; if(sb && sb.classList.contains('srcbox')) anchor = sb;
  const it = BM.items[key]; if(!it) return;
  const el = document.createElement('div'); el.className = 'bmask'; el.dataset.for = key;
  el.innerHTML = `<span class="small">🏷 這句已註記・${esc(bmTime(it.t))}</span><span class="bmacts"><button type="button" class="btn sm" data-act="bmupd" data-k="${esc(key)}">更新時間</button><button type="button" class="btn sm ghost bmdel" data-act="bmdel" data-k="${esc(key)}">刪除</button><button type="button" class="btn sm ghost" data-act="bmcancel">取消</button></span>`;
  anchor.after(el); bmAsk = key;
  const r = el.getBoundingClientRect(); if(r.bottom > innerHeight) el.scrollIntoView({block:'nearest', behavior:'smooth'});
}
function bmRedraw(key){ const x = bmLine(key); if(x) rerenderLine(x.d, x.i, current&&current.type==='review'?{review:true,showId:true}:{}); bmRefreshBars();
  if(x && x.d.tangoEx){ const T = DLG['t'+x.d.l], wi = T ? T.lines.findIndex(l => l.no === x.ln.w) : -1; if(wi >= 0 && document.querySelector(`.line[data-key="${T.id}:${wi}"]`)){ const card = document.querySelector(`.line[data-key="${T.id}:${wi}"]`).closest('.tcard'); const op = card && card.querySelector('details.tex'); const wasOpen = op && op.open; rerenderLine(T, wi, {}); if(op && card.querySelector('details.tex')) card.querySelector('details.tex').open = wasOpen; if(card) syncTexChev(card); } } }
function bmAct(act, b){
  if(act==='bm'){ const d = DLG[b.dataset.d], i = +b.dataset.i, key = d.id+':'+i;
    if(BM.items[key]){ if(bmAsk === key){ bmCloseAsk(); return; } bmOpenAsk(d, i); return; }
    bmCloseAsk(); bmSet(d, i); bmRedraw(key); toast('🏷 已加上時間註記・' + bmTime(BM.items[key].t)); }
  else if(act==='bmupd'){ const key = b.dataset.k, x = bmLine(key); bmCloseAsk(); if(!x) return; bmSet(x.d, x.i); bmRedraw(key); toast('🏷 時間已更新・' + bmTime(BM.items[key].t)); }
  else if(act==='bmdel'){ const key = b.dataset.k; bmCloseAsk(); bmDel(key); bmRedraw(key); toast('🏷 已刪除這個註記'); }
  else if(act==='bmcancel') bmCloseAsk();
  else if(act==='bmrv'){ const k = b.dataset.k; if(bmRev[k]) delete bmRev[k]; else bmRev[k] = 1; bmRefreshBars(); }
  else if(act==='bmgo') bmGo(b.dataset.k);
}
function bmGo(key){
  const x = bmLine(key); if(!x) return;
  const h = bmHref(x.d);
  if(location.hash === h){ bmScroll(key); return; }
  pendingBM = key; location.hash = h;
}
// 跳到那一句：只捲動＋閃一下，不自動顯示文字（先聽再看）；收合中的例句會先展開
function bmScroll(key){
  const el = document.querySelector(`.line[data-key="${key}"]`); if(!el){ toast('找不到這一句（可能被篩選隱藏）'); return; }
  const dt = el.closest('details'); if(dt && !dt.open){ dt.open = true; const c = el.closest('.tcard'); if(c) syncTexChev(c); if(document.querySelector('.tlist')) syncTexAllBtn(); }
  el.scrollIntoView({block:'center'}); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2200);
}
function applyBM(){ const k = pendingBM; pendingBM = null; if(k) bmScroll(k); }
function myRowHTML(d){
  const id = d.myId, it = MY.items[id] || {}, ln = d.lines[0], key = d.id+':0', lv = (reveal[key]||0);
  const kanaLine = ln.kana && ln.kana !== ln.ja ? `<div class="kana">${esc(ln.kana)}</div>` : '';
  const body = lv>=1 ? `<div class="ja">${esc(ln.ja)}</div>${kanaLine}${lv>=2?`<div class="zh">${esc(ln.zh)}${it.pos?` <span class="mypos">${esc(MY_POS[it.pos]||'')}</span>`:''}</div>${ln.note?`<div class="mynote">💡 ${esc(ln.note)}</div>`:''}`:''}` : maskHTML(ln.ja);
  const ed = DLG['mye_'+id];
  const revC = ed ? ed.lines.filter((_, k) => S.unf[ed.id+':'+k]).length : 0;
  const open = ed && texCardOpen(key);
  const ns = DLG['mys_'+id] ? DLG['mys_'+id].lines.length : 0;
  const ctl = ed ? `<span class="texctl"><button type="button" class="texchev${revC?' rev':''}" data-act="texone" aria-expanded="${open?'true':'false'}" aria-label="${open?'收合句子':'展開句子'}" title="${open?'收合句子':'展開句子'}"><span class="texchev-t">例句</span></button>${texRevBadgeHTML(revC)}</span>`
    : (ns && !d.tts) ? '' : `<span class="texctl"><span class="mypend" title="跟我說「我的單語有新字」，就會配上自然語音和 3 句例句">${d.tts?'裝置語音・':''}${ns?'':'例句準備中'}</span></span>`;
  const meta = `<div class="mymeta">加入 ${esc(myTime(it.t))}${ns ? `・出處 ${ns} 句` : ''}${it.ref ? '' : '・自己輸入'}</div>`;
  return `<div class="line srow trow twd myrow${S.unf[key]?' unf':''}" data-key="${key}">${ufHTML(key)}
    <div class="tleft"><div class="tnum">${d.myN||''}</div></div>
    <div class="twbody"><div class="twmain"><div class="stext${lv?'':' masked'}" data-act="rv" data-k="${key}" role="button" tabindex="0" aria-label="${lv>=2?'再點一次隱藏':lv?'顯示中文':'顯示日文'}">${body}</div><div class="twacts">${ctl}<div class="sbtns myctl"><button class="ibtn s" data-act="play" data-d="${d.id}" data-i="0" aria-label="播放" title="播放${d.tts?'（裝置語音）':''}">🔊</button><button class="ibtn s" data-act="rep" data-d="${d.id}" data-i="0" aria-label="重複三次" title="重複三次">🔁</button><button class="ibtn s" data-act="myedit" data-id="${id}" aria-label="修改這個字" title="修改">✏️</button><button class="ibtn s myrm" data-act="myrm" data-id="${id}" aria-label="刪除這個字" title="刪除（要確認兩次）">🗑</button></div></div></div>${meta}</div>
  </div><div class="srcbox sx" id="src-${key.replace(':','_')}" data-for="${key}"></div>`;
}
function myCardHTML(it){
  const id = it.id, d = DLG['my_'+id]; if(!d) return '';
  const ed = DLG['mye_'+id], fd = DLG['myf_'+id];
  const revC = ed ? ed.lines.filter((_, k) => S.unf[ed.id+':'+k]).length : 0;
  const sd = DLG['mys_'+id];
  return `<div class="tcard mycard${revC?' has-exrev':''}" data-my="${id}">${myRowHTML(d)}
    ${sd ? `<div class="mysents"><div class="mysh">出處句子 ${sd.lines.length} 句（課本音檔・先聽再看）</div>${sd.lines.map((_, k) => mySrcRowHTML(sd, k)).join('')}</div>` : ''}
    ${ed ? `<details class="tex"><summary class="texsr">聽力句子</summary><div class="texlines">${ed.lines.map((_, k) => tangoExRowHTML(ed, k)).join('')}</div></details>` : ''}
    ${fd ? vfDetailsHTML(fd.id, (VF_GL[MY_G[it.pos]]||'') + (fd.tts ? '・裝置語音' : '')) : ''}
    ${myFormFor === id && !myFormShown[id] && (myFormShown[id] = 1) ? myFormHTML(it) : ''}</div>`;
}
function mySrcHTML(d, i){
  const it = MY.items[d.myId] || {}, ln = d.lines[i] || {};
  let h = `<div class="src"><div>⭐ <b>我的單語</b>（自己輸入的字，不是課本內容）</div>
    <div style="margin-top:4px"><b>${esc(it.ja||it.kana||'')}</b>${it.ja && it.ja!==it.kana ? `（${esc(it.kana)}）` : ''}＝${esc(it.zh||'')}${it.pos ? ` <em>${esc(MY_POS[it.pos]||'')}</em>` : ''}</div>`;
  if(d.myEx) h += `<div class="small" style="margin-top:4px">例句 ${i+1}：<span class="ja">${ln.furi ? furiHTML(ln.furi) : esc(ln.ja)}</span>${ln.kana ? `<br><span class="mute">${esc(ln.kana)}</span>` : ''}<br>${esc(ln.zh)}</div>`;
  if(d.myForms) h += `<div class="small" style="margin-top:4px">${esc(ln.lab||'')}：${furiHTML(ln.furi)}（${esc(ln.kana)}）</div>`;
  if(it.note) h += `<div class="small srtip">💡 ${esc(it.note)}</div>`;
  return h + `</div>`;
}
function myFormHTML(it){
  it = it || {}; const id = it.id || '';
  const v = k => esc(it[k] || '');
  return `<form class="myform" data-id="${id}" autocomplete="off">
    <div class="myf-h">${id ? '✏️ 修改單語' : '＋ 新增單語'}</div>
    <div class="myf-grid">
      <label><span>日文（漢字，可空白）</span><input name="ja" lang="ja" maxlength="40" placeholder="例：散歩" value="${v('ja')}"></label>
      <label><span>假名（必填）</span><input name="kana" lang="ja" maxlength="40" placeholder="例：さんぽ" value="${v('kana')}"></label>
      <label><span>中文</span><input name="zh" maxlength="80" placeholder="例：散步" value="${v('zh')}"></label>
      <label class="myf-pos"><span>品詞（可不選）</span><select name="pos">${Object.keys(MY_POS).map(k => `<option value="${k}"${(it.pos||'')===k?' selected':''}>${MY_POS[k]}</option>`).join('')}</select></label>
      <label class="myf-wide"><span>備註（可空白）</span><input name="note" maxlength="120" placeholder="例：在哪裡看到、用法" value="${v('note')}"></label>
    </div>
    ${myTagChipsHTML(it.id && MY.items[it.id] ? Object.assign({id: it.id}, MY.items[it.id]) : it)}
    <div class="myf-err" hidden></div>
    <div class="myf-btns"><button type="submit" class="btn sm">儲存</button><button type="button" class="btn sm ghost" data-act="mytts">🔊 試聽</button><button type="button" class="btn sm ghost" data-act="mycancel">取消</button>${id ? `<button type="button" class="btn sm mydel" data-act="mydel" data-id="${id}">🗑 刪除</button>` : ''}</div>
    <div class="small mute">動詞請填辭書形（例：かく、たべる、べんきょうする），選了動詞類別就會有動詞變化練習。</div>
  </form>`;
}
function myFormVals(f){ const g = n => (f.elements[n] && f.elements[n].value || '').trim(); return {ja:g('ja'), kana:g('kana'), zh:g('zh'), note:g('note'), pos:g('pos')}; }
function myCheck(v, id){
  if(!v.kana) return '請填假名。';
  const fromBook = id && MY.items[id] && MY.items[id].ref;   // 課本加入的字（例：何／なに・なん）不檢查寫法
  if(!fromBook && !MineCore.isKana(v.kana)) return '假名欄只能填平假名或片假名。';
  if(!fromBook && v.ja && /[一-龯々〆ヵヶ]/.test(v.ja) && MineCore.furiOf(v.ja, v.kana) == null) return '日文和假名對不起來，請再檢查一次（例：散歩／さんぽ）。';
  if(MY_G[v.pos] && !MineCore.conjugate(v.ja, v.kana, MY_G[v.pos])) return '這個動詞類別和字尾對不起來；動詞請填辭書形（I 類：～う段，II 類：～る，III 類：～する／くる）。';
  const dup = Object.keys(MY.items).find(k => k !== id && MY.items[k].kana === v.kana && (MY.items[k].ja||'') === v.ja);
  if(dup) return '「我的單語」裡已經有這個字了。';
  return '';
}
function mySubmit(f){
  const id0 = f.dataset.id || '', v = myFormVals(f), err = myCheck(v, id0), srcKey = f.dataset.src || '';
  const eb = f.querySelector('.myf-err');
  if(err){
    if(srcKey && err.indexOf('已經有這個字') >= 0){
      const dup = Object.keys(MY.items).find(k => k !== id0 && MY.items[k].kana === v.kana && (MY.items[k].ja||'') === v.ja);
      if(dup){ myAddWord({ja: v.ja, kana: v.kana, zh: MY.items[dup].zh, ref: MY.items[dup].ref||''}, srcKey); jwEndPick(); return; }
    }
    if(eb){ eb.textContent = err; eb.hidden = false; } return;
  }
  const now = Date.now(), id = id0 || MineCore.newId(), old = MY.items[id] || {};
  const it = {ja: v.ja, kana: v.kana, zh: v.zh, t: old.t || now, u: now};
  if(v.note) it.note = v.note; if(v.pos) it.pos = v.pos;
  ['ref', 'src', 'tg'].forEach(k => { if(old[k] != null) it[k] = old[k]; });
  if(srcKey){ it.src = it.src || {}; if(!it.src[srcKey] || it.src[srcKey].on === 0) it.src[srcKey] = {t: (it.src[srcKey]&&it.src[srcKey].t) || now, u: now, on: 1}; }
  const pick = dim => [...f.querySelectorAll(`.mytagrow[data-dim="${dim}"] .mytag.on`)].map(b => b.dataset.v);
  const selC = pick('cat'), selU = pick('use');
  const autoG = myTags(Object.assign({}, it, {tg: null}));
  const same = (a, b) => a.slice().sort().join(',') === b.slice().sort().join(',');
  if(old.tg || !same(selC, autoG.cat) || !same(selU, autoG.use)) it.tg = {c: selC.join(','), u: selU.join(','), t: now};
  MY.items[id] = it; delete MY.tomb[id];
  myFormFor = null; mySave(); myRegister();
  toast(id0 ? '已更新' : '已加入「我的單語」' + (srcKey ? '（連同這一句）' : ''));
  if(f.closest('.jwbox')){ jwEndPick(); myPaintStars(); return; }
  myRerender();
}
function myDelete(id){
  if(!MY.items[id]) return;
  delete MY.items[id]; MY.tomb[id] = Date.now();
  const pre = ['my_'+id+':', 'mye_'+id+':', 'myf_'+id+':', 'mys_'+id+':'];
  ['unf', 'review'].forEach(kind => Object.keys(S[kind]||{}).forEach(k => { if(pre.some(p => k.startsWith(p))){ if(window.SyncMerge) SyncMerge.tomb(S, kind, k); delete S[kind][k]; } }));
  save(); myFormFor = null; myClearRev(id); delete MYV.qk[id]; mySave(); myRegister(); toast('已刪除'); myPaintStars(); myRerender();
}
function myRerender(){ if(current && current.type==='mine'){ const y = scrollY; keepReveal = true; try{ viewMine(); } finally { keepReveal = false; } window.scrollTo(0, y); } }
function myExport(){
  const data = {app:'nh-study', kind:'mine', v:1, exportedAt:new Date().toISOString(), items: myList()};
  const txt = JSON.stringify(data, null, 1);
  try{ const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([txt], {type:'application/json'}));
    a.download = 'nh-study-mine-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '.json'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }catch(e){}
  if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(() => toast(`已匯出 ${data.items.length} 個字（已下載 JSON，也複製到剪貼簿）`), () => toast(`已匯出 ${data.items.length} 個字（已下載 JSON）`));
  else toast(`已匯出 ${data.items.length} 個字（已下載 JSON）`);
}
function myView(){
  const all = myList();
  const lessons = [...new Set([].concat(...all.map(myLessons)))].sort((x, y) => (x === 'yt' ? 99 : x) - (y === 'yt' ? 99 : y));
  const flv = f => f === 'Lyt' ? 'yt' : +f.slice(1);   // v3.61 YouTube 出處也可以篩選
  if(MYV.filter !== 'all' && MYV.filter !== 'typed' && !lessons.includes(flv(MYV.filter))) MYV.filter = 'all';
  let L = all.filter(it => MYV.filter === 'all' ? true : MYV.filter === 'typed' ? !it.ref : myLessons(it).includes(flv(MYV.filter)));
  if(MYV.sort === 'old') L = L.slice().sort((x, y) => (x.t||0) - (y.t||0));
  else if(MYV.sort === 'kana') L = L.slice().sort((x, y) => String(x.kana||'').localeCompare(String(y.kana||''), 'ja'));
  const G = MYV.pg ? MYV.pg.split(':') : null;
  const LP = G ? L.filter(it => myGroupKeys(it, G[0]).includes(G[1])) : L;
  return {all, L, lessons, LP};
}
function mySeg(act, cur, opts){ return `<span class="seg myseg">${opts.map(([v, lab]) => `<button type="button" class="${cur===v?'on':''}" data-act="${act}" data-v="${v}" aria-pressed="${cur===v}">${esc(lab)}</button>`).join('')}</span>`; }
function myPracticeHTML(L){
  if(!L.length) return '';
  const n = L.length, qi = ((MYV.qi % n) + n) % n, it = L[qi], id = it.id, d = DLG['my_'+id]; if(!d) return '';
  d.myN = qi + 1;
  const sd = DLG['mys_'+id], ed = DLG['mye_'+id];
  let sent = '', ns = 0;
  if(sd){ ns = sd.lines.length; let k = MYV.qk[id]; if(k == null || k >= ns){ k = Math.floor(Math.random() * ns); MYV.qk[id] = k; } sent = `<div class="mysents">${mySrcRowHTML(sd, k)}</div>`; }
  else if(ed){ ns = ed.lines.length; let k = MYV.qk[id]; if(k == null || k >= ns){ k = Math.floor(Math.random() * ns); MYV.qk[id] = k; } sent = `<div class="mysents"><div class="mysh">例句</div>${tangoExRowHTML(ed, k)}</div>`; }
  else sent = `<div class="small mute mynos">這個字還沒有句子（在單語或例句按 ☆ 加入，或跟我說幫你配例句）。</div>`;
  const lab = myLessons(it).map(l => lessonLabel(l)).join('・') || '自己輸入';
  return `<div class="card mypq" data-my="${id}">
    <div class="mypq-h"><b>${qi+1} / ${n}</b><span class="small mute">・${esc(lab)}・加入 ${esc(myTime(it.t))}</span></div>
    <div class="small mute">先按 🔊 聽，想一想意思，再點灰條：第 1 次日文＋假名、第 2 次中文。</div>
    <div class="tlist timg-sm mylist"><div class="tcard mycard">${myRowHTML(d)}${sent}</div></div>
    <div class="mypq-btns"><button type="button" class="btn sm ghost" data-act="myprev">◀ 上一個</button><button type="button" class="btn sm" data-act="mynext">下一個 ▶</button>${ns > 1 ? `<button type="button" class="btn sm ghost" data-act="myswap">🔀 換一句</button>` : ''}<button type="button" class="btn sm ghost mydel" data-act="myrm" data-id="${id}">🗑 刪除</button></div>
  </div>`;
}
function myPgBar(LP){
  if(!MYV.pg) return '';
  const [dim, k] = MYV.pg.split(':');
  return `<div class="mypgbar">🎧 只練習 ${MY_DIM[dim]}「${esc(myGroupLabel(dim, k))}」（${LP.length} 個字）<button type="button" class="btn sm ghost" data-act="mygpr" data-g="">✕ 練習全部</button></div>${LP.length ? '' : '<div class="card small mute">這一組現在沒有字。</div>'}`;
}
function myGroupsHTML(L, dim){
  const by = {}; L.forEach(it => myGroupKeys(it, dim).forEach(k => { (by[k] = by[k] || []).push(it); }));
  const ks = myGroupOrder(dim).filter(k => by[k] && by[k].length);
  const multi = dim !== 'pos' && L.some(it => myGroupKeys(it, dim).length > 1);
  return `<p class="small mute mygrp-lead">依${MY_DIM[dim]}分成 ${ks.length} 組${multi ? '・同一個字可能出現在好幾組' : ''}。按組名展開；「🎧 練習這組」只練這一組。</p>` + ks.map(k => {
    const g = dim+':'+k, open = MYV.open[g] != null ? MYV.open[g] : ks.length <= 2;
    return `<details class="mygrp" data-g="${g}"${open ? ' open' : ''}><summary><span class="mygrp-t">${esc(myGroupLabel(dim, k))}</span><span class="mygrp-n">${by[k].length}</span><button type="button" class="btn sm ghost mygpr" data-act="mygpr" data-g="${g}">🎧 練習這組</button></summary>
      ${k === '_' ? `<div class="small mute mygrp-hint">${dim === 'pos' ? '' : '這些字還沒有' + MY_DIM[dim] + '：按 ✏️ 就能點選' + MY_DIM.cat + '和' + MY_DIM.use + '。'}</div>` : ''}
      <div class="tlist timg-sm mylist" data-blk>${by[k].map(myCardHTML).join('')}</div></details>`;
  }).join('');
}
function viewMine(){
  myFormShown = {};
  renderSide('mine'); current = {type:'mine'}; if(!keepReveal) reveal = {};
  myRegister();
  const {all, L, lessons, LP} = myView();
  L.forEach((it, n) => { const d = DLG['my_'+it.id]; if(d) d.myN = n+1; });
  const pend = all.filter(it => DLG['my_'+it.id] && (DLG['my_'+it.id].tts || (!DLG['mye_'+it.id] && !DLG['mys_'+it.id]))).length;
  const nsent = all.reduce((a, it) => a + (DLG['mys_'+it.id] ? DLG['mys_'+it.id].lines.length : 0), 0);
  const signed = window.NhSync && NhSync.configReady && NhSync.configReady();
  const prac = MYV.mode === 'practice';
  const tools = all.length ? `<div class="mytools">
      ${mySeg('mymode', MYV.mode, [['list', '📋 清單'], ['practice', '🎧 練習（一次一個字）']])}
      ${prac ? '' : mySeg('mygroup', MYV.group, [['none', '不分組'], ['pos', '依詞性'], ['cat', '依分類'], ['use', '依用途']])}
      ${mySeg('mysort', MYV.sort, [['new', '最新加入'], ['old', '最早加入'], ['kana', '五十音']])}
      ${(lessons.length || all.some(it => !it.ref)) ? mySeg('myfilter', MYV.filter, [['all', '全部']].concat(lessons.map(l => ['L'+l, lessonLabel(l)])).concat(all.some(it => !it.ref) ? [['typed', '自己輸入']] : [])) : ''}
    </div>` : '';
  $('#view').innerHTML = `
  <div class="lhead-block">
  <div class="crumb"><a href="#/">首頁</a> › 我的單語</div>
  <h1>⭐ 我的單語</h1>
  <div class="lhead-sub"><span class="kana">わたしのたんご</span><span class="lhead-zh">自己加的字・和課本單語分開放</span></div>
  <div class="player lhead-bar">
    ${L.length ? `<button class="btn sm" id="playAllBtn">▶ ${prac ? '播放這個字和句子' : '全部播放'}</button>` : ''}${speedSegHTML()}
    <button type="button" class="btn sm alt" data-act="myadd">＋ 新增單語</button>
    ${all.length ? `<button type="button" class="btn sm ghost" data-act="myexport" title="下載成 JSON 檔（也會複製到剪貼簿）">⤓ 匯出</button>` : ''}
  </div></div>
  ${myFormFor === '' ? `<div class="card myformcard">${myFormHTML(null)}</div>` : ''}
  ${all.length ? `<p class="small mute mylead">共 ${all.length} 個字${nsent ? `・${nsent} 句出處句子` : ''}。先聽，再點灰條：第 1 次顯示日文＋假名、第 2 次加中文。在單語、例句列上按 ☆，或在本文、實用會話的 🙋 出處裡按 ☆，就能把字連同那一句加進來；同一個字可以從很多句子加入。已顯示的句子先按「＋字」，再點其中一個單字（例如「歴史（れきし）」），就可以只把那個字加進來。左邊打勾是加入複習清單，不是我的單語。${pend ? `有 ${pend} 個字還沒配自然語音或例句（先用裝置內建語音）。` : ''}</p>
  ${tools}
  ${!L.length ? `<div class="card small mute">這個篩選裡沒有字。</div>` : prac ? myPgBar(LP) + myPracticeHTML(LP) : MYV.group !== 'none' ? myGroupsHTML(L, MYV.group) : `<div class="tlist timg-sm mylist" data-blk><div class="blkbar">${blkBtn(false)}</div>${L.map(myCardHTML).join('')}</div>`}`
  : (myFormFor === '' ? '' : `<div class="card myempty"><div class="myempty-ic">⭐</div><div><b>還沒有自己的單語</b><div class="small mute">三種加法：① 在單語或例句按 ☆（也可以在本文、實用會話按 🙋 後再按 ☆），會連同那一句一起存；② 已顯示的句子先按「＋字」，再點其中一個單字（例如「歴史（れきし）」），就可以只把那個字加進來；③ 課本以外看到、聽到的新字，按「＋ 新增單語」輸入日文、假名、中文。左邊打勾是加入複習清單，不會進到這裡。</div></div></div>`)}
  <p class="small mute myprivacy">🔒 這些字存在這台裝置；${signed ? '登入同步後也會存到你自己的帳號，其他同學看不到。' : '其他同學看不到。'}</p>`;
  const pb = $('#playAllBtn');
  if(pb) pb.onclick = () => { if(curPlaying){ stopAll(); setPlaying(null); return; }
    if(prac){ const n = LP.length; if(!n) return; const it = LP[((MYV.qi % n) + n) % n], items = [{d: DLG['my_'+it.id], i: 0}], k = MYV.qk[it.id];
      if(DLG['mys_'+it.id]) items.push({d: DLG['mys_'+it.id], i: k||0}); else if(DLG['mye_'+it.id]) items.push({d: DLG['mye_'+it.id], i: k||0});
      playSeqMix(items.filter(x => x.d && x.d.lines[x.i]), 900); return; }
    playSeqMix(myView().L.map(it => ({d: DLG['my_'+it.id], i: 0})).filter(x => x.d), 900); };
  const f = document.querySelector('form.myform'); if(f && !keepReveal){ const inp = f.querySelector(f.dataset.id ? 'input[name="zh"]' : 'input[name="ja"]'); if(inp) setTimeout(() => inp.focus({preventScroll:true}), 30); }
}
document.addEventListener('toggle', e => { const d = e.target; if(d && d.classList && d.classList.contains('mygrp')) MYV.open[d.dataset.g] = d.open; }, true);
document.addEventListener('submit', e => { const f = e.target.closest && e.target.closest('form.myform'); if(!f) return; e.preventDefault(); mySubmit(f); });
function myAct(act, b){
  if(act==='myadd'){ myFormFor = ''; myRerender(); const f = document.querySelector('form.myform'); if(f){ f.scrollIntoView({block:'nearest'}); const i = f.querySelector('input[name="ja"]'); if(i) i.focus({preventScroll:true}); } }
  else if(act==='myedit'){ myFormFor = (myFormFor === b.dataset.id) ? null : b.dataset.id; myRerender(); }
  else if(act==='mycancel'){ if(b.closest && b.closest('.jwbox')){ jwEndPick(); return; } myFormFor = null; myRerender(); }
  else if(act==='mydel' || act==='myrm') myArm(b, b.dataset.id, b.classList.contains('ibtn') ? '再按一次' : '確定刪除？再按一次');
  else if(act==='mydelok'){ document.querySelectorAll('.myask').forEach(x => x.remove()); myDelete(b.dataset.id); }
  else if(act==='mydelno'){ document.querySelectorAll('.myask').forEach(x => x.remove()); }
  else if(act==='mystar') myStarTap(b);
  else if(act==='mysrm') mySrcRemoveTap(b);
  else if(act==='mygo') bmGo(b.dataset.k);
  else if(act==='mygroup'){ MYV.group = b.dataset.v; viewMine(); }
  else if(act==='mygpr'){ MYV.pg = b.dataset.g || ''; MYV.mode = MYV.pg ? 'practice' : MYV.mode; MYV.qi = 0; stopAll(); reveal = {}; viewMine(); window.scrollTo(0, 0); }
  else if(act==='mytag'){
    const row = b.closest('.mytagrow');
    if(row && row.dataset.dim === 'pos'){
      const on = !b.classList.contains('on');
      row.querySelectorAll('.mytag').forEach(x => { const is = on && x===b; x.classList.toggle('on', is); x.setAttribute('aria-pressed', is); });
      const sel = b.closest('form') && b.closest('form').querySelector('select[name="pos"]');
      if(sel) sel.value = on ? (b.dataset.v||'') : '';
    } else {
      const on = !b.classList.contains('on'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    }
  }
  else if(act==='mysort'){ MYV.sort = b.dataset.v; MYV.qi = 0; viewMine(); }
  else if(act==='myfilter'){ MYV.filter = b.dataset.v; MYV.qi = 0; viewMine(); }
  else if(act==='mymode'){ MYV.mode = b.dataset.v; if(MYV.mode === 'list') MYV.pg = ''; MYV.qi = 0; stopAll(); viewMine(); }
  else if(act==='mynext' || act==='myprev'){ stopAll(); MYV.qi += act==='mynext' ? 1 : -1; reveal = {}; viewMine(); }
  else if(act==='myswap'){ const card = b.closest('[data-my]'), id = card && card.dataset.my; if(id){ const sd = DLG['mys_'+id] || DLG['mye_'+id], n = sd ? sd.lines.length : 0; if(n > 1){ MYV.qk[id] = ((MYV.qk[id]||0) + 1) % n; Object.keys(reveal).forEach(k => { if(k.startsWith(sd.id+':')) delete reveal[k]; }); myRerender(); } } }
  else if(act==='mytts'){ const f = b.closest('form.myform'); const v = f && myFormVals(f); if(v && (v.kana||v.ja)){ stopAll(); speakTTS(v.kana || v.ja, playToken); } else toast('先填假名'); }
  else if(act==='myexport') myExport();
}
/* 綜合聽力測驗（v3.26）：句庫 BOOK.mix（mix.js，首屏之後再載入）→ 虛擬對話 mx，音檔 audio/mx_<i>.mp3，複習 key mx:<i>（append-only，走既有同步） */
let MIX = [];
let MXF = {};
const MIX_LV = {e:'簡單', m:'中等', h:'難'};
function registerMix(){
  MIX = B.mix || [];
  MXF = B.mixForms || {};
  if(MIX.length) DLG.mx = {id:'mx', l:0, mix:true, title:'綜合聽力測驗', scene:'', sp:{A:{name:'綜合', voice:'f'}},
    lines: MIX.map((x, i) => ({s:'A', ja:x.ja, furi:x.furi, kana:x.kana, zh:x.zh, say:x.say, g:x.g||[], v:[], mx:x, lab:`${x.l?`第${x.l}課`:'入門'}・${MIX_LV[x.lv]||'中等'}・#${i+1}`}))};
}
registerMix();
async function ensureMix(){
  if(!(B.mix && B.mix.length)) await loadScript('mix.js');
  registerMix();
}
// 課本頁序：每課依課本頁面順序交錯排列「本文」與「文型」，同一頁先出現者在前；實用會話（自編）放最後
const GFIRST = {'1-3':1, '7-5':1, '15-3':1, '15-4':1}; // 這兩頁課本是「文型」印在「本文」上面（p.26、p.93）
function flowOf(n){
  const it = [];
  B.dialogues.filter(d=>d.l===n && d.src).forEach(d => it.push({d, pg:d.src.page, w:1}));
  Object.keys(DRILL).filter(k=>DRILL[k].l===n).forEach(k => it.push({d:DRILL[k], pg:B.grammar[k].pg, w:GFIRST[k]?0:2}));
  it.forEach((x,i)=>x.i=i); it.sort((a,b)=>a.pg-b.pg || a.w-b.w || a.i-b.i);
  return it.map(x=>x.d).concat(B.dialogues.filter(d=>d.l===n && !d.src));
}
const FLOW = {}; B.lessons.forEach(l => FLOW[l.n] = flowOf(l.n));
const FLOW_ALL = [].concat(...Object.keys(FLOW).sort((a,b)=>a-b).map(n=>FLOW[n]));
const flowNav = d => { const p = FLOW_ALL.indexOf(d); return {prev: FLOW_ALL[p-1], next: FLOW_ALL[p+1]}; };
const flowName = d => d.drill ? gLabel(d.drill) : d.src ? `第${d.l}課 ${d.src.label}「${d.title}」` : `實用會話 ${d.id}「${d.title}」`;
function flowHref(d){ return d.drill ? `#/g/${d.drill}` : `#/d/${d.id}`; }
function flowShortName(d){
  if(d.drill){
    const g = B.grammar[d.drill] || {};
    const n = String(d.drill.split('-')[1] || '');
    const t = g.t || g.p || '';
    const m = t.match(/【([^】]+)】/);
    let pat = m ? `【${m[1]}】` : (g.p || t);
    if(pat.length > 30) pat = pat.slice(0, 29) + '…';
    if(String(d.drill).startsWith('0-')) return (/^[0-9]/.test(n) ? `入門・文型${n} ` : '入門 ') + pat;
    return `文型${n} ${pat}`;
  }
  if(d.src) return `${d.src.label} ${d.title}`.trim();
  return `實用會話 ${d.title||d.id}`;
}
function nextLessonOf(n){
  const ls = B.lessons, i = ls.findIndex(l => l.n===n);
  return (i>=0 && ls[i+1]) ? ls[i+1] : null;
}
function flowNextInLesson(d){
  const fl = FLOW[d.l] || [], i = fl.indexOf(d);
  if(i < 0) return {prev:null, next:null, end:false};
  return {prev: i>0 ? fl[i-1] : null, next: fl[i+1] || null, end: i===fl.length-1};
}
function lessonEndHTML(n){
  const nxt = nextLessonOf(n);
  const nxtLab = nxt ? (nxt.n===0 ? '入門' : `第${nxt.n}課 ${nxt.t}`) : '';
  return `<div class="qend">
    <div class="qend-t">🎉 本課結束</div>
    <div class="small mute">本課的課本內容和實用會話都聽完了。</div>
    <div class="row qend-btns">
      <a class="btn alt" style="text-decoration:none" href="#/l/${n}">回到本課</a>
      ${nxt?`<a class="btn qend-next" style="text-decoration:none" href="#/l/${nxt.n}">下一課：${esc(nxt.n===0?'入門':`第${nxt.n}課`)} ▶${nxt.t?`<span class="qend-sub">${esc(nxt.t)}</span>`:''}</a>`:`<a class="btn alt" style="text-decoration:none" href="#/">回到首頁</a>`}
    </div>
  </div>`;
}
function nextItemBtnHTML(next){
  if(!next) return '';
  return `<a class="btn qnext" style="text-decoration:none" href="${flowHref(next)}">下一個：${esc(flowShortName(next))} ▶</a>`;
}
function quizNavHTML(scope){
  if(!scope || scope==='review') return '';
  if(scope[0]==='L') return lessonEndHTML(+scope.slice(1));
  const d = DLG[scope]; if(!d) return '';
  if(d.tango){ const next = (FLOW[d.l]||[])[0]; return nextItemBtnHTML(next); }
  if(d.tangoEx || d.split || d.situ) return '';
  const {next, end} = flowNextInLesson(d);
  if(end) return lessonEndHTML(d.l);
  return nextItemBtnHTML(next);
}
function flowNavHTML(d){
  const {prev, next, end} = flowNextInLesson(d);
  return `<div class="row flownav">${prev?`<a class="btn ghost" style="text-decoration:none" href="${flowHref(prev)}">‹ 上一項</a>`:''}${nextItemBtnHTML(next)}</div>${end?lessonEndHTML(d.l):''}`;
}
const UNCERTAIN = {};
const isText = d => !!d.src;
const srcTag = d => d.src ? `課本原文・${d.src.label}・p.${d.src.page}` : '實用會話（自編）';

/* ---------------- audio ---------------- */
const audio = new Audio(); audio.preload = 'auto';
let jaVoice = null, ttsReady = false, playToken = 0, curPlaying = null;
function loadVoices(){
  if(!('speechSynthesis' in window)) return;
  const vs = speechSynthesis.getVoices();
  const ja = vs.filter(v => /^ja(-|_|$)/i.test(v.lang));
  jaVoice = ja.find(v=>/Kyoko|Otoya|Nanami|Google/i.test(v.name)) || ja[0] || null;
  ttsReady = vs.length > 0;
}
if('speechSynthesis' in window){ loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }
let unlocked = false;
function unlock(){
  if(unlocked) return; unlocked = true;
  // iOS: prime speech synthesis + audio element within a user gesture
  try{ if('speechSynthesis' in window){ const u = new SpeechSynthesisUtterance(''); u.volume=0; speechSynthesis.speak(u); } }catch(e){}
}
document.addEventListener('touchend', unlock, {passive:true}); document.addEventListener('click', unlock);

function stopAll(){
  playToken++;
  if(window.ytHalt) try{ ytHalt(); }catch(e){}
  try{ audio.pause(); }catch(e){}
  audio.onended = audio.onerror = null;
  if('speechSynthesis' in window) try{ speechSynthesis.cancel(); }catch(e){}
  setPlaying(null);
}
function setPlaying(key){
  curPlaying = key;
  document.querySelectorAll('.line.playing,.dline.playing,.vfrow.playing').forEach(e=>e.classList.remove('playing'));
  document.querySelectorAll('.ytfrow.playing').forEach(e => e.classList.remove('playing')); if(key){ const f = document.querySelector(`.ytfrow[data-key="${key}"]`); if(f) f.classList.add('playing'); }
  if(key){ const r = document.querySelector(`.vfrow[data-key="${key}"]`); if(r){ r.classList.add('playing'); const dt = r.closest('details'); if(dt && !dt.open) dt.open = true; const t = r.getBoundingClientRect().top; if(t > innerHeight-80 || t < 90) r.scrollIntoView({block:'center', behavior:'smooth'}); } }
  document.querySelectorAll('[data-act="dall"]').forEach(b => b.textContent = key && key.startsWith(b.dataset.d+':') ? '⏹ 停止' : '▶ 全部播放');
  if(key){ const el = document.querySelector(`.line[data-key="${key}"]`) || document.querySelector(`.dline[data-key="${key}"]`); const dt = el && el.closest('details'); if(dt && !dt.open) dt.open = true; const card = el && el.closest('.tcard'); if(card){ syncTexChev(card); syncTexAllBtn(); } if(el){ el.classList.add('playing'); if(el.getBoundingClientRect().top > innerHeight-120 || el.getBoundingClientRect().top < 100) el.scrollIntoView({block:'center', behavior:'smooth'}); } }
  const pb = $('#playAllBtn'); if(pb) pb.textContent = key ? '⏹ 停止' : '▶ 全部播放';
  document.querySelectorAll('[data-act="vfall"]').forEach(b => b.textContent = key && key.startsWith(b.dataset.j+':') ? '⏹ 停止' : '▶ 依序播放');
  const np = $('#nowPlaying'); if(np){ const [id,i] = (key||'').split(':'); const d = DLG[id]; np.textContent = d ? `▶ ${d.mine ? '我的單語' : d.vf ? '動詞變化' : d.mix ? '綜合聽力測驗' : d.tangoEx ? `第${d.l}課 單語例句` : d.tango ? `第${d.l}課 單語 p.${d.lines[+i]&&d.lines[+i].pg||''}` : d.drill ? (d.l ? `第${d.l}課・文型${d.drill.split('-')[1]} p.${B.grammar[d.drill].pg}` : `入門・${B.grammar[d.drill].p} p.${B.grammar[d.drill].pg}`) : d.situ ? `場合使用（課外）第${d.l}課 ${d.src.label}` : d.src ? `第${d.l}課 ${d.src.label} p.${d.src.page}` : `實用會話 ${d.id}`}・${lineNo(d,+i).lab}` : ''; } // no Japanese text here: listening first
}
function speakTTS(text, token){
  return new Promise(res => {
    if(!('speechSynthesis' in window)){ toast('此裝置不支援語音'); return res(); }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP'; if(jaVoice) u.voice = jaVoice; u.rate = spdEq(S.speed, 0.7) ? 0.7 : spdEq(S.speed, 0.85) ? 0.85 : 0.95;
    let done = false; const fin = () => { if(!done){ done = true; res(); } };
    u.onend = fin; u.onerror = fin;
    speechSynthesis.speak(u);
    // safety: some Android builds never fire onend
    setTimeout(fin, 1500 + text.length * 450 / (spdEq(S.speed, 0.7) ? 0.7 : spdEq(S.speed, 0.85) ? 0.85 : 1));
  });
}
function playMP3(src, token){
  return new Promise((res, rej) => {
    audio.onended = () => res();
    audio.onerror = () => rej(new Error('audio error'));
    const rate = spdRate();
    audio.preservesPitch = true;
    if('webkitPreservesPitch' in audio) audio.webkitPreservesPitch = true;
    if('mozPreservesPitch' in audio) audio.mozPreservesPitch = true;
    audio.onloadedmetadata = () => { audio.playbackRate = rate; audio.defaultPlaybackRate = rate; };
    audio.src = src; audio.playbackRate = rate; audio.defaultPlaybackRate = rate;
    const p = audio.play();
    if(p && p.catch) p.catch(rej);
  });
}
async function playLine(d, i, token){
  if(token === undefined){ stopAll(); token = playToken; }
  const key = d.id + ':' + i; setPlaying(key);
  const ln = d.lines[i];
  const ytx = d.yt ? {d, i} : (ln && ln.srcKey && /^yt_/.test(ln.srcKey) ? bmLine(ln.srcKey) : null);
  if(ytx){ const ok = window.ytPlayLine ? await ytPlayLine(ytx.d, ytx.i, token, key) : false; if(token !== playToken) return false; setPlaying(null); return ok; }
  if(S.engine === 'mp3' && !d.tts){
    try{ await playMP3(`${ln.au || `audio/${d.id}_${i}`}${spdSlow()?'_s':''}.mp3`, token); }
    catch(e){ if(token !== playToken) return false; toast('MP3 載入失敗，改用裝置語音'); await speakTTS(ln.say||ln.ja, token); }
  } else { await speakTTS(ln.say||ln.ja, token); }
  if(token !== playToken) return false;
  setPlaying(null); return true;
}
const wait = ms => new Promise(r=>setTimeout(r, ms));
async function playSeq(d, idxs, gap=700, repeat=1){
  stopAll(); const token = playToken;
  for(const i of idxs){ for(let r=0;r<repeat;r++){
    if(token!==playToken) return false;
    const ok = await playLine(d, i, token); if(!ok) return false;
    await wait(repeat>1 ? 900 : gap);
  }}
  if(token===playToken) setPlaying(null);
  return token===playToken;
}
async function playSeqMix(items, gap=700, repeat=1){
  stopAll(); const token = playToken;
  for(const it of items){ for(let r=0;r<repeat;r++){
    if(token!==playToken) return false;
    const ok = await playLine(it.d, it.i, token); if(!ok) return false;
    await wait(repeat>1 ? 900 : gap);
  }}
  if(token===playToken) setPlaying(null);
  return token===playToken;
}
function tangoPlayItems(d){
  const ex = DLG['t'+d.l+'e'];
  const items = [];
  d.lines.forEach((ln, i) => {
    items.push({d, i});
    if(ex && ln.kind !== 'expr'){
      ex.lines.forEach((el, ei) => { if(el.w === ln.no) items.push({d:ex, i:ei}); });
    }
  });
  return items;
}

/* ---------------- helpers ---------------- */
function lessonLabel(l){ return l==='yt' ? '▶ YouTube' : l===0 ? '入門' : `第${l}課`; }
// 文型標籤【…】另外上色
function patHTML(t){ return esc(t).replace(/【([^】]*)】/g, '<span class="gpat">【$1】</span>'); }
// 沒有【】的文型（標題本身就是句型，例如「動詞 て形」）：整個標題上色；入門（主題，不是句型）不上色
function gPatHTML(k, str){ const g = B.grammar[k], t = g ? (g.t || g.p) : ''; let h = patHTML(str);
  if(g && k[0] !== '0' && t && !/【/.test(t)) h = h.replace(esc(t), `<span class="gpat">${esc(t)}</span>`); return h; }
function gLabel(key){
  const g = B.grammar[key]; if(!g) return key;
  const [l,n] = key.split('-');
  return (l==='0' ? `入門・${g.p}` : `第${l}課・文型${n} ${g.t||g.p}`) + (g.pg ? ` p.${g.pg}` : '');
}
function vLabel(w){ const v = B.vocab[w]; if(!v) return ''; return v.l==='補' ? '補充單字' : lessonLabel(v.l); }
function drillSrcHTML(d, i){
  const ln = d.lines[i], k = d.drill, g = B.grammar[k];
  let h = `<div class="src"><div>📖 <b>出處</b>：《${esc(B.title)}》${gPatHTML(k, gLabel(k))}</div>`;
  h += `<div style="margin-top:4px"><span class="tag txt">課本原文</span> ${patHTML(gLabel(k).replace(/ p\.\d+$/,''))}・<b>p.${ln.pg||g.pg}</b>${lineNo(d,i).pre?`・${esc(lineNo(d,i).pre)}`:''}・${esc(lineNo(d,i).lab)}</div>`;
  h += `<div style="margin:4px 0"><div class="small">${esc(g.zh)}</div></div>`;
  if(ln.x && ln.x.length) h += `<div class="srch"><b>補充單字</b></div><div class="vocab">${ln.x.map(e=>`<span>${esc(e.w)}（${esc(e.r)}）＝${esc(e.zh)} <em>補充單字</em></span>`).join('')}</div>`;
  return h + `<div class="row" style="margin-top:8px"><a class="btn sm ghost" style="text-decoration:none" href="#/g/${k}">🎧 這個文型的全部練習 ›</a></div></div>`;
}
function drillLineHTML(d, i){
  return `<div class="dline" data-key="${d.id}:${i}" data-d="${d.id}" data-i="${i}" data-lv="0"><button class="ibtn" data-act="play" data-d="${d.id}" data-i="${i}" aria-label="播放這句">🔊</button><div class="dtext">${drillTextHTML(d, i, 0)}</div></div>`;
}
function drillTextHTML(d, i, lv){
  const ln = d.lines[i];
  if(lv<1) return `<button class="hiddenText" data-act="drv">👂 先聽聽看… 點這裡顯示日文</button>`;
  let h = `<div class="small mute">p.${ln.pg} ${esc(ln.tag||'')}</div><div class="ja">${jaHTML(ln)}</div>${S.showKana?`<div class="kana">${esc(ln.kana)}</div>`:''}`;
  if(lv<2) return h + `<button class="btn sm ghost" data-act="drv">顯示中文</button>`;
  h += `<div class="zh">${esc(ln.zh)}</div>`;
  if(ln.x && ln.x.length) h += `<div class="small mute">補充單字：${ln.x.map(e=>esc(e.w+'（'+e.r+'）＝'+e.zh)).join('、')}</div>`;
  return h + `<button class="btn sm ghost" data-act="drv">隱藏</button>`;
}
function drillsHTML(keys, skip){
  keys = keys.filter(k => DRILL[k] && k !== skip); if(!keys.length) return '';
  return `<div class="drills"><div style="margin-top:10px"><b>🎧 同文型聽力練習</b> <span class="small mute">課本文型例句（標頁碼），先聽，再點開日文、中文</span></div>` + keys.map((k, n) => { const d = DRILL[k];
    return `<details class="drill" data-blk ${n===0?'open':''}><summary>${gPatHTML(k, gLabel(k))}（${d.lines.length} 句）</summary>
    <div class="row drillbar"><button class="btn sm" data-act="dall" data-d="${d.id}">▶ 全部播放</button>${speedSegHTML()}<a class="btn sm ghost" style="text-decoration:none" href="#/q/${d.id}">✏️ 小測驗</a><a class="btn sm ghost" style="text-decoration:none" href="#/g/${k}">全頁 ›</a>${blkBtn(false)}</div>
    <div class="dlines">${d.lines.map((_, i) => drillLineHTML(d, i)).join('')}</div></details>`; }).join('') + `</div>`;
}
function situSrcHTML(d, i){
  const ln = d.lines[i];
  let h = `<div class="src"><div><span class="tag xtra">課外情境例句（非課本原文）</span> 💬 場合使用・依第${d.l}課 ${esc(d.src.label)}「${esc(d.title)}」（課本 p.${d.src.page}）的句型・${esc(ln.lab)}</div>`;
  if(ln.g.length){
    h += `<div class="srch"><b>文型</b></div>`;
    ln.g.forEach(k => { const g = B.grammar[k]; if(!g) return;
      h += `<div class="gent"><span class="tag">${gPatHTML(k, gLabel(k))}</span><div class="small">${esc(g.zh)}</div></div>`; });
  }
  if(ln.note) h += `<div class="small srtip">💡 ${esc(ln.note)}</div>`;
  if(ln.w && ln.w.length) h += `<div class="srch"><b>單字</b></div><div class="vocab">` + ln.w.map(([w,r,zh]) => `<span>${esc(w)}${r!==w?`（${esc(r)}）`:''}＝${esc(zh)}</span>`).join('') + `</div>`;
  return h + `</div>`;
}
function tangoSrcHTML(d, i){
  const ln = d.lines[i], L = LESSON[d.l], src = (d.src && d.src.book) || '官方單語表';
  let h = `<div class="src"><div>📖 <b>出處</b>：《${esc(B.title)}》第${d.l}課「${esc(L.t)}」（${esc(L.zh)}）</div>`;
  h += `<div style="margin-top:4px"><span class="tag txt">單語</span> ${esc(src)}・<b>p.${ln.pg||d.src.page}</b>・${esc(ln.kind==='expr' ? 'いろいろな表現 '+ln.no : '單語 '+ln.no)}</div>`;
  h += `<div class="small mute" style="margin-top:6px">先聽再看。點文字：第 1 次顯示日文（漢字＋假名）、第 2 次加中文。</div>`;
  return h + `<div class="row mystarwrap" style="margin-top:8px">${ln.kind==='expr' ? '' : myStarHTML('t', d.l, i, d.id+':'+i, true)}<a class="btn sm ghost" style="text-decoration:none" href="#/t/${d.l}">🎧 第${d.l}課全部單語 ›</a></div></div>`;
}
function tangoExSrcHTML(d, i){
  const ln = d.lines[i], L = LESSON[d.l];
  let h = `<div class="src"><div>📖 <b>出處</b>：《${esc(B.title)}》第${d.l}課「${esc(L.t)}」（${esc(L.zh)}）</div>`;
  h += `<div style="margin-top:4px"><span class="tag xtra">單語例句（自編・第1～${d.l}課程度）</span> 對應單語 ${esc(String(ln.w))}・例句 ${esc(String(ln.ex))}</div>`;
  h += `<div class="small mute" style="margin-top:6px">先聽再看。點文字：第 1 次顯示日文（漢字＋假名）、第 2 次加中文。紅字粗體是本課這個單語。</div>`;
  const T = DLG['t'+d.l], wi = T ? T.lines.findIndex(x => x.no === ln.w && x.kind !== 'expr') : -1;
  return h + `<div class="row mystarwrap" style="margin-top:8px">${wi >= 0 ? myStarHTML('t', d.l, wi, d.id+':'+i, true) : ''}<a class="btn sm ghost" style="text-decoration:none" href="#/t/${d.l}">🎧 第${d.l}課全部單語 ›</a></div></div>`;
}
function srcHTML(d, i){
  if(d.mine) return mySrcHTML(d, i);
  if(d.mix) return mixSrcHTML(d, i);
  if(d.tangoEx) return tangoExSrcHTML(d, i);
  if(d.tango) return tangoSrcHTML(d, i);
  if(d.drill) return drillSrcHTML(d, i);
  if(d.situ) return situSrcHTML(d, i);
  const ln = d.lines[i]; const L = LESSON[d.l];
  let h = `<div class="src"><div>📖 <b>出處</b>：《${esc(B.title)}》第${d.l}課「${esc(L.t)}」（${esc(L.zh)}）</div>`;
  h += d.src ? `<div style="margin-top:4px"><span class="tag txt">課本原文</span> 第${d.l}課・${esc(d.src.label)}「${esc(d.title)}」<b>p.${d.src.page}</b>・${lineNo(d,i).lab}</div>`
             : `<div style="margin-top:4px"><span class="tag">實用會話</span> 依第${d.l}課（及之前）文型自編・對話 ${esc(d.id)} ${lineNo(d,i).lab}</div>`;
  if(ln.g.length){
    h += `<div class="srch"><b>文型</b></div>`;
    ln.g.forEach(k => { const g = B.grammar[k]; if(!g) return;
      h += `<div class="gent"><span class="tag">${gPatHTML(k, gLabel(k))}</span><div class="small">${esc(g.zh)}</div><div class="small ex">課本例句（p.${g.pg}）：${esc(g.ex)}</div></div>`; });
  }
  if(ln.v.length){
    h += `<div class="srch"><b>單字</b> <span class="small mute">按 ☆ 加入我的單語（連同這一句）</span></div><div class="vocab">` + ln.v.map(w => { const v = B.vocab[w]; if(!v) return '';
      return `<span class="mystarwrap">${myStarHTML('v', w, '', d.id+':'+i)}${esc(w)}${v.r!==w?`（${esc(v.r)}）`:''}＝${esc(v.zh)} <em>${esc(vLabel(w))}</em></span>`; }).join('') + `</div>`;
  }
  if(ln.note) h += `<div class="small srtip">💡 ${esc(ln.note)}</div>`;
  h += drillsHTML(ln.g);
  return h + `</div>`;
}
function srcPanelHTML(d, i){
  const k = d.id+':'+i;
  return `<div class="srcwrap"><button class="srcx top" data-act="srcclose" data-k="${k}" aria-label="收起出處">收起 ▲</button>${srcHTML(d, i)}<button class="srcx bot" data-act="srcclose" data-k="${k}" aria-label="收起出處">收起 ▲</button></div>`;
}
function setIdk(el, open){ if(!el) return; el.classList.toggle('srcopen', open); el.querySelectorAll('[data-act="idk"]').forEach(x=>{ x.setAttribute('aria-expanded', open?'true':'false'); x.classList.toggle('on', open); x.title = open ? '收起出處' : '我不會'; }); }
function lineEl(k){ return document.querySelector(`.line[data-key="${k}"]`); }
/* panel next to per-sentence pictures: widen it under the picture column once it starts below the picture */
function fitSrc(){
  document.querySelectorAll('.igrows > .srcbox').forEach(sb => {
    sb.classList.remove('wide'); if(!sb.innerHTML.trim()) return;
    const g = sb.closest('.igrp'); if(!g || getComputedStyle(g).display!=='grid') return;
    const imgs = g.querySelectorAll('.igimg img'); let bottom = 0; imgs.forEach(im => bottom = Math.max(bottom, im.getBoundingClientRect().bottom));
    if(!imgs.length || sb.getBoundingClientRect().top >= bottom + 4) sb.classList.add('wide');
  });
}
window.addEventListener('resize', () => { clearTimeout(fitSrc._t); fitSrc._t = setTimeout(fitSrc, 150); });
function openSrc(d, i){
  const k = d.id+':'+i, sb = document.getElementById('src-'+k.replace(':','_')); if(!sb) return;
  sb.innerHTML = srcPanelHTML(d, i);
  fitSrc();
  const w = sb.querySelector('.srcwrap'); if(w && w.offsetHeight > 260) w.classList.add('long');
  setIdk(lineEl(k), true);
}
function closeSrc(k, fromBottom){
  const sb = document.getElementById('src-'+k.replace(':','_')); if(!sb) return;
  const el = lineEl(k); sb.innerHTML = ''; setIdk(el, false); fitSrc();
  if(fromBottom && el){ const r = el.getBoundingClientRect(); if(r.top < 60) window.scrollBy(0, r.top - 80); }
}
function addReview(d, i, why){
  const k = d.id + ':' + i; const r = S.review[k] || {n:0};
  r.n++; r.t = Date.now(); r.why = why; S.review[k] = r; save();
}
function toast(msg){ const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toast._t); toast._t = setTimeout(()=>t.classList.add('hidden'), 1800); }
function updateChips(){
  const n = revCount();
  const rc = $('#reviewCount'); if(rc) rc.textContent = n;
  syncSpeedUI();
  document.querySelectorAll('a[href="#/review"]').forEach(a => {
    if(a.id==='reviewChip') return;
    if(/複習清單/.test(a.textContent||'')) a.textContent = `📝 複習清單（${n}）`;
  });
}
function lessonProgress(n){
  const ds = n===0 ? FLOW[0] : B.dialogues.filter(d=>d.l===n); const done = ds.filter(d=>S.done[d.id]).length;
  return {done, total: ds.length, pct: Math.round(done/ds.length*100)};
}
function shuffle(a){ a = a.slice(); for(let i=a.length-1;i>0;i--){ const j = Math.floor(Math.random()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; }

/* ---------------- side nav ---------------- */
function renderSide(cur){
  $('#side').innerHTML = searchFormHTML('', 'sside') + `<a href="#/" class="${cur==='home'?'cur':''}">🏠 首頁</a><a href="#/review" class="${cur==='review'?'cur':''}">📝 複習清單（${revCount()}）</a><a href="#/mine" class="${cur==='mine'?'cur':''}">⭐ 我的單語（${myList().length}）</a><a href="#/mix" class="${cur==='mix'?'cur':''}">🎧 綜合聽力測驗</a><a href="#/p/b/0" class="${cur==='book'?'cur':''}">📚 整本課本（全部頁面）</a>` +
    B.lessons.map(l => { const p = lessonProgress(l.n); return `<a href="#/l/${l.n}" class="${cur===l.n?'cur':''}">${l.n?`第${l.n}課 `:''}${esc(l.t)}<small>${esc(l.zh)}・${p.done}/${p.total} 完成</small></a>`; }).join('') + ytSideHTML(cur);
}
/* v3.61 YouTube 大分類（放在第18課下方）：分類標題＋每支影片 */
function ytClockOf(t){ t = Math.max(0, Math.floor(+t || 0)); return Math.floor(t/60) + ':' + String(t%60).padStart(2,'0'); }
function ytSideHTML(cur){
  const vs = YT_LIST(); if(!vs.length) return '';
  const n = vs.reduce((a, v) => a + (v.items||[]).length, 0);
  return `<div class="ytside"><a href="#/yt" class="ytcat${cur==='yt'?' cur':''}">▶ YouTube<small>逐句聽力・${vs.length} 支影片・${n} 句</small></a>` +
    vs.map(v => `<a href="#/yt/${esc(v.id)}" class="ytsub${cur==='yt:'+v.id?' cur':''}">${esc(v.title)}<small>${esc(v.kana||'')}・${esc(v.zh||'')}・${(v.items||[]).length} 句</small></a>`).join('') + `</div>`;
}
function ytHomeHTML(){
  const vs = YT_LIST(); if(!vs.length) return '';
  return `<a class="card ythome" href="#/yt"><div class="lnum">▶ YouTube <span class="badge">大分類</span></div><div class="ltitle">YouTube 逐句聽力</div><div class="small mute">${vs.length} 支影片・${vs.reduce((a, v) => a + (v.items||[]).length, 0)} 句。一句一句播放影片原聲，先聽再看；文字、翻譯離線可用，影片要連網。</div>
    <div class="ytlist">${vs.map(v => `<span class="ytli">${esc(v.title)}<span class="small mute">（${esc(v.kana||'')}）${esc(v.zh||'')}</span></span>`).join('')}</div></a>`;
}

/* ---------------- views ---------------- */
function viewHome(){
  renderSide('home');
  const totalD = B.dialogues.length, doneD = B.dialogues.filter(d=>S.done[d.id]).length;
  $('#view').innerHTML = `
  ${bmHomeHTML()}
  <div class="hero"><h1>撿角日語</h1><div class="sub">文化日本語 第1～18課 聽力練習</div></div>
  <p class="mute small">教材：《${esc(B.title)}》（文化外國語專門學校 編）。每課依課本頁序收錄「本文」原文與「文型」例句（皆標頁碼），最後是 2 段實用小對話，先「只聽不看」，再點開日文、中文。聽不懂就按「我不會」，會告訴你出自第幾課、哪個文型、課本第幾頁。每課也可以翻閱課本頁面複習。</p>
  ${searchFormHTML('', 'home')}
  <div class="row" style="margin:8px 0 14px">
    <a class="btn" href="#/l/0" style="text-decoration:none">從入門開始</a><a class="btn ghost" href="#/l/1" style="text-decoration:none">第1課</a>
    <a class="btn alt" href="#/review" style="text-decoration:none">📝 複習清單（${revCount()}）</a>
    <span class="small mute">已完成對話 ${doneD}/${totalD}</span>
  </div>
  <a class="card mxhome myhome" href="#/mine"><div class="mxhome-ic">⭐</div><div><div class="ltitle">我的單語</div><div class="small mute">${myList().length ? `已有 ${myList().length} 個自己加的字・` : ''}在單語或例句按 ☆ 就能加進我的單語（連同那一句）；左邊打勾是加入複習清單。也可以自己輸入新字。先聽再看、可練習；只存在你的裝置與你的同步帳號。</div></div></a>
  <a class="card mxhome" href="#/mix"><div class="mxhome-ic">🎧</div><div><div class="ltitle">綜合聽力測驗</div><div class="small mute">自己選課（單選、複選、連選），用這幾課的單語、本文、文型組成新句子，先聽再看；下拉看用到的單語、文型與動詞・形容詞變化。</div></div><span class="mxhome-go">›</span></a>
  <div class="small" style="margin:-6px 0 12px"><a href="#/p/b/0" style="color:inherit">📚 翻閱整本課本（全部 272 頁・含第13–18課與附錄）›</a></div>
  <div class="grid">${B.lessons.map(l => { const p = lessonProgress(l.n); const q = B.dialogues.filter(d=>d.l===l.n).map(d=>S.quiz[d.id]).filter(x=>x!=null);
    return `<a class="card" href="#/l/${l.n}"><div class="lnum">${lessonLabel(l.n)} ${UNCERTAIN[l.n]?'<span class="badge u">部分推定</span>':''}</div><div class="ltitle">${esc(l.t)}</div><div class="small mute">${esc(l.zh)}</div><div class="small mute">${esc(l.topic)}</div>
    <div class="bar"><i style="width:${p.pct}%"></i></div><div class="small mute" style="margin-top:4px">${p.done}/${p.total} 對話${q.length?`・測驗最佳 ${Math.max(...q)}%`:''}</div>${bmLessonLine(l.n)}</a>`; }).join('')}${ytHomeHTML()}</div>
  ${window.NhSync && NhSync.configReady() ? NhSync.panelHTML('home') : ''}
  <h2>📱 加到主畫面（離線也能複習）</h2>
  <div class="card small">
    <div><b>iPhone（Safari）</b>：點下方「分享」→「加入主畫面」。</div>
    <div><b>Galaxy Z Fold（Chrome / Samsung Internet）</b>：點右上「⋮」→「加到主畫面／安裝應用程式」。摺疊、展開都能用；展開時會變成左右兩欄。</div>
    <div><b>電腦（Chrome / Edge）</b>：網址列右側的「安裝」圖示，或直接用書籤。</div>
    <div class="mute" style="margin-top:4px">第一次開啟後，音檔會自動存到裝置，之後沒網路也能播放（可在 ⚙︎ 設定中檢查）。</div>
  </div>
  <div class="foot">出處說明：課名、本文、文型編號與頁碼皆依使用者提供的《文化初級日本語Ⅰ テキスト改訂版》課本 PDF 整理；標「課本原文」者為課本本文逐句收錄（註明頁碼），同文型聽力練習全部為課本文型例句與練習例（標頁碼）；標「實用會話」者為本 App 依該課及之前文型自編。單字中文參考官方語彙表（繁體中文）。語音為 AI 合成（非課本 CD），使用 VOICEVOX（VOICEVOX:No.7、VOICEVOX:冥鳴ひまり、VOICEVOX:玄野武宏、VOICEVOX:雀松朱司）。僅供個人學習使用。</div>
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin:10px 0 4px;font-size:11px;color:#9aa0a6"><span id="viewCount">${viewCountText()}</span><a href="https://thwang40.github.io/jimtof-talk/" style="color:#9aa0a6;text-decoration:none">展會會話 ›</a></div>`;
  if(window.NhSync) NhSync.bindPanel($('#view'));
}

function tangoLessonCard(n){
  const T = B.tango[n], nw = (T.words||[]).length, ne = (T.expr||[]).length;
  const q = qStatusOf('t'+n);
  return `<h2>📝 本課單語</h2>
  <a class="card tango-card qcard ${q.cls}" href="#/t/${n}" style="text-decoration:none">
    <div class="qcard-main">
    <div class="lnum"><span class="badge txt">單語</span> ${T.source||'官方單語表'} p.${(T.pages&&T.pages.length)?(T.pages[0]+'–'+T.pages[T.pages.length-1]):''}</div>
    <div class="ltitle">單語</div>
    <div class="small mute">${nw} 個單語（各 3 句例句）${ne?`＋${ne} 句「いろいろな表現」`:''}</div>
    <div class="small mute" style="margin-top:2px">點進去先聽語音，再點文字看日文、假名與中文。每個單語附 3 句聽力例句。</div>
    </div>${q.side}
  </a>`;
}
function tangoPages(n){ const T = (B.tango||{})[n]; return (T && T.pages) || []; }
function tangoCropSrc(n, pg){ return `pages/tango/${n}-p${pg}.webp`; }
function viewTango(n){
  const T = (B.tango||{})[n], d = DLG['t'+n], L = LESSON[n];
  if(!T || !d || !L) return viewHome();
  renderSide(n); if(!keepReveal) reveal = {};
  current = {type:'dlg', d, idxs: d.lines.map((_,i)=>i)};
  const pgs = tangoPages(n);
  const words = d.lines.map((ln,i)=>({ln,i})).filter(x=>x.ln.kind!=='expr');
  const exprs = d.lines.map((ln,i)=>({ln,i})).filter(x=>x.ln.kind==='expr');
  const group = (arr) => {
    let html = '', last = 0;
    arr.forEach(({ln,i}) => {
      if(ln.pg && ln.pg !== last){
        last = ln.pg;
        html += `<div class="tpg">p.${ln.pg}<button type="button" class="ibtn s tpgbtn" data-act="tangopg" data-n="${n}" data-pg="${ln.pg}" aria-label="看單語表 p.${ln.pg}" title="單語表這頁">📖</button></div>`;
      }
      html += `<div class="tcard${ln.kind==='expr'?' tcard-expr':''}${ln.kind!=='expr' && texRevCount(n, ln.no) ? ' has-exrev' : ''}">`;
      html += tangoRowHTML(d, i);
      if(ln.kind !== 'expr') html += tangoExBlockHTML(n, ln.no) + vfBlockHTML(n, ln.no);
      html += `</div>`;
    });
    return html;
  };
  const playHelp = '先聽，再點文字：第 1 次顯示日文（漢字＋假名）、第 2 次加中文、第 3 次再隱藏。全部播放預設會先播單語再播它的句子，可取消「含例句」。右邊箭頭可展開底下的聽力句子。';
  $('#view').innerHTML = `
  <div class="lhead-block">
  <div class="crumb"><a href="#/">首頁</a> › <a href="#/l/${n}">第${n}課 ${esc(L.t)}</a> › 單語</div>
  <h1>第${n}課　單語</h1>
  <div class="lhead-sub"><span class="kana">たんご</span><span class="lhead-zh">${esc(L.zh)}・${esc(T.source||'官方單語表')} p.${pgs.length?pgs[0]+'–'+pgs[pgs.length-1]:''}</span></div>
  <div class="player lhead-bar">
    <button class="btn sm" id="playAllBtn">▶ 全部播放</button>${infoTipHTML(playHelp)}${speedSegHTML()}
    <label class="texopt"><input type="checkbox" id="tangoExPlayCb" ${S.tangoExPlay!==false?'checked':''}> 含例句（單語＋3 句）</label>
    ${T.noImg ? "" : tangoImgSizeHTML()}
  </div>
  <div class="small nowp" id="nowPlaying"></div>
  </div>
  ${bmBarHTML(n, true)}
  <div class="tlist timg-${tangoImgSize}" data-blk>
    <div class="blkbar">${blkBtn(false)}<button class="btn sm ghost" data-act="texall">展開全部例句</button></div>
    <div class="ticoleg small mute" aria-label="圖示說明"><span><b>☆</b> 加入我的單語</span><span><b>＋字</b> 再點例句裡的單字可單獨加入</span><span><b>⭐</b> 已在我的單語（句子旁邊的標籤）</span><span><b>☐</b> 複習清單</span><span><b>🔊</b> 播放</span><span><b>🔁</b> 重複</span><span><b>🙋</b> 我不會</span><span><b>🏷</b> 時間註記</span></div>
    <h2 class="th2">単語　たんご</h2>
    ${group(words)}
    ${exprs.length?`<h2 class="th2">【いろいろな表現】<span class="kana" style="font-weight:400;margin-left:6px">いろいろな ひょうげん</span></h2>${group(exprs)}`:''}
  </div>
  <div class="row" style="margin-top:14px"><a class="btn" style="text-decoration:none" href="#/q/t${n}">✏️ 單語聽力測驗</a><a class="btn ghost" style="text-decoration:none" href="#/l/${n}">‹ 回到第${n}課</a></div>`;
  bindPlayer();
  const texCb = $('#tangoExPlayCb');
  if(texCb) texCb.onchange = () => { S.tangoExPlay = !!texCb.checked; save(); };
}
function moraeOf(s){
  const small = 'ゃゅょャュョぁぃぅぇぉァィゥェォ';
  const out = [];
  for(const ch of s){ if(out.length && small.includes(ch)) out[out.length-1] += ch; else out.push(ch); }
  return out;
}
function isMoraTok(t){ return /^[ぁ-ゔァ-ヴー]/.test(t); }
function kanaTokens(s){
  const small = 'ゃゅょャュョぁぃぅぇぉァィゥェォ';
  const out = [];
  for(const ch of s){
    if(out.length && small.includes(ch) && isMoraTok(out[out.length-1])) out[out.length-1] += ch;
    else out.push(ch);
  }
  return out;
}
/* 單語表音高：上線標高音拍，右端下鉤表示後面下降（平板＝第 1 拍低、其後高且無下鉤） */
function pitchHTML(kana, acc, pk){
  if(!kana) return '';
  if(acc==null || acc==='') return esc(kana);
  if(Array.isArray(acc)){
    const parts = String(kana).split(/[／/]/);
    const pks = Array.isArray(pk) ? pk : [];
    return parts.map((p, i) => pitchHTML(p, acc[i], pks[i])).join('／');
  }
  const toks = kanaTokens(String(kana));
  const moraIdx = [];
  toks.forEach((tok, i) => { if(isMoraTok(tok)) moraIdx.push(i); });
  let targets = moraIdx;
  if(pk){
    const pkm = moraeOf(pk);
    const moraToks = moraIdx.map(i => toks[i]);
    let start = -1;
    for(let i = 0; i <= moraToks.length - pkm.length; i++){
      if(moraToks.slice(i, i + pkm.length).join('') === pkm.join('')){ start = i; break; }
    }
    if(start >= 0) targets = moraIdx.slice(start, start + pkm.length);
  }
  const n = targets.length, accN = +acc;
  const high = new Set(), drop = new Set();
  if(n){
    if(accN === 0){ for(let i = 1; i < n; i++) high.add(targets[i]); }
    else if(accN === 1){ high.add(targets[0]); drop.add(targets[0]); }
    else {
      const lastHigh = Math.min(accN, n) - 1;
      for(let i = 1; i <= lastHigh; i++) high.add(targets[i]);
      drop.add(targets[lastHigh]);
    }
  }
  let html = '', i = 0;
  while(i < toks.length){
    if(high.has(i)){
      let j = i, hasDrop = false, k = i;
      while(k < toks.length){
        if(high.has(k)){ j = k; if(drop.has(k)) hasDrop = true; k++; }
        else if(!isMoraTok(toks[k])){
          let p = k + 1;
          while(p < toks.length && !isMoraTok(toks[p])) p++;
          if(p < toks.length && high.has(p)) k = p;
          else break;
        } else break;
      }
      html += `<span class="phibar${hasDrop?' drop':''}">${esc(toks.slice(i, j + 1).join(''))}</span>`;
      i = j + 1;
    } else { html += esc(toks[i]); i++; }
  }
  return html;
}
function furiHTML(src){
  if(!src) return '';
  const re = /【([^】]*)】|([0-9０-９]*[一-龯々〆ヵヶ]+[0-9０-９]*)《([^》]*)》/g;
  let out = '', last = 0, m;
  while((m = re.exec(src))){
    out += esc(src.slice(last, m.index));
    if(m[1] != null) out += `<span class="tw">${furiHTML(m[1])}</span>`;
    else out += `<ruby>${esc(m[2])}<rt>${esc(m[3])}</rt></ruby>`;
    last = m.index + m[0].length;
  }
  return out + esc(src.slice(last));
}
/* v3.59 選字分段：漢字《かな》後面的送り假名要跟漢字同一詞（住《す》んでいます → 住んで／すんで）。
   ます・です 這類詞尾另外切開，不會把「んでいます」當成一個可以加入的字。
   v3.62 純平假名的內容語（もらいました→もらう、あげました→あげる）也可以點；助詞、です／ます／たい 仍不單獨成詞。
   預設這些 .jw 只是標記，要先按「＋字」才可以點。 */
const JW_SKIP = new Set('は が を に で と も の へ や か ね よ な わ さ ぞ ぜ ば て た だ ん です ます でした ました ません ですか ますか たい から まで より ほど だけ しか など ので のに ても ては たら たり なら つつ ながら って'.split(' '));
const JW_PUNCT = /[。、．，！？!?…・「」『』（）()\[\]［］\s,.\u3000]/g;
const JW_TAIL = 'ませんでした ませんか ましたか でしたか いませんでした いません いました います ありませんでした ありません ました ません ましょう ますか ますが ます でした ですか ですよ です だった だろう でしょう いる いた'.split(' ').sort((a,b)=>b.length-a.length);
const JW_TAI = 'たくありませんでした たくありません たくなかった たかったです たかった たいです たくない たい みたい いたい'.split(' ').sort((a,b)=>b.length-a.length);
const JW_MASU = 'ませんでした ませんか ましたか ましょう ました ません ますか ますが ます'.split(' ').sort((a,b)=>b.length-a.length);
const JW_COPULA_VERB = {'います':{ja:'いる',kana:'いる',pos:'v2'},'いました':{ja:'いる',kana:'いる',pos:'v2'},'いません':{ja:'いる',kana:'いる',pos:'v2'},'いませんでした':{ja:'いる',kana:'いる',pos:'v2'},'いる':{ja:'いる',kana:'いる',pos:'v2'},'いた':{ja:'いる',kana:'いる',pos:'v2'},'あります':{ja:'ある',kana:'ある',pos:'v1'},'ありません':{ja:'ある',kana:'ある',pos:'v1'},'ありませんでした':{ja:'ある',kana:'ある',pos:'v1'},'ある':{ja:'ある',kana:'ある',pos:'v1'},'あった':{ja:'ある',kana:'ある',pos:'v1'}};
const JW_ADV = 'なかなか もちろん とりあえず ときどき いつも ゆっくり はっきり いっしょに ちょっと ずっと もっと とても たぶん やはり すぐに すぐ よく まだ また もう どうぞ どうも たまに きっと だいたい ちゃんと けっこう'.split(' ').sort((a,b)=>b.length-a.length);
function jwSkip(s){ const t = String(s||'').replace(JW_PUNCT,''); return !t || JW_SKIP.has(t); }
function jwLeadHira(s){ const m = String(s||'').match(/^[ぁ-ゖー]+/); return m ? m[0] : ''; }
function jwOkuriClean(s){
  if(/^(って|んで|いて|いで|て)?$/.test(s)) return true;
  /* 助詞が混ざっている「があり」「にい」などは送り仮名ではない。て形と「死に」の「に」だけ残す。 */
  if(/^(は|が|を|に|で|と|も|の|へ|や)/.test(s) && !/^(にて|に)$/.test(s)) return false;
  if(/[はがをとのへもやよかわ]/.test(s)) return false;
  return true;
}
function jwSplitOkuri(hira){
  const h = String(hira||'');
  if(!h) return ['',''];
  let okuri = h, rest = '', hadAux = false;
  for(const t of JW_TAIL){
    if(h === t){
      if(/^(います|いました|いません|いませんでした)$/.test(t)){ okuri = 'い'; rest = t.slice(1); hadAux = true; break; }
      return ['', h];
    }
    if(h.endsWith(t) && h.length > t.length){
      const prefix = h.slice(0, -t.length);
      if(jwOkuriClean(prefix)){
        /* 売店にいます＝助詞に＋いる。死にます＝語幹に＋ます。いる系の前の「に」は送り仮名にしない。 */
        if(/^(います|いました|いません|いる|いた)$/.test(t) && /^(は|が|を|に|で|と|も|の|へ|や)$/.test(prefix)) continue;
        okuri = prefix; rest = t; hadAux = true; break;
      }
    }
  }
  /* 会いました＝会い＋ました。「いました」全体をいるの過去と見なすと送り仮名「い」が落ちる。て形（っていた）は上で切ってある。 */
  if(!hadAux && /^(います|いました|いません|いませんでした)$/.test(h)){ okuri = 'い'; rest = h.slice(1); hadAux = true; }
  /* て形の送り仮名は残す。名詞の後の助詞（に・と・は…）は切る。ただし 死にました の「に」は語幹なので、既にマス形語尾を切ったあとは剥がさない。 */
  if(!hadAux){
    if(/^(って|んで|いて|いで|て)$/.test(okuri)) return [okuri, rest];
    for(const p of JW_LEAD){
      if(okuri === p || okuri.startsWith(p)) return ['', h];
    }
    const suf = /^(さん|ちゃん|くん|さま)/.exec(okuri);
    if(suf){ rest = okuri.slice(suf[1].length) + rest; okuri = suf[1]; return [okuri, rest]; }
    const te = /^(って|んで|いて|いで|て)(?!$)/.exec(okuri);
    if(te){ rest = okuri.slice(te[1].length) + rest; okuri = te[1]; return [okuri, rest]; }
    let changed = true;
    while(changed){
      changed = false;
      for(const p of JW_PART.concat(['ぐらい','くらい'])){
        if(okuri === p) return ['', okuri + rest];
        if(okuri.endsWith(p) && okuri.length > p.length){
          if(p === 'で' && /(ん|い)$/.test(okuri.slice(0, -p.length))) continue;
          if(p === 'て' && /(っ|い)$/.test(okuri.slice(0, -p.length))) continue;
          okuri = okuri.slice(0, -p.length);
          rest = p + rest;
          changed = true;
          break;
        }
      }
    }
  }
  return [okuri, rest];
}
const JW_PART = 'から まで より ほど だけ しか など ので のに ても ては たら たり ながら つつ って は が を に で と も の へ や か ね よ な わ さ ぞ ぜ ば'.split(' ').sort((a,b)=>b.length-a.length);
const JW_LEAD = 'から まで より ほど だけ しか など ので のに は が を に の へ や'.split(' ').sort((a,b)=>b.length-a.length);
const JW_I2U = {い:'う',き:'く',ぎ:'ぐ',し:'す',ち:'つ',に:'ぬ',ひ:'ふ',び:'ぶ',み:'む',り:'る'};
function jwMasuCands(ja, kana){
  const out = [];
  if(!ja) return out;
  const k = kana || '';
  if(k === 'し' || ja === 'し') out.push({ja:'する', kana:'する'});
  if(ja.endsWith('し') && (k.endsWith('し') || !k) && ja !== 'し') out.push({ja: ja.slice(0, -1) + 'する', kana: k ? k.slice(0, -1) + 'する' : 'する'});
  if((ja === '来' || ja === '來') && (!k || k === 'き')) out.push({ja:'来る', kana:'くる'});
  if(ja.endsWith('来') && ja !== '来' && (!k || k.endsWith('き'))) out.push({ja: ja.slice(0, -1) + '来る', kana: k ? k.slice(0, -1) + 'くる' : 'くる'});
  if(k) out.push({ja: ja + 'る', kana: k + 'る'});
  const last = (k || ja).slice(-1), u = JW_I2U[last];
  if(u){
    const uja = (ja.slice(-1) === last) ? ja.slice(0, -1) + u : ja;
    const uka = k ? k.slice(0, -1) + u : '';
    out.push({ja: uja, kana: uka});
  }
  return out;
}
function jwLemma(ja, kana, rest){
  if(!ja || !rest || !/^(ます|ました|ません|ましょう)/.test(rest)) return {ja, kana};
  const hits = [];
  if(typeof jwLookup === 'function'){
    jwMasuCands(ja, kana).forEach(c => { const h = jwLookup(c.ja, c.kana); if(h) hits.push(h); });
  }
  const uniq = [];
  hits.forEach(h => { if(!uniq.some(x => x.ja === h.ja && x.kana === h.kana)) uniq.push(h); });
  if(uniq.length === 1) return {ja: uniq[0].ja, kana: uniq[0].kana};
  if('えけせてねへめれげぜでべぺ'.includes((kana || ja).slice(-1)) && !uniq.length) return {ja: ja + 'る', kana: (kana || '') + 'る'};
  return {ja, kana};
}
function jwIsBareTail(s){
  const t = String(s||'').replace(JW_PUNCT,'');
  if(!t || !/^[ぁ-ゖー]+$/.test(t)) return false;
  if(JW_COPULA_VERB[t]) return false; /* います／あります 本身是動詞，不是詞尾 */
  if(JW_SKIP.has(t) || JW_TAI.indexOf(t) >= 0) return true;
  if(JW_TAIL.indexOf(t) >= 0) return true;
  return /^(んで|て|で|い|き|ぎ|ち|に|び|み|り|し)+(ます|ました|ません|ましょう|いる|いた|います|いました|いません)$/.test(t);
}
function jwWrap(ja, kana, inner, meta){
  if(!ja || jwSkip(ja) || jwIsBareTail(ja)) return inner;
  const pos = meta && meta.pos ? ` data-pos="${esc(meta.pos)}"` : '';
  const surf = meta && meta.surf ? ` data-surf="${esc(meta.surf)}"` : '';
  return `<span class="jw" data-ja="${esc(ja)}" data-kana="${esc(kana||'')}"${pos}${surf}>${inner}</span>`;
}
function jwHiraLemma(stem, rest){
  const t = String(stem||'');
  const known = {もら:{ja:'もらう',kana:'もらう',pos:'v1'},あげ:{ja:'あげる',kana:'あげる',pos:'v2'},くれ:{ja:'くれる',kana:'くれる',pos:'v2'},し:{ja:'する',kana:'する',pos:'v3'},でき:{ja:'できる',kana:'できる',pos:'v2'},わかり:{ja:'わかる',kana:'わかる',pos:'v1'},あり:{ja:'ある',kana:'ある',pos:'v1'},い:{ja:'いる',kana:'いる',pos:'v2'},き:{ja:'来る',kana:'くる',pos:'v3'}}[t];
  const masu = rest && /^(ます|ました|ません|ましょう|たい|たく|たか)/.test(rest);
  if(known && masu) return known;
  if(masu){
    const hits = [];
    if(typeof jwLookup === 'function'){
      jwMasuCands(t, t).forEach(c => { const h = jwLookup(c.ja, c.kana); if(h) hits.push(h); });
    }
    const uniq = [];
    hits.forEach(h => { if(!uniq.some(x => x.ja === h.ja && x.kana === h.kana)) uniq.push(h); });
    if(uniq.length === 1) return {ja: uniq[0].ja, kana: uniq[0].kana, pos: uniq[0].pos||''};
    if(t === 'し') return {ja:'する', kana:'する', pos:'v3'};
    if('えけせてねへめれげぜでべぺ'.includes(t.slice(-1))) return {ja: t + 'る', kana: t + 'る', pos:'v2'};
    const u = JW_I2U[t.slice(-1)];
    if(u) return {ja: t.slice(0, -1) + u, kana: t.slice(0, -1) + u, pos:'v1'};
  }
  if(/い$/.test(t) && rest && /^(です|でした|ではありません|ではない)/.test(rest)) return {ja:t, kana:t, pos:'ai'};
  if(JW_ADV.indexOf(t) >= 0) return {ja:t, kana:t, pos:'adv'};
  return {ja:t, kana:t};
}
function jwLeadAdv(s){
  for(const a of JW_ADV){
    if(s === a) return a;
    if(s.startsWith(a) && s.length > a.length){
      const rest = s.slice(a.length);
      if(/^(ます|ました|ません|です|でした)/.test(rest)) continue;
      if(JW_COPULA_VERB[rest] || /[ぁ-ゖー]{2,}(ます|ました|ません|ましょう|たい|ない|です|$)/.test(rest) || /^(もら|あげ|くれ|し|でき|わかり|あり|い[まま]|わか)/.test(rest)) return a;
    }
  }
  return '';
}
function jwAfterTe(s){ return /(?:って|んで|いて|いで|て)$/.test(s||''); }
function jwNextPart(s){
  let best = '';
  for(const p of JW_LEAD){ if(s.startsWith(p) && p.length > best.length) best = p; }
  for(const p of JW_TAIL){ if(s.startsWith(p) && p.length > best.length) best = p; }
  /* もらいました／もっている：も 不是助詞。林さんもよく：も 才是助詞。 */
  if(s.startsWith('も') && !/^(もう|もし|もっと|もち|もら|もど|もえ|もが|もて|もっ)/.test(s) && 1 > best.length) best = 'も';
  return best;
}
function plainHiraHTML(text, afterTe){
  let s = String(text||''), out = '', te = !!afterTe;
  while(s){
    const adv = jwLeadAdv(s);
    if(adv && adv.length < s.length){
      out += jwWrap(adv, adv, esc(adv), {pos:'adv'});
      s = s.slice(adv.length);
      te = false;
      continue;
    }
    const p = jwNextPart(s);
    if(p && JW_COPULA_VERB[p] && te){ out += esc(p); s = s.slice(p.length); te = false; continue; }
    if(p && JW_COPULA_VERB[p]){
      const lem = JW_COPULA_VERB[p];
      out += jwWrap(lem.ja, lem.kana, esc(p), {pos: lem.pos, surf: p !== lem.ja ? p : ''});
      s = s.slice(p.length);
      te = false;
      continue;
    }
    if(p && (jwSkip(p) || jwIsBareTail(p))){ out += esc(p); s = s.slice(p.length); continue; }
    let cut = s.length;
    for(let i = 1; i < s.length; i++){
      const n = jwNextPart(s.slice(i));
      const tail = s.slice(i);
      if(n && JW_COPULA_VERB[n] && /[ぁ-ゖー]/.test(s.slice(0, i))) continue; /* もらいました：不要在 いました 切開，要在 ました 切 */
      if(n && (jwSkip(n) || jwIsBareTail(n) || JW_TAI.some(t => tail === t || tail.startsWith(t)))){ cut = i; break; }
      if(!n && JW_TAI.some(t => tail === t || tail.startsWith(t))){ cut = i; break; }
    }
    const tok = s.slice(0, cut), rest = s.slice(cut);
    const lem = jwHiraLemma(tok, rest);
    let take = cut, surf = tok;
    const tai = JW_TAI.find(t => rest.startsWith(t));
    const masu = JW_MASU.find(t => rest.startsWith(t));
    if(tai && !jwSkip(tok) && !jwIsBareTail(tok)){ surf = tok + tai; take = cut + tai.length; }
    else if(masu && !jwSkip(tok) && !jwIsBareTail(tok)){ surf = tok + masu; take = cut + masu.length; }
    out += (jwSkip(tok) || jwIsBareTail(tok)) ? esc(tok) : jwWrap(lem.ja, lem.kana, esc(surf), {pos: lem.pos, surf: surf !== lem.ja ? surf : ''});
    s = s.slice(take);
    te = jwAfterTe(tok);
  }
  return out;
}
function plainTapHTML(text){
  if(!text) return '';
  const re = /[ァ-ヴー]+|[一-龯々〆ヵヶ]+[ぁ-ゖー]*|[ぁ-ゖ]+|[\s\S]/g;
  let out = '', m;
  while((m = re.exec(text))){
    const tok = m[0];
    const km = tok.match(/^([0-9０-９]*[一-龯々〆ヵヶ]+[0-9０-９]*)([ぁ-ゖー]*)$/);
    if(km){
      const [okuri, rest] = jwSplitOkuri(km[2]);
      const lem = jwLemma(km[1] + okuri, '', rest);
      out += jwWrap(lem.ja, lem.kana || '', esc(km[1] + okuri));
      if(rest) out += plainHiraHTML(rest);
    } else if(/[ァ-ヴー]/.test(tok) && !jwSkip(tok) && !jwIsBareTail(tok)) out += jwWrap(tok, tok, esc(tok));
    else if(/[ぁ-ゖ]/.test(tok)) out += plainHiraHTML(tok);
    else out += esc(tok);
  }
  return out;
}
function jwFuriView(src){
  if(!src) return '';
  const re = /【([^】]*)】|([0-9０-９]*[一-龯々〆ヵヶ]+[0-9０-９]*)《([^》]*)》/g;
  let out = '', last = 0, m;
  while((m = re.exec(src))){
    out += esc(src.slice(last, m.index));
    if(m[1] != null) out += jwFuriView(m[1]);
    else out += `<ruby>${esc(m[2])}<rt>${esc(m[3])}</rt></ruby>`;
    last = m.index + m[0].length;
  }
  return out + esc(src.slice(last));
}
function furiTapHTML(src){
  if(!src) return '';
  const re = /【([^】]*)】|([0-9０-９]*[一-龯々〆ヵヶ]+[ぁ-ゖー]*[0-9０-９]*)《([^》]*)》/g;
  let out = '', last = 0, m;
  while((m = re.exec(src))){
    out += plainTapHTML(src.slice(last, m.index));
    if(m[1] != null){
      /* 【】＝紅字目標。中間沒有助詞的複合詞（いちばん下《した》）整段當一個字；
         「時間がかかります」這類中間有助詞的，仍切開來點，只是整段套紅。 */
      const inner = furiTapHTML(m[1]);
      const nJw = (inner.match(/class="jw"/g) || []).length;
      const ja = m[1].replace(/《[^》]*》/g,'').replace(/【|】/g,'');
      const kana = (m[1].replace(/[0-9０-９]*[一-龯々〆ヵヶ]+[ぁ-ゖー]*[0-9０-９]*《([^》]*)》/g, '$1').replace(/《[^》]*》/g,'').replace(/【|】/g,'')) || ja;
      const parts = [];
      inner.replace(/data-ja="([^"]*)"/g, function(_, a){ parts.push(a); return ''; });
      const glued = parts.join('') === ja || parts.join('の') === ja;
      if((nJw >= 2 && glued) || nJw === 0) out += jwWrap(ja, kana, `<span class="tw">${jwFuriView(m[1])}</span>`);
      else out += `<span class="tw">${inner}</span>`;
    } else {
      const after = src.slice(m.index + m[0].length);
      const [okuri, rest] = jwSplitOkuri(jwLeadHira(after));
      let lastPos = m.index + m[0].length + okuri.length;
      let more = src.slice(lastPos);
      /* 行《い》き【たい】／歩いて【みたい】／眺めて【いたい】：たい類要跟前面的動詞同一詞，不要單獨成詞。 */
      const taiM = more.match(/^(【(たくなかった|たかった|たいです|たくない|たい|みたい|いたい)】|(たくなかった|たかったです|たかった|たいです|たくない|たい|みたい|いたい))/);
      let tai = '';
      if(taiM){ tai = taiM[2] || taiM[3]; lastPos += taiM[0].length; more = src.slice(lastPos); }
      const stem = m[2] + okuri;
      const rest2 = (tai && !jwAfterTe(okuri) && !jwAfterTe(stem)) ? 'ます' : (tai ? '' : rest);
      const lem = jwLemma(stem, m[3] + okuri, rest2);
      const surf = m[2] + okuri + tai;
      out += jwWrap(lem.ja, lem.kana, `<ruby>${esc(m[2])}<rt>${esc(m[3])}</rt></ruby>${esc(okuri)}${taiM && taiM[2] ? `<span class="tw">${esc(tai)}</span>` : esc(tai)}`, {surf: surf !== lem.ja ? surf : ''});
      const peeled = (!tai && rest && src.slice(lastPos).startsWith(rest)) ? rest : '';
      if(peeled){ out += plainHiraHTML(peeled, jwAfterTe(okuri)); lastPos += peeled.length; }
      last = lastPos;
      re.lastIndex = last;
      continue;
    }
    last = m.index + m[0].length;
  }
  return out + plainTapHTML(src.slice(last));
}
function jaHTML(ln){
  if(!ln) return '';
  if(ln.furi) return furiTapHTML(ln.furi);
  const ja = ln.ja || '', kana = ln.kana || '';
  if(ja && kana && window.MineCore && MineCore.furiOf){ const fu = MineCore.furiOf(ja, kana); if(fu && fu !== ja) return furiTapHTML(fu); }
  return plainTapHTML(ja);
}
function tangoExRowHTML(d, i){
  const ln = d.lines[i], key = d.id+':'+i;
  const lv = (reveal[key]||0);
  const ja = jaHTML(ln);
  const circ = ['','①','②','③'];
  const body = lv>=1 ? `<div class="ja">${ja}</div>${S.showKana&&ln.kana?`<div class="kana">${esc(ln.kana)}</div>`:''}${lv>=2?`<div class="zh">${esc(ln.zh)}</div>`:''}` : maskHTML(ln.ja);
  return `<div class="line srow trow exrow${S.unf[key]?' unf':''}${JW_PICK===key?' jw-pick':''}" data-key="${key}">${ufHTML(key)}
    <div class="tnum">${esc(circ[ln.ex]||String(ln.ex||((i%3)+1)))}</div>
    <div class="twbody"><div class="stext${lv?'':' masked'}" data-act="rv" data-k="${key}" role="button" tabindex="0" aria-label="${lv>=2?'再點一次隱藏':lv?'顯示中文':'顯示日文'}">${body}</div>${tangoSbtnsHTML(d, i, lv)}${jwHintHTML(key)}</div>
  </div><div class="srcbox sx" id="src-${key.replace(':','_')}" data-for="${key}"></div>`;
}
function tangoExBlockHTML(n, wordNo){
  const ed = DLG['t'+n+'e'];
  if(!ed) return '';
  const idxs = ed.lines.map((ln,i) => ln.w===wordNo ? i : -1).filter(i => i>=0);
  if(!idxs.length) return '';
  return `<details class="tex"><summary class="texsr">聽力句子</summary><div class="texlines">${idxs.map(i => tangoExRowHTML(ed, i)).join('')}</div></details>`;
}
// 收合時也看得出來：這個單語底下有幾句例句被勾「還不熟悉」（只讀 S.unf，不改資料）
function texRevCount(n, wordNo){
  const ed = DLG['t'+n+'e']; if(!ed) return 0;
  let c = 0; ed.lines.forEach((ln, i) => { if(ln.w === wordNo && S.unf[ed.id+':'+i]) c++; });
  return c;
}
function texRevBadgeHTML(c){ return `<span class="texrevb"${c?'':' hidden'} title="底下例句有 ${c} 句待複習">待複習 ${c}</span>`; }
// 收合時也看得到：這個字底下的例句有幾句加了 🏷；按一下直接跳到最新的那句（自動展開、字一樣先藏著）
function texBmKeys(n, wordNo){ const ed = DLG['t'+n+'e']; if(!ed) return []; const ks = []; ed.lines.forEach((ln, i) => { const k = ed.id+':'+i; if(ln.w === wordNo && BM.items[k]) ks.push(k); }); return ks; }
function texBmBadgeHTML(n, wordNo){
  const ks = texBmKeys(n, wordNo); if(!ks.length) return '';
  let lt = ks[0]; ks.forEach(k => { if((BM.items[k].t||0) > (BM.items[lt].t||0)) lt = k; });
  return `<button type="button" class="texbmb" data-act="bmgo" data-k="${lt}" title="底下例句有 ${ks.length} 句時間註記，按一下跳到最新的">🏷 ${ks.length}</button>`;
}
function syncTexRev(card){
  if(!card) return;
  const c = card.querySelectorAll('details.tex .exrow.unf').length;   // 例句列一直在 DOM 裡（收合也在）
  card.classList.toggle('has-exrev', c > 0);
  const b = card.querySelector('.texrevb'); if(b){ b.hidden = !c; b.textContent = '待複習 '+c; b.title = `底下例句有 ${c} 句待複習`; }
  const ch = card.querySelector('.texchev'); if(ch) ch.classList.toggle('rev', c > 0);
}
function tangoWordIndex(n, wordNo){ const T = DLG['t'+n]; return T ? T.lines.findIndex(l => l.no === wordNo) : -1; }
function tangoRowStar(d, i){
  if(!d) return '';
  if(d.tangoEx){ const wi = tangoWordIndex(d.l, d.lines[i].w); return wi >= 0 ? myStarHTML('t', d.l, wi, d.id+':'+i, 'ico') : ''; }
  if(d.tango && d.lines[i].kind !== 'expr') return myStarHTML('t', d.l, i, d.id+':'+i, 'ico');
  return '';
}
function tangoSbtnsHTML(d, i, lv){
  const pick = d.tangoEx && (lv||0)>=1 ? jwPickBtn(d.id+':'+i, true) : '';
  return `<div class="sbtns"><button class="ibtn s" data-act="play" data-d="${d.id}" data-i="${i}" aria-label="播放" title="播放">🔊</button><button class="ibtn s" data-act="rep" data-d="${d.id}" data-i="${i}" aria-label="重複三次" title="重複三次">🔁</button>${tangoRowStar(d, i)}${pick}<button class="ibtn s" data-act="idk" data-d="${d.id}" data-i="${i}" aria-label="我不會（顯示出處並加入複習）" title="我不會">🙋</button>${bmBtn(d, i)}</div>`;
}
function tangoHasEx(d, ln){
  if(!d || !ln || ln.kind==='expr') return false;
  const ed = DLG['t'+d.l+'e'];
  return !!(ed && ed.lines.some(el => el.w === ln.no));
}
function texCardOpen(key){
  const el = document.querySelector(`.line[data-key="${key}"]`);
  const dt = el && el.closest('.tcard') && el.closest('.tcard').querySelector('details.tex');
  return !!(dt && dt.open);
}
function syncTexChev(card){
  if(!card) return;
  const dt = card.querySelector('details.tex');
  const btn = card.querySelector('.texchev');
  if(!btn) return;
  const on = !!(dt && dt.open);
  btn.setAttribute('aria-expanded', on ? 'true' : 'false');
  btn.setAttribute('aria-label', on ? '收合句子' : '展開句子');
  btn.title = on ? '收合句子' : '展開句子';
}
function syncTexAllBtn(){
  const b = document.querySelector('[data-act="texall"]');
  if(!b) return;
  const dts = [...document.querySelectorAll('.tlist details.tex')];
  const allOpen = dts.length && dts.every(d => d.open);
  b.textContent = allOpen ? '收合全部例句' : '展開全部例句';
}
function tangoImgSrc(d, i){
  const ln = d && d.lines && d.lines[i];
  if(!ln || ln.kind==='expr') return '';
  const m = String(d.id||'').match(/^t(\d+)$/);
  if(!m) return '';
  if(((B.tango||{})[m[1]]||{}).noImg) return '';   // 插圖還沒做好的課：不顯示、不列入離線清單
  return `pages/tango/img/${m[1]}-${i}.webp`;
}
function tangoRowHTML(d, i){
  const ln = d.lines[i], key = d.id+':'+i;
  const lv = (reveal[key]||0);
  const showKana = S.showKana && ln.kana && ln.kana !== ln.ja;
  const jaHTML = (ln.kana && ln.kana === ln.ja) ? pitchHTML(ln.ja, ln.acc, ln.pk) : esc(ln.ja);
  const kanaHTML = showKana ? pitchHTML(ln.kana, ln.acc, ln.pk) : '';
  const body = lv>=1 ? `<div class="ja">${jaHTML}</div>${kanaHTML?`<div class="kana">${kanaHTML}</div>`:''}${lv>=2?`<div class="zh">${esc(ln.zh)}</div>`:''}` : maskHTML(ln.ja);
  const hasEx = tangoHasEx(d, ln);
  const open = hasEx && texCardOpen(key);
  const revC = hasEx ? texRevCount(d.l, ln.no) : 0;
  const chev = hasEx ? `<span class="texctl"><button type="button" class="texchev${revC?' rev':''}" data-act="texone" aria-expanded="${open?'true':'false'}" aria-label="${open?'收合句子':'展開句子'}" title="${open?'收合句子':'展開句子'}"><span class="texchev-t">例句</span></button>${texRevBadgeHTML(revC)}${texBmBadgeHTML(d.l, ln.no)}</span>` : '';
  const src = tangoImgSrc(d, i);
  const imgOpen = !!tangoImgOpen[key];
  const imgBtn = src ? `<button type="button" class="timg${imgOpen?' on':''}" data-act="tangoimg" data-k="${key}" aria-expanded="${imgOpen?'true':'false'}" aria-label="放大插圖" title="點一下放大"><img src="${src}" alt="" decoding="async" width="160" height="160" onerror="const b=this.closest('.timg'); if(b) b.hidden=true; const x=document.getElementById('timg-${key.replace(':','_')}'); if(x) x.remove();"></button>` : '';
  const imgBox = src ? `<div class="timgbox${imgOpen?' open':''}" id="timg-${key.replace(':','_')}" data-for="${key}"><img src="${src}" alt="" decoding="async" data-act="tangoimg" data-k="${key}"></div>` : '';
  return `<div class="line srow trow twd${S.unf[key]?' unf':''}" data-key="${key}">${ufHTML(key)}
    <div class="tleft"><div class="tnum">${esc(ln.lab||String(i+1))}</div>${imgBtn}</div>
    <div class="twbody"><div class="stext${lv?'':' masked'}" data-act="rv" data-k="${key}" role="button" tabindex="0" aria-label="${lv>=2?'再點一次隱藏':lv?'顯示中文':'顯示日文'}">${body}</div><div class="twacts">${chev}${tangoSbtnsHTML(d, i)}</div></div>
  </div><div class="srcbox sx" id="src-${key.replace(':','_')}" data-for="${key}"></div>${imgBox}`;
}
function toggleTangoPage(n, pg){
  const key = 'tp-'+n+'-'+pg;
  const open = document.querySelector(`.blkinl[data-for="${key}"]`);
  const btn = document.querySelector(`.tpgbtn[data-n="${n}"][data-pg="${pg}"]`);
  if(open){ open.remove(); if(btn){ btn.classList.remove('on'); btn.setAttribute('aria-expanded','false'); } return; }
  const src = tangoCropSrc(n, pg);
  const el = document.createElement('div'); el.className = 'blkinl'; el.dataset.for = key;
  el.innerHTML = `<div class="blkinl-bar"><span>📖 單語表 p.${pg}</span><span class="small mute">點圖放大</span><button class="blkinl-x" data-act="tangopg" data-n="${n}" data-pg="${pg}" aria-label="收起單語表">收起 ✕</button></div>
    <div class="blkinl-wrap"><img src="${src}" alt="第${n}課單語表 p.${pg}" decoding="async"></div>`;
  el.addEventListener('click', e => { const im = e.target.closest('.blkinl-wrap img'); if(!im) return; im.classList.toggle('z'); });
  el.querySelectorAll('img').forEach(im => im.addEventListener('error', () => { if(!im.parentNode.querySelector('.imgoff')) im.insertAdjacentElement('afterend', Object.assign(document.createElement('div'), {className:'imgoff small', textContent:'📴 離線時尚未下載這張單語表，連上網路後再試，或到 ⚙️ 下載全部離線資料。'})); im.remove(); }, {once:true}));
  const bar = btn && btn.closest('.tpg');
  (bar || document.querySelector('.tlist')).after(el);
  if(btn){ btn.classList.add('on'); btn.setAttribute('aria-expanded','true'); }
  const r = el.getBoundingClientRect(); if(r.bottom > innerHeight) el.scrollIntoView({block:'nearest', behavior:'smooth'});
}
function viewLesson(n){
  const L = LESSON[n]; if(!L) return viewHome();
  renderSide(n); if(!keepReveal) reveal = {};
  current = {type:'review', keys: FLOW[n].flatMap(d => d.lines.map((_,i)=>d.id+':'+i))};
  const gs = Object.entries(B.grammar).filter(([k,g])=>g.l===n);
  const playHelp = '「全部播放」會依課本頁序再接著實用會話，一句一句播完整課（不含本課單語）。';
  $('#view').innerHTML = `
  <div class="lhead-block">
  <div class="crumb"><a href="#/">首頁</a> › ${lessonLabel(n)}</div>
  <h1>${n?`第${n}課　`:''}${esc(L.t)}</h1>
  <div class="lhead-sub"><span class="kana">${esc(L.r)}</span><span class="lhead-zh">${esc(L.zh)}・${esc(L.topic)}</span></div>
  ${UNCERTAIN[n]?`<div class="scene">⚠️ 注意：${esc(UNCERTAIN[n])}，其他文型已對照官方資料。</div>`:''}
  <div class="player lhead-bar">
    <span class="small mute lhead-pg">課本 p.${L.pages[0]}–${L.pages[1]}</span>
    <a class="btn sm" style="text-decoration:none" href="#/p/${L.n}/0">📄 課本頁面（${L.pages[1]-L.pages[0]+1} 頁）</a>
    <button class="btn sm" id="playAllBtn">▶ 全部播放</button>${infoTipHTML(playHelp)}${speedSegHTML()}
    ${lessonQuizSummaryHTML(n)}
  </div>
  <div class="small nowp" id="nowPlaying"></div>
  </div>
  ${bmBarHTML(n)}
  ${B.tango && B.tango[n] ? tangoLessonCard(n) : ''}
  <h2>📖 課本內容（依課本頁序${n?'：本文＋文型':''}）</h2>
  <div class="dlist">${FLOW[n].filter(d=>d.drill||isText(d)).map(fCard).join('')}</div>
  ${n?`<h2>🎧 實用會話（依本課文型自編）</h2>
  <div class="dlist">${FLOW[n].filter(d=>!d.drill&&!isText(d)).map(fCard).join('')}</div>`:''}
  <div class="row" style="margin-top:10px"><a class="btn" style="text-decoration:none" href="#/q/L${n}">✏️ ${lessonLabel(n)} 聽力測驗</a></div>
  ${pagesSection(L)}
  <details ${gs.length<=0?'':''}><summary>📚 ${n?'本課文型':'入門項目'}（${gs.length}）</summary><div class="gl">${gs.map(([k,g])=>gItemHTML(k,g)).join('')}</div></details>
  <div class="row" style="margin-top:14px">${n>0?`<a class="btn ghost" style="text-decoration:none" href="#/l/${n-1}">‹ ${lessonLabel(n-1)}</a>`:''}${n<B.lessons[B.lessons.length-1].n?`<a class="btn ghost" style="text-decoration:none" href="#/l/${n+1}">第${n+1}課 ›</a>`:''}</div>`;
  bindPlayer();
}

function gItemHTML(k, g){ return `<div class="g"><b>${gPatHTML(k, gLabel(k))}</b><div class="ex">${esc(g.ex)}</div><div class="small mute">${esc(g.zh)}</div>${DRILL[k]?`<a class="btn sm ghost" style="text-decoration:none;margin-top:6px" href="#/g/${k}">🎧 同文型聽力練習（${DRILL[k].lines.length} 句）</a>`:''}</div>`; }
// ---- 文型／同文型頁：仿課本「文型 1」排版（標題句 → 1) 2) …；A/B 子行；練習・※ 小節；表格類精簡列）----
function drillParse(d){
  const cnt = {}; d.lines.forEach(l => { const t = (l.tag||'').trim(); cnt[t] = (cnt[t]||0) + 1; });
  let prevNum = null, prevHead = null, prevPg = null;
  return d.lines.map((ln, i) => {
    const t = (ln.tag||'').trim(); let m, r = {kind:'other', left:'', who:'', head:'', note:'', pg:null};
    if((m = t.match(/^文型\s*(.*)$/))){ r.kind = 'main'; r.left = prevNum==='main' ? '' : '文型'; r.who = m[1].replace(/^（(.*)）$/,'$1').trim(); prevNum = 'main'; }
    else if((m = t.match(/^(\d+)\)\s*(.*)$/))){ r.kind = 'num'; r.left = prevNum===m[1] ? '' : m[1]+')'; r.who = m[2]; prevNum = m[1]; }
    else if((m = t.match(/^練習(\S+)\s*(例\d*)?\s*(.*)$/))){ r.kind = 'ex'; r.head = `練習${m[1]}${m[2]?' '+m[2]:''}`; r.who = m[3]; prevNum = null; }
    else if(t[0]==='※'){ r.kind = 'ex'; r.head = '※'; const w = t.slice(1).trim(); if(/^（/.test(w)) r.note = w; else r.who = w; prevNum = null; }
    else if(t && cnt[t] > 1){ r.kind = 'list'; r.head = t; prevNum = null; }
    else { r.kind = 'list'; r.note = t; prevNum = null; }
    if(r.head && r.head === prevHead) r.head = ''; else if(r.head) prevHead = r.head;
    if(r.kind==='main' || r.kind==='num') prevHead = null;
    if(ln.pg && prevPg && ln.pg !== prevPg) r.pg = ln.pg; prevPg = ln.pg || prevPg;
    return r;
  }).map((r, _, all) => { if(!all.whoIdx){ all.whoIdx = {}; all.forEach(x => { if(x.who && !(x.who in all.whoIdx)) all.whoIdx[x.who] = Object.keys(all.whoIdx).length; }); }
    r.color = r.who ? SPK_COLORS[all.whoIdx[r.who] % SPK_COLORS.length] : ''; return r; });
}
// 📖 每個例句區塊（文型句、1) 2) 3)…、※、練習）第一句右邊的課本截圖按鈕（blk.js）
function blkOf(d, i){ const L = d.drill && (window.BLK||{})[d.drill]; if(!L) return null; const e = L.find(x => x[0]===i); return e ? e[1] : null; }
function openBlk(d, i){ const fs = blkOf(d, i); if(!fs) return; const no = lineNo(d, i);
  openPageModal([...new Set(fs.map(e=>e[3]))], bookTitle(d) + '・' + (no ? no.lab.replace(/^文型標題句.*/,'文型') : ''), d.id+':'+i, innerWidth >= SIDE_MIN ? 'side' : 'modal', fs); }
// 手機／窄螢幕：📖 不開全螢幕，直接在這個例句區塊下面展開截圖（再按一次收起）；寬螢幕仍用右側邊視窗
function toggleBlkInline(d, i){
  const key = d.id+':'+i, open = document.querySelector(`.blkinl[data-for="${key}"]`);
  const btn = document.querySelector(`.blkbtn[data-d="${d.id}"][data-i="${i}"]`);
  if(open){ open.remove(); if(btn){ btn.classList.remove('on'); btn.setAttribute('aria-expanded','false'); } return; }
  const fs = blkOf(d, i); if(!fs) return;
  const starts = ((window.BLK||{})[d.drill]||[]).map(x=>x[0]).sort((a,b)=>a-b), nx = starts.find(x=>x>i);
  const last = (nx==null ? d.lines.length : nx) - 1;   // 這個區塊最後一句
  let anchor = document.querySelector(`.line[data-key="${d.id}:${last}"]`) || document.querySelector(`.line[data-key="${key}"]`); if(!anchor) return;
  const sb = anchor.nextElementSibling; if(sb && sb.classList.contains('srcbox')) anchor = sb;
  while(anchor.nextElementSibling && anchor.nextElementSibling.classList.contains('blkinl')) anchor = anchor.nextElementSibling;
  const el = document.createElement('div'); el.className = 'blkinl'; el.dataset.for = key;
  const pgs = [...new Set(fs.map(e=>e[3]))].sort((a,b)=>a-b);
  el.innerHTML = `<div class="blkinl-bar"><span>📖 課本 ${pagesLabel(pgs)}・這一句</span><span class="small mute">點圖放大</span><button class="blkinl-x" data-act="blkpg" data-d="${d.id}" data-i="${i}" aria-label="收起課本截圖">收起 ✕</button></div>`
    + fs.map(([f,w,h,p]) => `<div class="blkinl-wrap"><img src="pages/${f}" width="${w}" height="${h}" alt="課本 p.${p}（這一句）" style="max-width:${Math.round(w*1.2)}px" decoding="async"></div>`).join('');
  el.addEventListener('click', e => { const im = e.target.closest('.blkinl-wrap img'); if(!im) return; const z = !im.classList.contains('z'); im.classList.toggle('z', z); im.style.maxWidth = z ? 'none' : Math.round(+im.getAttribute('width')*1.2)+'px'; });
  el.querySelectorAll('img').forEach(im => im.addEventListener('error', () => { if(!im.parentNode.querySelector('.imgoff')) im.insertAdjacentHTML('afterend', '<div class="imgoff small">📴 離線時尚未下載這張課本截圖，連上網路後再試，或到 ⚙️ 下載全部離線資料。</div>'); im.remove(); }, {once:true}));
  anchor.after(el);
  if(btn){ btn.classList.add('on'); btn.setAttribute('aria-expanded','true'); }
  const r = el.getBoundingClientRect(); if(r.bottom > innerHeight) el.scrollIntoView({block:'nearest', behavior:'smooth'});
}
function drillRowHTML(d, i, P){
  const ln = d.lines[i], key = d.id+':'+i, r = (P || drillParse(d))[i];
  const lv = (reveal[key]||0);
  const who = r.who ? `<span class="swho" style="color:${r.color}">${esc(r.who)}：</span>` : '';
  const body = lv>=1 ? `<div class="ja">${who}${jaHTML(ln)}</div>${S.showKana?`<div class="kana">${esc(ln.kana)}</div>`:''}${lv>=2?`<div class="zh">${esc(ln.zh)}</div>`:''}${r.note?`<div class="snote">${esc(r.note)}</div>`:''}`
                     : (r.who ? `<span class="swho inl" style="color:${r.color}">${esc(r.who)}：</span>` : '') + maskHTML(ln.ja);
  const pre = (r.pg ? `<div class="spg">p.${r.pg}</div>` : '') + (r.head ? `<div class="shead">${esc(r.head)}</div>` : '');
  return pre + `<div class="line srow drow k-${r.kind}${r.left?' first':''}${S.unf[key]?' unf':''}${JW_PICK===key?' jw-pick':''}" data-key="${key}">${ufHTML(key)}<div class="snum">${esc(r.left)}</div>
    <div class="stext${lv?'':' masked'}" data-act="rv" data-k="${key}" role="button" tabindex="0" aria-label="${lv>=2?'再點一次隱藏':lv?'顯示中文':'顯示日文'}">${body}</div>
    <div class="sbtns"><button class="ibtn s" data-act="play" data-d="${d.id}" data-i="${i}" aria-label="播放" title="播放">🔊</button><button class="ibtn s" data-act="rep" data-d="${d.id}" data-i="${i}" aria-label="重複三次" title="重複三次">🔁</button>${jwPickBtn(key, lv>=1)}<button class="ibtn s" data-act="idk" data-d="${d.id}" data-i="${i}" aria-label="我不會（顯示出處並加入複習）" title="我不會">🙋</button>${blkOf(d, i) ? `<button class="ibtn s blkbtn${document.querySelector(`.blkinl[data-for="${key}"]`)?' on':''}" aria-expanded="${!!document.querySelector(`.blkinl[data-for="${key}"]`)}" data-act="blkpg" data-d="${d.id}" data-i="${i}" aria-label="看課本上這一句（截圖）" title="課本上這一句">📖</button>` : ''}${bmBtn(d, i)}</div>
    ${jwHintHTML(key)}
  </div><div class="srcbox sx" id="src-${key.replace(':','_')}" data-for="${key}"></div>`;
}
function viewDrill(k){
  const d = DRILL[k]; if(!d) return viewHome();
  const g = B.grammar[k], n = d.l, L = LESSON[n];
  renderSide(n); if(!keepReveal) reveal = {};
  current = {type:'dlg', d, idxs: d.lines.map((_,i)=>i)};
  $('#view').innerHTML = `
  <div class="crumb"><a href="#/">首頁</a> › <a href="#/l/${n}">${n?`第${n}課 `:''}${esc(L.t)}</a> › ${n?'同文型練習':esc(g.p)}</div>
  <div class="small"><span class="badge txt">同文型聽力練習・課本例句（${d.lines.length} 句，皆標頁碼）</span></div>
  <div class="hrow"><h1>🎧 ${gPatHTML(k, gLabel(k))}</h1>${bookBtnHTML(d, !!(window.BLK||{})[k])}</div>
  <div class="scene">💡 ${esc(g.zh)}</div>
  ${n ? bmBarHTML(n, true) : ''}
  ${playerHTML()}
  <div class="script dscript" id="lines" data-blk><div class="dtitle"><span class="dbadge">${n?'文型 '+esc(k.split('-')[1]):'入門'}</span> <span class="small mute">p.${g.pg}</span>${blkBtn(false)}</div>${(P => d.lines.map((_,i)=>drillRowHTML(d,i,P)).join(''))(drillParse(d))}</div>
  <div class="small mute" style="margin-top:6px">點文字：第 1 次顯示日文、第 2 次顯示中文、第 3 次再隱藏。🔊 播放　🔁 重複三次　🙋 我不會（看出處、加入複習）${(window.BLK||{})[k]?'　📖 課本上這一句（截圖）':''}</div>
  <div class="row" style="margin-top:14px">
    <a class="btn" style="text-decoration:none" href="#/q/${d.id}">✏️ 小測驗：聽到的是哪一句？／意思是？</a>
  </div>
  ${flowNavHTML(d)}`;
  bindPlayer();
}
function quizScore(id){ const v = S.quiz[id]; return v==null ? null : +v; }
function qStatusOf(id){
  const sc = quizScore(id), heard = !!S.done[id];
  let side, cls;
  if(sc==null){ side = `<div class="qst qst-todo">未測驗</div>`; cls = 'qcard-todo'; }
  else if(sc>=100){ side = `<div class="qst qst-ok"><span class="qst-mark">✔</span><span class="qst-lab">測驗</span><span class="qst-score">100%</span></div>`; cls = 'qcard-ok'; }
  else { side = `<div class="qst qst-mid"><span class="qst-mark">✔</span><span class="qst-lab">測驗</span><span class="qst-score">${sc}%</span></div>`; cls = 'qcard-mid'; }
  if(heard) side += `<div class="hst">已聽完</div>`;
  return {cls, side: `<div class="qcard-side">${side}</div>`};
}
function lessonQuizItems(n){
  const ids = (FLOW[n]||[]).map(d => d.id);
  if(B.tango && B.tango[n] && DLG['t'+n]) ids.push('t'+n);
  return ids;
}
function lessonQuizSummaryHTML(n){
  const ids = lessonQuizItems(n);
  if(!ids.length) return '';
  const done = ids.filter(id => quizScore(id)!=null).length;
  return `<div class="qsum qsum-pill${done===ids.length?' all':''}"><span class="qsum-lab">小測驗</span><span class="qsum-num">${done}/${ids.length}</span><span class="qsum-lab">已完成</span></div>`;
}
function fCard(d){ if(!d.drill) return dCard(d); const k = d.drill, g = B.grammar[k];
  const q = qStatusOf(d.id);
  return `<a class="card gcard qcard ${q.cls}" href="#/g/${k}"><div class="qcard-main"><div class="lnum"><span class="badge">${k[0]==='0'?'入門':'文型'+esc(k.split('-')[1])}・p.${g.pg}</span></div><div class="ltitle">${gPatHTML(k, g.t||g.p)}</div><div class="small mute">${k[0]==='0'?'課本內容':'課本例句'} ${d.lines.length} 句</div></div>${q.side}</a>`; }
function dCard(d){
  const q = qStatusOf(d.id);
  return `<a class="card qcard ${q.cls}" href="#/d/${d.id}"><div class="qcard-main"><div class="lnum">${d.src?`<span class="badge txt">${esc(d.src.label)}・p.${d.src.page}</span>`:`<span class="badge">實用會話 ${esc(d.id)}</span>`}</div><div class="ltitle">${esc(d.title)}</div><div class="small mute">${esc(d.scene)}（${d.lines.length} 句）</div></div>${q.side}</a>`; }
/* ---------------- textbook pages ---------------- */
const pageList = L => { const a=[]; for(let p=L.pages[0]; p<=L.pages[1]; p++) a.push(p); return a; };
// 整本課本（使用者提供的 PDF 全部 272 頁，0 = 封面前空白頁；253 起為別冊，頁碼另計）
const BOOKL = {n:'b', t:'整本課本', pages:[0, 271]};
const BOOK_TOC = [{t:'封面・はじめに・このテキストについて・目次', a:0, b:7}]
  .concat(B.lessons.map(l => ({t: l.n ? `第${l.n}課 ${l.t}` : l.t, a:l.pages[0], b:l.pages[1]})))
  .concat([['付録：動詞・い形容詞・な形容詞一覧',213,219],['助数詞表',220,222],['文型一覧',223,229],['50音索引',230,252],['別冊 各課索引',253,271]].map(([t,a,b])=>({t,a,b})));
const tocOf = p => BOOK_TOC.find(x => p>=x.a && p<=x.b) || BOOK_TOC[0];
const pLabel = p => p>=254 ? `別冊 p.${p-254}` : p===253 ? '別冊 表紙' : `p.${p}`;
const LOF = n => n==='b' ? BOOKL : LESSON[n];
const pageSrc = p => `pages/p${String(p).padStart(3,'0')}.webp`;
function pagesSection(L){
  const ps = pageList(L);
  return `<h2 id="pages">📄 課本頁面（p.${ps[0]}–${ps[ps.length-1]}，共 ${ps.length} 頁）</h2>
  <div class="row" style="margin-bottom:8px"><a class="btn" style="text-decoration:none" href="#/p/${L.n}/0">📖 翻頁瀏覽</a><button class="btn sm ghost" data-act="pgcache" data-l="${L.n}">⬇︎ 本課頁面存離線</button><span class="small mute" id="pgcInfo"></span></div>
  <div class="thumbs">${ps.map((p,i)=>`<a href="#/p/${L.n}/${i}" class="thumb"><img loading="lazy" decoding="async" src="${pageSrc(p)}" alt="第${L.n}課 課本 p.${p}" width="1200" height="1714"><span>p.${p}</span></a>`).join('')}</div>`;
}
let pv = null;
function viewPage(n, idx){
  const L = LOF(n); if(!L) return viewHome();
  const BK = n==='b';
  const ps = pageList(L); idx = Math.max(0, Math.min(ps.length-1, idx|0)); const p = ps[idx];
  renderSide(BK ? 'book' : n); current = null;
  pv = {n, idx, len: ps.length, zoom: (pv && pv.n===n) ? pv.zoom : 1};
  const prevL = BK ? null : LESSON[n-1], nextL = BK ? null : LESSON[n+1], sec = BK ? tocOf(p) : null;
  $('#view').innerHTML = `
  <div class="crumb"><a href="#/">首頁</a> › ${BK ? '整本課本' : `<a href="#/l/${n}">${n?`第${n}課 `:''}${esc(L.t)}</a> › 課本頁面`}</div>
  ${BK ? `<div class="row pvnav" style="margin:4px 0 8px;gap:6px;flex-wrap:wrap"><select id="bkToc" aria-label="目次" style="max-width:100%;font-size:14px;padding:4px">${BOOK_TOC.map(x=>`<option value="${x.a}" ${x===sec?'selected':''}>${esc(x.t)}（${pLabel(x.a)}–${pLabel(x.b)}）</option>`).join('')}</select>
    <form id="bkGo" style="display:flex;gap:4px;align-items:center"><span class="small">跳到 p.</span><input id="bkNum" type="number" inputmode="numeric" min="0" max="271" value="${p}" style="width:4.5em;font-size:14px;padding:3px"><button class="btn sm ghost">Go</button></form>
    <button class="btn sm ghost" data-act="pgcache" data-l="b" data-a="${sec.a}" data-b="${sec.b}">⬇︎ 這一段存離線</button><span class="small mute" id="pgcInfo"></span></div>` : ''}
  <div class="pvbar">
    <a class="btn sm ghost" href="${idx>0?`#/p/${n}/${idx-1}`:(prevL?`#/p/${n-1}/${pageList(prevL).length-1}`:'#/p/'+n+'/0')}" aria-label="上一頁" style="text-decoration:none">‹ 上一頁</a>
    <div class="pvlabel"><b>${BK ? `${pLabel(p)}<span class="small mute" style="font-weight:normal">・${esc(sec.t.length>14 ? sec.t.slice(0,13)+'…' : sec.t)}</span>` : `${lessonLabel(n)}・p.${p}`}</b><span class="small mute">（${idx+1} / ${ps.length}）</span></div>
    <a class="btn sm ghost" href="${idx<ps.length-1?`#/p/${n}/${idx+1}`:(nextL?`#/p/${n+1}/0`:'#/p/'+n+'/'+idx)}" aria-label="下一頁" style="text-decoration:none">下一頁 ›</a>
  </div>
  <div class="pvtools row"><div class="seg"><button data-z="1" class="${pv.zoom===1?'on':''}">符合寬度</button><button data-z="1.6" class="${pv.zoom===1.6?'on':''}">1.6×</button><button data-z="2.4" class="${pv.zoom===2.4?'on':''}">2.4×</button></div>
    <button class="btn sm ghost" id="pvFull">⛶ 全螢幕</button><a class="btn sm ghost" style="text-decoration:none" href="${pageSrc(p)}" target="_blank" rel="noopener">原圖</a></div>
  <div class="pvwrap" id="pvwrap"><img id="pvimg" width="1200" height="1714" src="${pageSrc(p)}" alt="課本 ${pLabel(p)}" style="width:${pv.zoom*100}%"></div>
  <div class="small mute" style="margin-top:6px">左右滑動或按 ← → 翻頁；點兩下放大／縮小；手機也可以用兩指縮放。${idx===ps.length-1&&nextL?'下一頁會進入第'+(n+1)+'課。':''}</div>
  <div class="pvstrip">${(BK ? ps.filter(q=>q>=sec.a&&q<=sec.b) : ps).map(q=>{ const i = ps.indexOf(q); return `<a href="#/p/${n}/${i}" class="${i===idx?'cur':''}">${BK?pLabel(q):'p.'+q}</a>`; }).join('')}</div>`;
  if(BK){ $('#bkToc').onchange = e => { location.hash = `#/p/b/${e.target.value}`; };
    $('#bkGo').onsubmit = e => { e.preventDefault(); const v = Math.max(0, Math.min(271, parseInt($('#bkNum').value,10)||0)); location.hash = `#/p/b/${v}`; }; }
  // preload neighbours
  [ps[idx+1], ps[idx-1]].forEach(q => { if(q){ const im = new Image(); im.src = pageSrc(q); } });
  const wrap = $('#pvwrap'), img = $('#pvimg');
  const setZoom = z => { pv.zoom = z; img.style.width = (z*100)+'%'; document.querySelectorAll('[data-z]').forEach(b=>b.classList.toggle('on', +b.dataset.z===z)); };
  document.querySelectorAll('[data-z]').forEach(b => b.onclick = () => setZoom(+b.dataset.z));
  let lastTap = 0;
  img.addEventListener('click', e => { const t = Date.now(); if(t-lastTap < 350){ setZoom(pv.zoom>1?1:2.4); } lastTap = t; });
  img.addEventListener('dblclick', e => e.preventDefault());
  $('#pvFull').onclick = () => { const el = wrap; if(document.fullscreenElement) document.exitFullscreen(); else if(el.requestFullscreen) el.requestFullscreen().catch(()=>openRaw()); else if(el.webkitRequestFullscreen) el.webkitRequestFullscreen(); else openRaw(); };
  const openRaw = () => window.open(pageSrc(p), '_blank');
  let sx=0, sy=0, multi=false;
  wrap.addEventListener('touchstart', e => { multi = e.touches.length>1; sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, {passive:true});
  wrap.addEventListener('touchend', e => {
    if(multi || pv.zoom>1 || (window.visualViewport && visualViewport.scale>1.05)) return;
    const t = e.changedTouches[0], dx = t.clientX-sx, dy = t.clientY-sy;
    if(Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)*1.5) flip(dx<0 ? 1 : -1);
  }, {passive:true});
}
function flip(dir){
  if(!pv) return; const i = pv.idx + dir;
  if(i>=0 && i<pv.len) location.hash = `#/p/${pv.n}/${i}`;
  else if(pv.n==='b') return;
  else if(i<0 && LESSON[pv.n-1]) location.hash = `#/p/${pv.n-1}/${pageList(LESSON[pv.n-1]).length-1}`;
  else if(i>=pv.len && LESSON[pv.n+1]) location.hash = `#/p/${pv.n+1}/0`;
}
document.addEventListener('keydown', e => { if(!location.hash.startsWith('#/p/') || /INPUT|SELECT|TEXTAREA/.test((e.target&&e.target.tagName)||'')) return; if(e.key==='ArrowRight') flip(1); else if(e.key==='ArrowLeft') flip(-1); });
async function cacheLessonPages(n, a, b){
  if(!('caches' in window)) return toast('此瀏覽器不支援離線');
  const ps = n==='b' ? pageList({pages:[a, b]}) : pageList(LESSON[n]); const c = await caches.open('nh-pages-v1'); let k=0;
  for(const p of ps){ try{ if(!(await c.match(pageSrc(p)))) await c.add(pageSrc(p)); }catch(e){} k++; const el=$('#pgcInfo'); if(el) el.textContent=`${k}/${ps.length}`; }
  if(n!=='b') for(const [id, es] of Object.entries(window.SEC||{})) if(DLG[id] && DLG[id].l==n) for(const e of es){ try{ const u='pages/sec/'+e[0]; if(!(await c.match(u))) await c.add(u); }catch(err){} }
  if(n!=='b') for(const [k, bs] of Object.entries(window.BLK||{})) if(DRILL[k] && DRILL[k].l==n) for(const b of bs) for(const e of b[1]){ try{ const u='pages/'+e[0]; if(!(await c.match(u))) await c.add(u); }catch(err){} }
  const el=$('#pgcInfo'); if(el) el.textContent = n==='b' ? '這一段已存離線 ✓' : '本課頁面已存離線 ✓';
}
// ---- 📖 課本 p.xx：各項目對應的課本頁面（覆蓋視窗） ----
const SPAN = {'5-T2':[64,65], '6-T1':[70,71], '12-T1':[138,139]}; // 本文跨兩頁
function itemPages(d){
  if(d.drill) return [...new Set(d.lines.map(l=>l.pg).filter(Boolean))].sort((a,b)=>a-b);
  if(d.src) return SPAN[d.id] || [d.src.page];
  return [...new Set(d.lines.flatMap(l=>l.g||[]).map(k=>B.grammar[k] && B.grammar[k].pg).filter(Boolean))].sort((a,b)=>a-b); // 實用會話：所依據的文型頁
}
function pagesLabel(ps){ const run = ps.every((p,i)=>!i || p===ps[i-1]+1); return 'p.' + (ps.length===1 ? ps[0] : run ? `${ps[0]}–${ps[ps.length-1]}` : ps.join('・')); }
function bookBtnHTML(d, mini){ const ps = itemPages(d); if(!ps.length) return '';
  if(mini) return `<button class="bookbtn mini" data-act="bookpg" data-d="${d.id}" title="打開整頁課本（每一句右邊的 📖 只顯示那一句）">📄 整頁 ${pagesLabel(ps)}</button>`;
  const lab = ps.length>3 && !ps.every((p,i)=>!i || p===ps[i-1]+1) ? `p.${ps[0]} 等 ${ps.length} 頁` : pagesLabel(ps);
  return `<button class="btn sm ghost bookbtn" data-act="bookpg" data-d="${d.id}" title="${d.src||d.drill?'打開課本上這一段':'打開這段會話所依據的課本文型段落'}">📖 課本 ${lab}</button>`; }
// 句子編號：文型／同文型頁依課本編號——文型標題句、1)→第1句、2)→第2句…；練習的例句標「練習x 例」，※ 為參考
function drillNo(ln){
  const t = (ln.tag||'').trim(); let m;
  if((m = t.match(/^文型\s*(.*)$/))){ const r = m[1].replace(/^（(.*)）$/,'$1').trim(); return {pre:'文型', lab:'文型標題句'+(r?` ${r}`:'')}; }
  if((m = t.match(/^(\d+)\)\s*(.*)$/))) return {pre:'', lab:`第${m[1]}句`+(m[2]?` ${m[2]}`:'')};
  if((m = t.match(/^練習(\S+)\s*(.*)$/))) return {pre:'', lab:`練習${m[1]}${m[2]?' '+m[2]:''}`};
  if(t[0]==='※') return {pre:'', lab:'※參考'+(t.slice(1).trim()?' '+t.slice(1).trim():'')};
  return null;
}
function lineNo(d, i){ const ln = d.lines[i]; if(d.ytw) return {pre: i ? '單語造句' : '單語', lab: i ? `${d.ytw.ja.replace(/^〜/, '')}・造句${i}` : d.ytw.ja.replace(/^〜/, '')}; if(d.ytx) return {pre:'造句', lab:`第${d.ytSrc+1}句・造句${i+1}`}; if(d.yt) return {pre:'', lab:`第${i+1}句 ${ytClockOf(ln.st)}–${ytClockOf(ln.en)}`}; if(d.mine) return d.myEx ? {pre:'例句', lab:`第${i+1}句`} : d.myForms ? {pre:'動詞變化', lab: ln.lab||''} : {pre:'我的單語', lab: ln.kana||''}; if(d.tangoEx) return {pre:'例句', lab: (ln.w&&ln.ex) ? `${ln.w}-${ln.ex}` : `第${i+1}句`}; if(d.tango) return {pre: ln.kind==='expr' ? 'いろいろな表現' : '單語', lab: ln.lab || String(ln.no||i+1)}; if(ln.lab) return {pre:'', lab:ln.lab}; if(d.drill){ const r = drillNo(ln); if(r) return r; return {pre:ln.tag||'', lab:`第${i+1}句`}; }
  if(ln.scene) return {pre:'', lab:'課本場景標示'};   // 本文：場景卡片不算句數；其餘一張＝課本一個說話輪次／段落
  return {pre:'', lab:`第${d.lines.slice(0, i+1).filter(l => !l.scene).length}句`}; }
let PM = null;   // 目前開著的課本頁視窗：{el, mode:'side'|'modal', id, ps, i, zoom, go, zoomTo}
const SIDE_MIN = 1100; // 寬螢幕：在內容右側開側邊視窗；較窄（手機）用全螢幕覆蓋
function bookTitle(d){ return d.drill ? gLabel(d.drill).replace(/ p\.[\d・–]+$/,'') : d.src ? `第${d.l}課 ${d.src.label}` : `實用會話 ${d.id}（依據的文型頁）`; }
// 只截取這一項在課本上的那一段（pages/sec/*.webp，見 sec.js）；實用會話＝所依據的各文型段落
function secList(d){ const S2 = window.SEC || {};
  if(d.drill || d.src) return S2[d.id] && S2[d.id].length ? S2[d.id] : null;
  const ks = [...new Set(d.lines.flatMap(l=>l.g||[]))].filter(k=>B.grammar[k]).sort((a,b)=>B.grammar[a].pg-B.grammar[b].pg || (+a.split('-')[1]||0)-(+b.split('-')[1]||0));
  const kk = ks.filter(k=>S2['g'+k]); if(!kk.length) return null;   // 入門的文型沒有截段 → 只列有截段的；「看整頁」仍有全部頁面
  const seen = new Set(); return kk.flatMap(k=>S2['g'+k]).filter(e=>!seen.has(e[0]) && seen.add(e[0])); }
function openBook(d){
  if(PM && PM.mode==='side' && PM.id===d.id){ closePageModal(); return; }   // 再按一次＝收起側邊視窗
  openPageModal(itemPages(d), bookTitle(d), d.id, innerWidth >= SIDE_MIN ? 'side' : 'modal', secList(d));
}
function openPageModal(ps, title, id, mode, sec){
  const keepZoom = PM && PM.mode==='side' && mode==='side' ? PM.zoom : 1;
  closePageModal(true);
  const side = mode==='side';
  const el = document.createElement(side ? 'aside' : 'div'); el.className = side ? 'pm pside' : 'pm';
  if(side) el.setAttribute('aria-label', '課本頁面：'+title); else { el.setAttribute('role','dialog'); el.setAttribute('aria-modal','true'); el.setAttribute('aria-label', title); }
  el.innerHTML = `<div class="pm-bar"><span class="t">📖 ${esc(title)}</span>
    <button class="btn sm" data-pm="prev" aria-label="上一頁">‹</button><span class="small" id="pmLab"></span><button class="btn sm" data-pm="next" aria-label="下一頁">›</button>
    <div class="seg"><button data-pz="1">符合寬度</button><button data-pz="1.6">1.6×</button><button data-pz="2.4">2.4×</button></div>
    <button class="btn sm pmfull" data-pm="full" hidden>看整頁</button>
    <button class="btn sm" data-pm="close" aria-label="關閉">✕${side?'':' 關閉'}</button></div>
    <div class="pm-wrap" id="pmWrap"></div>`;
  if(side){ document.querySelector('.layout').appendChild(el); document.body.classList.add('has-pside'); }
  else { document.body.appendChild(el); document.body.style.overflow = 'hidden'; }
  PM = {el, mode, id, ps, i:0, zoom:keepZoom, sec: sec || null, full: !sec};
  const wrap = el.querySelector('#pmWrap'), fullBtn = el.querySelector('[data-pm="full"]');
  const show = () => { const secMode = !!(PM.sec && !PM.full), lab = el.querySelector('#pmLab');
    wrap.classList.toggle('secmode', secMode);
    if(secMode){
      if(!wrap.querySelector('.secimg')){ const n = PM.sec.length;
        wrap.innerHTML = PM.sec.map(([f,w,h,p],j)=>`<figure class="secfig">${n>1?`<figcaption>p.${p}（${j+1}/${n}）</figcaption>`:''}<img class="secimg" src="${f.includes('/') ? 'pages/'+f : 'pages/sec/'+f}" width="${w}" height="${h}" alt="課本 p.${p}（這一段）"></figure>`).join(''); }
      lab.textContent = pagesLabel([...new Set(PM.sec.map(e=>e[3]))].sort((a,b)=>a-b)) + (PM.sec.some(e=>e[0].startsWith('blk/')) ? ' 這一句' : ' 這一段');
      el.querySelectorAll('[data-pm="prev"],[data-pm="next"]').forEach(b => b.style.display = 'none');
    } else {
      let img = wrap.querySelector('#pmImg'); if(!img){ wrap.innerHTML = '<img id="pmImg" width="1200" height="1714" alt="">'; img = wrap.querySelector('#pmImg'); }
      const p = PM.ps[PM.i]; img.src = pageSrc(p); img.alt = `課本 p.${p}`;
      lab.textContent = `p.${p}` + (PM.ps.length>1 ? `（${PM.i+1}/${PM.ps.length}）` : '');
      el.querySelectorAll('[data-pm="prev"],[data-pm="next"]').forEach(b => { b.style.display = ''; b.style.visibility = PM.ps.length>1 ? 'visible' : 'hidden'; });
      const nx = PM.ps[PM.i+1]; if(nx){ const im = new Image(); im.src = pageSrc(nx); }
    }
    wrap.querySelectorAll('img').forEach(im => { im.style.width = (PM.zoom*100)+'%'; if(/\/blk\//.test(im.getAttribute('src')||'')) im.style.maxWidth = Math.round((+im.getAttribute('width'))*1.2*PM.zoom)+'px'; });
    fullBtn.hidden = !PM.sec || !PM.ps.length; fullBtn.textContent = secMode ? '看整頁' : '只看這段';
    fullBtn.title = secMode ? '打開完整的課本頁面' : '回到只顯示這一段';
    el.querySelectorAll('[data-pz]').forEach(b => b.classList.toggle('on', +b.dataset.pz===PM.zoom)); wrap.scrollTop = 0;
    document.querySelectorAll('.bookbtn').forEach(b => b.classList.toggle('on', side && b.dataset.d===PM.id));
    document.querySelectorAll('.blkbtn').forEach(b => b.classList.toggle('on', side && b.dataset.d+':'+b.dataset.i===PM.id)); };
  PM.go = dir => { if(PM.sec && !PM.full) return; const j = PM.i + dir; if(j>=0 && j<PM.ps.length){ PM.i = j; show(); } };
  PM.zoomTo = z => { PM.zoom = z; show(); };
  PM.show = show;
  el.addEventListener('click', e => { const b = e.target.closest('[data-pm],[data-pz]'); if(!b) return;
    if(b.dataset.pz) PM.zoomTo(+b.dataset.pz); else if(b.dataset.pm==='close') closePageModal();
    else if(b.dataset.pm==='full'){ PM.full = !PM.full; PM.i = 0; show(); }
    else PM.go(b.dataset.pm==='next' ? 1 : -1); });
  let last = 0; wrap.addEventListener('click', e => { if(e.target.tagName!=='IMG') return; const t = Date.now(); if(t-last < 350) PM.zoomTo(PM.zoom>1 ? 1 : 2.4); last = t; });
  let sx=0, sy=0, multi=false;
  wrap.addEventListener('touchstart', e => { multi = e.touches.length>1; sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, {passive:true});
  wrap.addEventListener('touchend', e => { if(multi || PM.zoom>1 || (window.visualViewport && visualViewport.scale>1.05)) return;
    const t = e.changedTouches[0], dx = t.clientX-sx, dy = t.clientY-sy; if(Math.abs(dx)>60 && Math.abs(dx)>Math.abs(dy)*1.5) PM.go(dx<0 ? 1 : -1); }, {passive:true});
  show();
  if(!side){ try{ history.pushState({pm:1}, ''); PM.pushed = true; }catch(e){} el.querySelector('[data-pm="close"]').focus(); }   // 手機「返回」鍵／手勢 = 關閉
}
function closePageModal(silent){
  if(!PM) return; const pm = PM; PM = null;
  pm.el.remove();
  if(pm.mode==='side'){ document.body.classList.remove('has-pside'); document.querySelectorAll('.bookbtn.on,.blkbtn.on').forEach(b => b.classList.remove('on')); }
  else document.body.style.overflow = '';
  if(!silent && pm.pushed && history.state && history.state.pm) history.back();
}
// 換到別的項目：側邊視窗跟著換成新項目的課本頁；沒有課本頁的畫面（首頁、課次總覽…）就收起
function syncBookPanel(){
  if(!PM || PM.mode!=='side') return;
  const m = location.hash.match(/^#\/(d|g)\/([^/?]+)/), d = m && (m[1]==='g' ? DLG['g'+decodeURIComponent(m[2])] : DLG[decodeURIComponent(m[2])]);
  const ps = d ? itemPages(d) : [];
  if(!ps.length || innerWidth < SIDE_MIN){ closePageModal(true); return; }
  if(d.id !== String(PM.id).split(':')[0]) openPageModal(ps, bookTitle(d), d.id, 'side', secList(d)); else PM.show();
}
addEventListener('resize', () => { if(PM && PM.mode==='side' && innerWidth < SIDE_MIN) closePageModal(true); });
window.addEventListener('popstate', () => { if(PM && PM.mode==='modal'){ PM.pushed = false; closePageModal(true); } });
document.addEventListener('keydown', e => { if(!PM || /INPUT|SELECT|TEXTAREA/.test((e.target&&e.target.tagName)||'')) return;
  if(e.key==='Escape'){ e.preventDefault(); closePageModal(); } else if(e.key==='ArrowRight') PM.go(1); else if(e.key==='ArrowLeft') PM.go(-1); }, true);

let reveal = {}; // key -> level 0..2
let tangoImgOpen = {}; // 單語插圖是否放大
function lineHTML(d, i, opts={}){
  const ln = d.lines[i]; const key = d.id+':'+i; const sp = d.sp[ln.s];
  const lv = (reveal[key]||0);
  const inRev = !!S.review[key];
  return `<div class="line${S.unf[key]?' unf':''}${JW_PICK===key?' jw-pick':''}" data-key="${key}">
    <div class="lhead">${ufHTML(key, ln.scene)}<span class="spk ${ln.cls||ln.s}">${esc(sp.name)}</span><span class="small mute">${d.drill&&!opts.showId?`p.${ln.pg}${lineNo(d,i).pre?' '+esc(lineNo(d,i).pre):''}・`:''}${opts.showId?`${d.ytw?'▶ YouTube 單語 '+esc(d.ytx.title):d.ytx?'▶ YouTube 造句 '+esc(d.ytx.title):d.yt?'▶ YouTube '+esc(d.yt.title):d.mine?'⭐ 我的單語':d.mix?'🎧 綜合聽力':d.drill?`${d.l?'文型'+d.drill:'入門'} p.${ln.pg}`:d.situ?`場合使用（課外）第${d.l}課${d.src.label}`:d.src?`第${d.l}課${d.src.label} p.${d.src.page}`:d.id}・`:''}${esc(lineNo(d,i).lab)}</span>
      <div class="lbtns"><button class="ibtn" data-act="play" data-d="${d.id}" data-i="${i}" aria-label="播放這句">🔊</button><button class="ibtn" data-act="rep" data-d="${d.id}" data-i="${i}" aria-label="重複三次">🔁</button>${jwPickBtn(key, lv>=1)}</div></div>
    ${S.listenFirst&&lv>=1?`<div class="lrv" data-act="rv" data-k="${key}" role="button" tabindex="0" aria-label="${lv===1?'顯示中文':'隱藏'}">`:''}${lv>=1?`<div class="ja">${jaHTML(ln)}</div>${S.showKana?`<div class="kana">${esc(ln.kana)}</div>`:''}`:`<button class="hiddenText" data-act="rv" data-k="${key}">👂 先聽聽看… 點這裡顯示日文</button>`}
    ${lv>=2?`<div class="zh">${esc(ln.zh)}</div>`:''}${S.listenFirst&&lv>=1?'</div>':''}
    ${jwHintHTML(key)}
    <div class="reveal-actions">
      ${lv===1?`<button class="btn sm ghost" data-act="rv" data-k="${key}">顯示中文</button>`:lv===2&&S.listenFirst?`<button class="btn sm ghost" data-act="rv" data-k="${key}">隱藏</button>`:''}
      <button class="btn sm alt" data-act="idk" data-d="${d.id}" data-i="${i}">🙋 我不會</button>
      ${inRev && opts.review?`<button class="btn sm ok" data-act="got" data-k="${key}">✓ 我會了</button>`:''}
    </div>
    <div class="srcbox" id="src-${key.replace(':','_')}"></div>
  </div>`;
}
function playerHTML(noMode){
  return `<div class="player"><div class="row">
    <button class="btn" id="playAllBtn">▶ 全部播放</button>
    ${speedSegHTML()}
  </div></div>`;
}
function infoTipHTML(msg){
  return `<button type="button" class="info-tip" data-act="playhelp" data-tip="${esc(msg)}" title="${esc(msg)}" aria-label="說明">ⓘ</button>`;
}
let current = null; // {type, d, idxs}
// 每個區塊各自的「顯示全文／隱藏」（不儲存；換頁就回到聽力優先）
function blkBtn(on){ return `<button class="bshow${on?' on':''}" data-act="bshow" aria-pressed="${on}" title="${on?'回到聽力優先（隱藏這一段）':'這一段顯示全文（日文＋假名＋中文）'}">${on?'🙈 隱藏':'👁 顯示全文'}</button>`; }
function blockShow(b){
  const box = b.closest('[data-blk]'); if(!box) return; const on = !b.classList.contains('on');
  if(box.tagName==='DETAILS' && on) box.open = true;
  box.querySelectorAll('details.tex').forEach(dt => { dt.open = on; const c = dt.closest('.tcard'); if(c) syncTexChev(c); });
  [...new Set([...box.querySelectorAll('details.vfd')].map(dt => dt.dataset.j))].forEach(j => vfSetAll(j, on));
  syncTexAllBtn();
  const mine = el => el.parentElement.closest('[data-blk]') === box;
  [...box.querySelectorAll('.line[data-key]')].filter(mine).forEach(el => { const k = el.dataset.key, [id, i] = k.split(':');
    reveal[k] = on ? 2 : 0; if(!on) closeSrc(k); rerenderLine(DLG[id], +i, {}); });
  [...box.querySelectorAll('.dline')].filter(mine).forEach(el => { const lv = on ? 2 : 0; el.dataset.lv = lv; el.querySelector('.dtext').innerHTML = drillTextHTML(DLG[el.dataset.d], +el.dataset.i, lv); });
  b.outerHTML = blkBtn(on);
  jwPaintMine();
}
// ---- 本文／實用會話：仿課本的對話框排版（一個輪次一行：說話者｜文字）----
const SPK_COLORS = ['#1b5fa8','#b5251f','#1d6434','#8a4fbf','#b8620b','#0f7c86'];
function isNarr(d){ const ss = new Set(d.lines.filter(l=>!l.scene).map(l=>l.s)); return ss.size===1; }
function spkColor(d, s){ if(d.situ) return SPK_COLORS[Math.max(0, 'ABCDEF'.indexOf(String(s).replace(/^\d+/, ''))) % SPK_COLORS.length]; const ks = Object.keys(d.sp).filter(k=>k!=='S'); return SPK_COLORS[Math.max(0, ks.indexOf(s)) % SPK_COLORS.length]; }
function maskHTML(t){ const n = Math.max(3, [...t.replace(/[（）]/g,'')].length), per = 22; let h = '';
  for(let r = n; r > 0; r -= per) h += `<span class="mask" style="width:${Math.min(r, per)*0.95+0.5}em"></span>`;
  return h + `<span class="sr">（點一下顯示日文）</span>`; }
function rowHTML(d, i){
  const ln = d.lines[i], key = d.id+':'+i, sp = d.sp[ln.s];
  const lv = (reveal[key]||0), narr = isNarr(d) && !ln.scene;
  const name = ln.scene ? '' : narr ? '' : `<div class="sname" style="color:${spkColor(d, ln.s)}">${esc(sp.name)}<span class="colon">：</span></div>`;
  const body = (ln.scene ? '<span class="stag">場景</span>' : '') + (lv>=1 ? `<div class="ja">${jaHTML(ln)}</div>${S.showKana?`<div class="kana">${esc(ln.kana)}</div>`:''}${lv>=2?`<div class="zh">${esc(ln.zh)}</div>`:''}` : maskHTML(ln.ja));
  return `<div class="line srow${ln.scene?' sscene':''}${narr?' snarr':''}${S.unf[key]?' unf':''}${JW_PICK===key?' jw-pick':''}" data-key="${key}">${ufHTML(key, ln.scene)}${name}
    <div class="stext${lv?'':' masked'}" data-act="rv" data-k="${key}" role="button" tabindex="0" aria-label="${lv>=2?'再點一次隱藏':lv?'顯示中文':'顯示日文'}">${body}</div>
    <div class="sbtns"><button class="ibtn s" data-act="play" data-d="${d.id}" data-i="${i}" aria-label="播放" title="播放">🔊</button>${ln.scene?'':`<button class="ibtn s" data-act="rep" data-d="${d.id}" data-i="${i}" aria-label="重複三次" title="重複三次">🔁</button>`}${jwPickBtn(key, lv>=1 && !ln.scene)}<button class="ibtn s" data-act="idk" data-d="${d.id}" data-i="${i}" aria-label="我不會（顯示出處並加入複習）" title="我不會">🙋</button>${bmBtn(d, i)}</div>
    ${jwHintHTML(key)}
  </div><div class="srcbox sx" id="src-${key.replace(':','_')}" data-for="${key}"></div>`;
}
function illList(d){ return (window.ILL||{})[d.id] || []; }
function illThumb(d, e, j, cls){ const [f,w,h,p] = e; return `<button class="illb${cls||''}" data-act="ill" data-d="${d.id}" data-j="${j}" aria-label="放大插圖（p.${p}）" title="p.${p}"><img src="pages/ill2/${f}" width="${w}" height="${h}" alt="課本插圖 p.${p}" decoding="async"></button>`; }
function illHTML(d){
  const L = illList(d); if(L.length!==1 || L[0][4]) return '';
  return `<div class="ill">${illThumb(d, L[0], 0)}<div class="illcap">插圖 p.${L[0][3]}</div></div>`;
}
/* rows with per-sentence pictures: wrap runs of rows; each run gets its own picture cell */
function scriptRowsHTML(d){
  const L = illList(d), rows = d.lines.map((_,i)=>rowHTML(d,i));
  if(!L.some(e=>e[4])) return rows.join('');
  const spans = []; L.forEach((e,j)=>{ if(!e[4]) return; const [a,b] = e[4]; let s = spans.find(x=>x.a===a && x.b===b); if(!s) spans.push(s = {a, b, js:[]}); s.js.push(j); });
  spans.sort((x,y)=>x.a-y.a);
  let html = '', i = 0;
  const grp = (a, b, js) => `<div class="igrp${js.length?'':' noimg'}"><div class="igrows">${rows.slice(a, b+1).join('')}</div><div class="igimg${js.length>1?' two':''}">${js.map(j=>illThumb(d, L[j], j)).join('')}</div></div>`;
  for(const s of spans){ if(s.a > i) html += grp(i, s.a-1, []); html += grp(s.a, s.b, s.js); i = s.b+1; }
  if(i < rows.length) html += grp(i, rows.length-1, []);
  return `<div class="igrid">${html}</div><div class="illcap">插圖 ${[...new Set(L.map(x=>'p.'+x[3]))].join('・')}</div>`;
}
function openIll(id, j){
  const L = (window.ILL||{})[id]; if(!L) return; let k = j;
  const box = document.createElement('div'); box.className = 'illbox'; box.setAttribute('role','dialog'); box.setAttribute('aria-label','插圖');
  const draw = () => { const [f,,,p] = L[k]; box.innerHTML = `<img src="pages/ill2/${f}" alt="課本插圖 p.${p}"><div class="illbar">${L.length>1?`<button class="ibtn" data-x="prev" aria-label="上一張">‹</button>`:''}<span>p.${p}${L.length>1?`　${k+1} / ${L.length}`:''}</span>${L.length>1?`<button class="ibtn" data-x="next" aria-label="下一張">›</button>`:''}<button class="ibtn" data-x="close" aria-label="關閉">✕</button></div>`; };
  const close = () => { box.remove(); document.removeEventListener('keydown', onKey); window.removeEventListener('hashchange', close); };
  const onKey = e => { if(e.key==='Escape') close(); else if(e.key==='ArrowRight' && L.length>1){ k=(k+1)%L.length; draw(); } else if(e.key==='ArrowLeft' && L.length>1){ k=(k+L.length-1)%L.length; draw(); } };
  box.onclick = e => { e.stopPropagation(); const x = e.target.closest('[data-x]'); if(x){ if(x.dataset.x==='close') close(); else { k = (k + (x.dataset.x==='next'?1:L.length-1)) % L.length; draw(); } return; } close(); };
  document.addEventListener('keydown', onKey); window.addEventListener('hashchange', close); draw(); document.body.appendChild(box);
}
function viewDialogue(id){

  const d = DLG[id]; if(!d) return viewHome();
  renderSide(d.l); if(!keepReveal) reveal = {};
  const L = LESSON[d.l]; const ds = B.dialogues.filter(x=>x.l===d.l); const pos = ds.indexOf(d);
  current = {type:'dlg', d, idxs: d.lines.map((_,i)=>i)};
  $('#view').innerHTML = `
  <div class="crumb"><a href="#/">首頁</a> › <a href="#/l/${d.l}">第${d.l}課 ${esc(L.t)}</a> › ${d.src?esc(d.src.label):'對話 '+d.id}</div>
  <div class="small"><span class="badge ${d.src?'txt':''}">${esc(srcTag(d))}</span></div>
  <div class="hrow"><h1>${esc(d.title)}</h1>${bookBtnHTML(d)}</div>
  <div class="scene">🎬 ${esc(d.scene)}</div>
  ${bmBarHTML(d.l, true)}
  ${playerHTML()}
  <div class="script${isNarr(d)?' narr':''}${illHTML(d)?' has-ill':''}" id="lines" data-blk><div class="blkbar">${rpOK(d, d.lines.map((_, i) => i)) ? rpBtn(d.id) : ''}${blkBtn(false)}</div>${illHTML(d)}${scriptRowsHTML(d)}</div>
  <div class="small mute" style="margin-top:6px">點文字：第 1 次顯示日文、第 2 次顯示中文、第 3 次再隱藏。🔊 播放　🔁 重複三次　🙋 我不會（看出處、加入複習）</div>
  ${splitHTML(d)}
  ${situHTML(d)}
  <div class="row" style="margin-top:14px">
    <a class="btn" style="text-decoration:none" href="#/q/${d.id}">✏️ 這段的聽力測驗</a>
  </div>
  ${flowNavHTML(d)}`;
  bindPlayer();
}
function splitHTML(d){ const v = SPLITD[d.id]; if(!v) return '';
  const n = v.lines.length;
  return `<section class="splitsec" aria-label="逐句聽力練習" data-blk>
    <div class="splithead"><h2>🎧 逐句聽力練習</h2><button class="btn sm" data-act="dall" data-d="${v.id}">▶ 全部播放</button><span class="small mute">${n} 句</span>${blkBtn(false)}</div>
    <div class="small mute">上面有人一次說兩句以上，這裡拆成一句一句聽。點文字：第 1 次顯示日文、第 2 次顯示中文、第 3 次再隱藏。</div>
    ${v.groups.map(g => { const ln = d.lines[g.ti];
      return `<div class="splitgrp"><div class="splitsrc"><span class="spk ${ln.s}">${esc(d.sp[ln.s].name)}</span> ${esc(lineNo(d, g.ti).lab)}（共 ${g.idx.length} 句）・課本 p.${d.src ? d.src.page : ''}</div>
        <div class="lines">${g.idx.map(k => lineHTML(v, k)).join('')}</div></div>`; }).join('')}
  </section>`; }
function situHTML(d){ const v = SITUD[d.id]; if(!v) return '';
  return `<section class="situsec" aria-label="場合使用">
    <div class="splithead"><h2>💬 場合使用</h2><span class="xtra-badge">課外情境例句（非課本原文）</span><button class="btn sm" data-act="dall" data-d="${v.id}">▶ 全部播放</button></div>
    <div class="small mute">用這段本文的句型，換到其他生活場合（N5–N4 程度）。不是課本內容，課本原文請看上面。</div>
    ${v.groups.map(g => `<details class="script situgrp" data-blk${g.si===0?' open':''}><summary class="situhead"><span class="sittag">🎬 情境${g.si+1}</span><span class="sittl">${esc(g.t)}</span><span class="sitbtns">${rpOK(v, g.idx) ? rpBtn(v.id, g.si) : ''}${blkBtn(false)}</span></summary>${g.idx.map(k => rowHTML(v, k)).join('')}</details>`).join('')}
  </section>`; }
function rerenderLine(d, i, opts){
  const key = d.id+':'+i; const el = document.querySelector(`.line[data-key="${key}"]`); if(!el) return;
  const sb = document.getElementById('src-'+key.replace(':','_'));
  const box = sb ? sb.innerHTML : '';
  const hiddenAgain = S.listenFirst && !(reveal[key]||0);
  if(hiddenAgain && JW_PICK === key) JW_PICK = '';
  if(el.classList.contains('srow')){   // 本文／文型／實用會話: panel is a sibling of the row, keep it
    const tmp = document.createElement('div'); tmp.innerHTML = el.classList.contains('drow') ? drillRowHTML(d, i) : el.classList.contains('ytrow') ? ytRowHTML(d, i) : el.classList.contains('ytxrow') ? ytxRowHTML(d, i) : el.classList.contains('mysrow') ? mySrcRowHTML(d, i) : el.classList.contains('exrow') ? tangoExRowHTML(d, i) : el.classList.contains('myrow') ? myRowHTML(d, i) : el.classList.contains('trow') ? tangoRowHTML(d, i) : rowHTML(d, i);
    const nr = tmp.querySelector('.srow');
    if(el.classList.contains('myrow') || el.classList.contains('mysrow')) document.querySelectorAll(`.line[data-key="${key}"]`).forEach((x, n) => { if(n) x.replaceWith(nr.cloneNode(true)); });
    el.replaceWith(nr);
    if(box && hiddenAgain){ closeSrc(key); jwPaintPick(); return; }
    if(box) setIdk(document.querySelector(`.line[data-key="${key}"]`), true);
    jwPaintPick();
    return;
  }
  el.outerHTML = lineHTML(d, i, opts);
  const nel = document.querySelector(`.line[data-key="${key}"]`);
  // hidden again (tap cycle back to 0) → its info panel closes too
  if(box && !hiddenAgain){ nel.querySelector('.srcbox').innerHTML = box; setIdk(nel, true); }
  jwPaintPick();
}
function bindPlayer(){
  const pb = $('#playAllBtn');
  if(pb) pb.onclick = async () => {
    if(curPlaying){ stopAll(); return; }
    const c = current; if(!c) return;
    if(c.type==='review'){
      stopAll(); const token = playToken;
      for(const k of c.keys){ const [id,i] = k.split(':'); if(token!==playToken) break; const ok = await playLine(DLG[id], +i, token); if(!ok) break; await wait(800); }
      if(token===playToken) setPlaying(null); return;
    }
    if(c.d && c.d.tango && S.tangoExPlay !== false){
      const finished = await playSeqMix(tangoPlayItems(c.d));
      if(finished && c.type==='dlg'){ S.done[c.d.id] = true; save(); toast('這段聽完了 👍 試試看測驗吧'); }
      return;
    }
    const finished = await playSeq(c.d, c.idxs);
    if(finished && c.type==='dlg'){ S.done[c.d.id] = true; save(); toast('這段聽完了 👍 試試看測驗吧'); }
  };
  document.querySelectorAll('.player [data-sp]').forEach(b => b.onclick = () => { S.speed = +b.dataset.sp; save(); syncSpeedUI(); });
}

/* review */
function viewReview(){
  renderSide('review');
  const {unf, rev} = revKeys(); const revOnly = rev.filter(k=>!S.unf[k]);
  const keys = unf.concat(revOnly);
  current = {type:'review', keys};
  if(!keepReveal) reveal = {};
  const card = k => { const [id,i]=k.split(':'); return lineHTML(DLG[id], +i, {review:true, showId:true}); };
  $('#view').innerHTML = `
  <div class="crumb"><a href="#/">首頁</a> › 複習清單</div>
  <h1>📝 複習清單（${keys.length}）</h1>
  <p class="small mute">在句子左邊打勾＝還不熟悉；答錯或按「我不會」的句子也會自動加進來。</p>
  ${keys.length? playerHTML() + `<div class="row" style="margin:6px 0 10px"><a class="btn alt" style="text-decoration:none" href="#/q/review">✏️ 複習測驗</a></div>` : `<div class="card">目前沒有需要複習的句子 🎉</div>`}
  ${unf.length?`<h2 class="revh">☑️ 還不熟悉的句子（${unf.length}）<span class="small mute">取消打勾就會移除</span></h2><div class="lines">${unf.map(card).join('')}</div>`:''}
  ${revOnly.length?`<h2 class="revh">🙋 答錯／我不會（${revOnly.length}）<span class="small mute">聽熟了就按「✓ 我會了」</span></h2><div class="lines">${revOnly.map(card).join('')}</div>`:''}`;
  bindPlayer();
}

/* ---------------- 綜合聽力測驗（v3.26） ----------------
   選課（單選／複選／連選）→ 從句庫 BOOK.mix 挑「本句所屬課（最新用到的課）」在所選範圍內的句子 → 一句一句先聽再看。
   選課與題數存在 nhStudy.mixPref（獨立，不寫入 bunkaListen.v2）；「我不會」照舊寫入複習清單（key mx:<i>，會同步）。 */
const MIX_PREF_KEY = 'nhStudy.mixPref';
function mixPref(){ try{ const o = JSON.parse(localStorage.getItem(MIX_PREF_KEY)||'{}') || {}; return {sel: Array.isArray(o.sel) ? o.sel.filter(n => LESSON[n]) : [], n: [10,20,0].includes(o.n) ? o.n : 10, lv: MIX_LV[o.lv] ? o.lv : 'm'}; }catch(e){ return {sel:[], n:10, lv:'m'}; } }
function saveMixPref(){ try{ localStorage.setItem(MIX_PREF_KEY, JSON.stringify({sel:[...MXP.sel].sort((a,b)=>a-b), n:MXP.n, lv:MXP.lv})); }catch(e){} }
let MXP = null;  // 選課畫面 {sel:Set, anchor, rangeMode, last, n}
let MX = null;   // 測驗中 {key, sel, order, pos, idk:Set, done}
const mixLv = () => (MXP && MXP.lv) || 'm';
const mixCount = (l, lv) => MIX.filter(x => x.l===l && (x.lv||'m')===(lv||mixLv())).length;
const mixLessons = () => B.lessons.filter(l => MIX.some(x => x.l===l.n));
const lsName = n => n===0 ? '入門' : `第${n}課`;
function selEncode(arr){ const a = [...new Set(arr)].sort((x,y)=>x-y), out = [];
  for(let i = 0; i < a.length;){ let j = i; while(j+1 < a.length && a[j+1]===a[j]+1) j++; out.push(j > i+1 ? `${a[i]}-${a[j]}` : j===i+1 ? `${a[i]},${a[j]}` : `${a[i]}`); i = j+1; }
  return out.join(','); }
function selDecode(str){ const out = new Set();
  String(str||'').split(',').forEach(p => { const m = p.match(/^(\d+)(?:-(\d+))?$/); if(!m) return; const a = +m[1], b = m[2]!=null ? +m[2] : a;
    for(let n = Math.min(a,b); n <= Math.max(a,b); n++) if(LESSON[n]) out.add(n); });
  return [...out].sort((x,y)=>x-y); }
function selLabel(arr){ if(!arr.length) return '尚未選課';
  return selEncode(arr).split(',').map(p => { const [a,b] = p.split('-').map(Number); return b!=null ? `${lsName(a)}～${lsName(b)}` : lsName(a); }).join('・'); }
function mixPool(sel, lv){ const S2 = new Set(sel); lv = lv || mixLv(); return MIX.map((_,i)=>i).filter(i => S2.has(MIX[i].l) && (MIX[i].lv||'m')===lv); }
/* 各課輪流取句（每課都會出到），再打散順序 */
function mixBuildOrder(sel, n, lv){ const by = {};
  shuffle(mixPool(sel, lv)).forEach(i => (by[MIX[i].l] = by[MIX[i].l] || []).push(i));
  const ls = shuffle(Object.keys(by)), out = []; let more = true;
  while(more){ more = false; for(const l of ls){ if(by[l].length){ out.push(by[l].shift()); more = true; } } }
  return shuffle(n ? out.slice(0, n) : out); }
const MIX_LV_DESC = {e:'短句、一個子句、常用單字、ます形', m:'一般長度的句子，組合單語與文型', h:'較長的句子或兩句連在一起，變化與文型較多'};
const mixKey = (sel, lv) => selEncode(sel) + (lv && lv!=='m' ? '@' + lv : '');
function viewMixPick(){
  renderSide('mix'); current = null;
  if(!MXP){ const p = mixPref(); MXP = {sel:new Set(p.sel), anchor:null, rangeMode:false, last:null, n:p.n, lv:p.lv}; }
  drawMixPick();
}
function drawMixPick(){
  const sel = [...MXP.sel].sort((a,b)=>a-b), pool = mixPool(sel).length, take = MXP.n ? Math.min(MXP.n, pool) : pool;
  const opts = mixLessons().map(l => `<option value="${l.n}">${lsName(l.n)}</option>`).join('');
  $('#view').innerHTML = `<div class="crumb"><a href="#/">首頁</a> › 綜合聽力測驗</div>
  <h1>🎧 綜合聽力測驗</h1>
  <p class="small mute mxlead">選要測驗的課，會用這幾課的單語、本文與文型組成新的句子（只用到所選的課與之前學過的內容）。先聽再看：點文字第 1 次顯示日文＋假名、第 2 次加中文；下拉可看這句用到的單語、文型、動詞與形容詞變化。</p>
  <div class="card mxpick">
    <div class="mxbar"><b>① 選課</b><span class="small mute">${MXP.rangeMode ? `<b class="mxhint">連選中：${MXP.anchor==null ? '先點開始的課' : `已從${lsName(MXP.anchor)}開始，再點結束的課`}</b>` : '點一下＝選／取消，可以複選'}</span></div>
    <div class="row mxtools"><button class="btn sm ghost" data-act="mxall">全選</button><button class="btn sm ghost" data-act="mxnone">清除</button><button class="btn sm mxrange${MXP.rangeMode?' on':' alt'}" data-act="mxrange" aria-pressed="${MXP.rangeMode}">↔ 連選${MXP.rangeMode?'：開':''}</button></div>
    <div class="mxchips">${mixLessons().map(l => { const on = MXP.sel.has(l.n); return `<button class="mxchip${on?' on':''}${MXP.anchor===l.n?' anchor':''}" data-act="mxchip" data-l="${l.n}" aria-pressed="${on}" title="${esc(l.t)}"><b>${l.n ? l.n : '入門'}</b><small>${l.n ? '課・' : ''}${mixCount(l.n)}句</small></button>`; }).join('')}</div>
    <div class="row mxfromto small"><span>一次選一段：從</span><select id="mxFrom" aria-label="從哪一課">${opts}</select><span>到</span><select id="mxTo" aria-label="到哪一課">${opts}</select><button class="btn sm ghost" data-act="mxft">加入這一段</button></div>
  </div>
  <div class="card mxpick"><div class="mxbar"><b>② 難度</b><span class="small mute">${MIX_LV_DESC[MXP.lv]}</span></div>
    <div class="seg mxlv" role="group" aria-label="難度">${['e','m','h'].map(k => `<button data-act="mxlv" data-lv="${k}" class="${MXP.lv===k?'on':''}" aria-pressed="${MXP.lv===k}">${MIX_LV[k]}</button>`).join('')}</div></div>
  <div class="card mxpick"><div class="mxbar"><b>③ 題數</b></div>
    <div class="seg" role="group" aria-label="題數">${[10,20,0].map(n => `<button data-act="mxn" data-n="${n}" class="${MXP.n===n?'on':''}">${n ? n+' 句' : '全部'}</button>`).join('')}</div></div>
  <div class="mxgo"><div class="small"><b>已選：</b>${esc(selLabel(sel))}・<b>${MIX_LV[MXP.lv]}</b><span class="mute">（可出題 ${pool} 句）</span></div>
    <button class="btn mxstart" data-act="mxstart"${pool ? '' : ' disabled'}>▶ 開始測驗${pool ? `（${take} 句）` : ''}</button></div>`;
  const f = $('#mxFrom'), t = $('#mxTo'); if(f && t){ f.value = String(sel.length ? sel[0] : 1); t.value = String(sel.length ? sel[sel.length-1] : 3); }
}
function mixStart(sel, n, push, lv){
  lv = lv || mixLv();
  MX = {key:mixKey(sel, lv), sel, lv, order:mixBuildOrder(sel, n, lv), pos:0, idk:new Set(), done:false};
  const h = '#/mix/' + MX.key; if(push && location.hash !== h) history.pushState(null, '', h);
  reveal = {}; drawMixRun(); window.scrollTo(0, 0);
  playLine(DLG.mx, MX.order[0]);
}
function viewMixRun(key){
  const [sk, lk] = String(key).split('@'), lv = MIX_LV[lk] ? lk : 'm';
  const sel = selDecode(sk);
  if(!sel.length || !mixPool(sel, lv).length) return viewMixPick();
  if(!MX || MX.key !== mixKey(sel, lv)) MX = {key:mixKey(sel, lv), sel, lv, order:mixBuildOrder(sel, mixPref().n, lv), pos:0, idk:new Set(), done:false};
  if(!keepReveal) reveal = {};
  drawMixRun();
}
function drawMixRun(){
  renderSide('mix');
  const d = DLG.mx, n = MX.order.length, lab = esc(selLabel(MX.sel)), lvb = `<span class="mxlvtag lv-${MX.lv||'m'}">${MIX_LV[MX.lv||'m']}</span>`;
  const crumb = `<div class="crumb"><a href="#/">首頁</a> › <a href="#/mix">綜合聽力測驗</a> › ${lab}</div>`;
  if(MX.done){ current = null; const k = MX.idk.size;
    $('#view').innerHTML = `${crumb}<h1>🎉 這一輪完成了！</h1>
    <div class="card mxsum"><div>範圍：<b>${lab}</b>　難度：${lvb}</div><div style="margin-top:4px">共聽了 <b>${n}</b> 句${k ? `・按了「🙋 我不會」<b>${k}</b> 句（已加入複習清單）` : '・沒有按「我不會」，很棒！'}</div></div>
    <div class="row" style="margin-top:12px"><button class="btn" data-act="mxagain">🔁 同範圍再來一輪</button><a class="btn alt" href="#/mix" style="text-decoration:none">🎯 換課</a>${k ? `<a class="btn ghost" href="#/review" style="text-decoration:none">📝 複習清單</a>` : ''}</div>`;
    return; }
  const i = MX.order[MX.pos];
  current = {type:'mix', d, idxs:[i]};
  $('#view').innerHTML = `${crumb}
  <div class="mxhead"><h1>🎧 綜合聽力測驗</h1><a class="btn sm ghost" href="#/mix" style="text-decoration:none">🎯 換課</a></div>
  <div class="mxprog"><div class="small"><b>第 ${MX.pos+1} / ${n} 句</b>　${lvb}<span class="mute">　範圍：${lab}</span></div><div class="bar"><i style="width:${Math.round((MX.pos+1)/n*100)}%"></i></div></div>
  <div class="row mxplay"><button class="btn" data-act="play" data-d="mx" data-i="${i}">🔊 播放</button><button class="btn sm ghost" data-act="rep" data-d="mx" data-i="${i}">🔁 聽 3 次</button>${speedSegHTML()}</div>
  <div class="lines mxline">${lineHTML(d, i, {})}</div>
  <details class="mxdet"><summary>📋 解說：中文・單語・文型・變化</summary><div class="mxdetbody">${mixInfoHTML(i)}</div></details>
  <div class="row mxnav">${MX.pos > 0 ? `<button class="btn ghost" data-act="mxprev">◀ 上一句</button>` : ''}<button class="btn mxnext" data-act="mxnext">${MX.pos < n-1 ? '下一句 ▶' : '🎉 完成'}</button></div>
  <p class="small mute">先只聽，再點虛線框看日文；聽不懂就按「🙋 我不會」，會顯示這句用到的單語與文型，並加入複習清單。</p>`;
}
const VGRP = {I:'I類（五段動詞）', II:'II類（一段動詞）', III:'III類（不規則動詞）'};
const KANJI_RE = /[\u4e00-\u9fff々]/;
/* 使用形的讀音：去掉原形與讀音共同的假名語尾，剩下的漢字部分換成讀音（来る 依後面的假名念 き／こ／く） */
function mixReading(base, r, used){
  if(!r || r===base || !KANJI_RE.test(used)) return '';
  let out;
  if(base==='来る' && used[0]==='来'){ const nx = used.charAt(1); out = (/[なら]/.test(nx) ? 'こ' : /[るれ]/.test(nx) ? 'く' : 'き') + used.slice(1); }
  else { let a = base, b = r; while(a && b && a.slice(-1)===b.slice(-1) && !KANJI_RE.test(a.slice(-1))){ a = a.slice(0,-1); b = b.slice(0,-1); }
    if(!a || !used.startsWith(a)) return ''; out = b + used.slice(a.length); }
  return KANJI_RE.test(out) ? '' : out;
}
function mixInfoHTML(i){
  const m = MIX[i]; if(!m) return '';
  const rdS = (w, r) => r && r!==w ? `<span class="mxr">${esc(r)}</span>` : '';
  const split = t => (t.match(/[^。？！]+[。？！]?/g) || []).map(x => x.replace(/^[　\s]+/, '')).filter(x => x.trim());
  const fs = split(m.furi.replace(/[【】]/g, '')), zs = split(m.zh);
  let h = `<div class="mxinfo">`;
  // 句子＋中文（多句時一句一行，各自配中文）
  h += `<div class="mxblk"><div class="mxlab">${fs.length > 1 ? `句子・中文（${fs.length} 句）` : '中文'}</div>`;
  if(fs.length > 1 && fs.length === zs.length) h += fs.map((t, k) => `<div class="mxs"><span class="mxsn">${k+1}</span><div><div class="mxs-ja">${furiHTML(t)}</div><div class="mxs-zh">${esc(zs[k])}</div></div></div>`).join('');
  else h += (fs.length > 1 ? fs.map((t, k) => `<div class="mxs"><span class="mxsn">${k+1}</span><div><div class="mxs-ja">${furiHTML(t)}</div></div></div>`).join('') : '') + `<div class="mxs-zh mxs-zh1">${esc(m.zh)}</div>`;
  h += `</div>`;
  // 單語（動詞・形容詞：本句用法＋可展開的變化表）
  const conj = [...(m.c||[]).map(x => ({k:'v', x})), ...(m.a||[]).map(x => ({k:'a', x}))], usedSet = new Set();
  const useLine = (w) => { const us = conj.filter(o => o.x[0]===w); us.forEach(o => usedSet.add(o));
    if(!us.length) return '';
    return `<div class="mxv-use">${us.map(({k, x}) => { const [base, r, used, form, grp] = x, ur = mixReading(base, r, used);
      const g0 = String(grp).split('（')[0], gx = String(grp).slice(g0.length);
      const gl = k==='v' ? (VGRP[g0] || g0) + gx : (grp==='な' ? 'な形容詞' : 'い形容詞');
      return `<div><span class="mxusel">本句</span><b class="mxused">${esc(used)}</b>${ur ? `<span class="mxr">${esc(ur)}</span>` : ''}<span class="mxform">${esc(form)}</span>${MXF[w] ? '' : `<span class="mxgrp">${esc(gl)}</span>`}</div>`; }).join('')}</div>`; };
  if(m.v && m.v.length){
    h += `<div class="mxblk"><div class="mxlab">單語</div><div class="mxvl">${m.v.map(([w, r, zh, l]) => {
      const F = MXF[w], extra = useLine(w) + mixFormsHTML(w, m);
      const head = `<div class="mxv-h"><div class="mxv-w"><b>${esc(w)}</b>${rdS(w, r)}</div><div class="mxv-zh">${esc(zh)}</div><div class="mxv-l">${F ? `<span class="mxgtag">${esc(MXF_G[F.g] || F.g)}</span>` : ''}${l!=null ? `<span class="mxpill">${l==='補' ? '補充' : esc(lsName(+l))}</span>` : ''}</div></div>`;
      return `<div class="mxv${extra ? ' card2' : ''}">${head}${extra}</div>`; }).join('')}</div></div>`;
  }
  // 單語表沒列到的變化（例如可能形的原形、する動詞）
  const rest = conj.filter(o => !usedSet.has(o));
  if(rest.length) h += `<div class="mxblk"><div class="mxlab">其他變化</div><div class="mxvl">${rest.map(({k, x}) => { const [base, r, used, form, grp] = x, ur = mixReading(base, r, used);
      const g0 = String(grp).split('（')[0], gx = String(grp).slice(g0.length);
      const gl = k==='v' ? (VGRP[g0] || g0) + gx : (grp==='な' ? 'な形容詞' : 'い形容詞');
      return `<div class="mxv card2"><div class="mxv-h"><div class="mxv-w"><b>${esc(base)}</b>${rdS(base, r)}</div><div class="mxv-zh"></div><div class="mxv-l"><span class="mxgtag">${esc(gl)}</span></div></div><div class="mxv-use"><div><span class="mxusel">本句</span><b class="mxused">${esc(used)}</b>${ur ? `<span class="mxr">${esc(ur)}</span>` : ''}<span class="mxform">${esc(form)}</span></div></div></div>`; }).join('')}</div></div>`;
  // 文型
  if(m.g && m.g.length){
    // v3.31：文型小卡（同單語卡）：標題＋課次 → 意思 → 本句（用到文型的部分紅字、漢字上方假名）→ 課本例句（可播）
    const GM = (B.mixGM || [])[i] || {}, GX = B.mixG || {};
    const mk = f => furiHTML(f).replace(/〔/g, '<span class="mxgm">').replace(/〕/g, '</span>');
    h += `<div class="mxblk"><div class="mxlab">文型</div><div class="mxgl">${m.g.map(k => { const g = B.grammar[k]; if(!g) return '';
      const no = k.split('-')[1], gx = GX[k] || {}, href = DRILL[k] ? '#/g/'+k : '#/l/'+g.l;
      const sen = GM[k] || (m.furi || '').replace(/[【】]/g, '');
      const plain = f => (f || '').replace(/《[^》]*》|[〔〕【】\s　]/g, '');
      const same = gx.ex2 && plain(gx.ex) === plain(sen);   // 本句剛好就是課本例句 → 改用另一句課本例句
      const ex = (same ? gx.ex2 : gx.ex) || (g.main || g.ex || '').replace(/[【】]/g, ''), xi = same ? gx.i2 : gx.i;
      const play = DRILL[k] && xi != null && DRILL[k].lines[xi] ? `<button class="mxgplay" data-act="play" data-d="g${esc(k)}" data-i="${xi}" aria-label="播放課本例句">▶</button>` : '';
      return `<div class="mxg card2"><a class="mxg-src" href="${href}"><span>出處：${esc(lsName(g.l))}・文型${esc(no)}${g.pg ? `・p.${g.pg}` : ''}</span><span class="mxg-go">›</span></a>`
        + `<a class="mxg-h" href="${href}"><span class="mxg-p">【${esc(g.p)}】</span></a>`
        + (g.zh ? `<div class="mxg-row"><span class="mxusel">意思</span><span class="mxg-zh">${esc(g.zh)}</span></div>` : '')
        + (ex ? `<div class="mxg-row mxg-exr"><span class="mxusel">課本例句</span><span class="mxg-ex">${mk(ex)}</span>${play}</div>` : '')
        + `<div class="mxg-row"><span class="mxusel">本句</span><span class="mxg-s">${mk(sen)}</span></div>`
        + `</div>`; }).join('')}</div></div>`;
  }
  if(m.n) h += `<div class="mxblk"><div class="mxlab">補充</div><div class="mxnote">${esc(m.n)}</div></div>`;
  h += `<div class="mxls">難度 ${MIX_LV[m.lv||'m']}・用到 ${(m.ls||[]).map(lsName).join('・')}・本句屬於${lsName(m.l)}</div>`;
  return h + `</div>`;
}
/* 單語裡的動詞／形容詞：可展開的變化表（BOOK.mixForms，建置時產生並用詞典驗證），本句用到的那一形標紅 */
const MXF_OPEN_KEY = 'nhStudy.mixFormsOpen';   // 變化表預設展開；收合後記住（獨立於 bunkaListen.v2）
function mixFormsOpen(){ try{ return localStorage.getItem(MXF_OPEN_KEY) !== '0'; }catch(e){ return true; } }
document.addEventListener('toggle', e => { const d = e.target; if(!d || !d.classList || !d.classList.contains('mxft')) return;
  try{ localStorage.setItem(MXF_OPEN_KEY, d.open ? '1' : '0'); }catch(err){} }, true);
const MXF_G = {I:'I類（五段）', II:'II類（一段）', III:'III類（不規則）', 'い':'い形容詞', 'な':'な形容詞'};
function mixFormsHTML(w, m){
  const F = MXF[w]; if(!F) return '';
  const used = [...(m.c||[]), ...(m.a||[])].filter(x => x[0]===w).map(x => x[2]);
  let hit = -1;
  if(used.length){
    const cand = [];
    F.f.forEach(([lab, fu, p], k) => {
      cand.push([p, k]);
      if(F.k==='v' && lab==='ます形') cand.push([p.replace(/ます$/, ''), k]);
      if(F.k==='i'){ const st = p.replace(/(くない|かった|くなかった|くて|く)$/, '');
        if(lab==='現在否定') cand.push([st + 'くありません', k]);
        if(lab==='過去否定') cand.push([st + 'くありませんでした', k]); }
      if(F.k==='na'){ const st = w;
        if(lab==='現在肯定') cand.push([st + 'です', k]);
        if(lab==='現在否定') cand.push([st + 'じゃありません', k], [st + 'ではありません', k]);
        if(lab==='過去肯定') cand.push([st + 'でした', k]);
        if(lab==='過去否定') cand.push([st + 'じゃありませんでした', k], [st + 'じゃなかったです', k]); }
    });
    cand.sort((a, b) => b[0].length - a[0].length);
    for(const [p, k] of cand){ if(p && used.some(u => u.startsWith(p))){ hit = k; break; } }
  }
  return `<details class="mxft"${mixFormsOpen() ? ' open' : ''}><summary>變化表</summary><div class="mxftab">${F.f.map(([lab, fu], k) => `<div class="mxfc${k===hit ? ' hit' : ''}"><span class="mxfl">${esc(lab)}</span><span class="mxfv">${furiHTML(fu)}</span></div>`).join('')}</div></details>`;
}
function mixSrcHTML(d, i){
  const m = MIX[i];
  return `<div class="src"><div>📖 <b>出處</b>：綜合聽力測驗（本 App 自編新句・${lsName(m.l)}程度，只用到${lsName(m.l)}及之前的單語與文型）</div>${mixInfoHTML(i)}</div>`;
}
function mixAct(act, b, e){
  if(act==='mxchip'){ const l = +b.dataset.l;
    if(MXP.rangeMode){ if(MXP.anchor==null){ MXP.anchor = l; MXP.sel.add(l); }
      else { const a = Math.min(MXP.anchor, l), z = Math.max(MXP.anchor, l); for(let n = a; n <= z; n++) if(mixCount(n)) MXP.sel.add(n); MXP.anchor = null; toast(`已選 ${lsName(a)}～${lsName(z)}`); } }
    else if(e.shiftKey && MXP.last!=null){ const a = Math.min(MXP.last, l), z = Math.max(MXP.last, l); for(let n = a; n <= z; n++) if(mixCount(n)) MXP.sel.add(n); }
    else { MXP.sel.has(l) ? MXP.sel.delete(l) : MXP.sel.add(l); }
    MXP.last = l; }
  else if(act==='mxall') mixLessons().forEach(l => MXP.sel.add(l.n));
  else if(act==='mxnone'){ MXP.sel.clear(); MXP.anchor = null; }
  else if(act==='mxrange'){ MXP.rangeMode = !MXP.rangeMode; MXP.anchor = null; }
  else if(act==='mxft'){ const a = +$('#mxFrom').value, z = +$('#mxTo').value; for(let n = Math.min(a,z); n <= Math.max(a,z); n++) if(mixCount(n)) MXP.sel.add(n); toast(`已加入 ${lsName(Math.min(a,z))}～${lsName(Math.max(a,z))}`); }
  else if(act==='mxn') MXP.n = +b.dataset.n;
  else if(act==='mxlv') MXP.lv = MIX_LV[b.dataset.lv] ? b.dataset.lv : 'm';
  else if(act==='mxstart'){ const sel = [...MXP.sel].sort((a,b)=>a-b); if(!mixPool(sel).length){ toast('請先選課'); return; } saveMixPref(); mixStart(sel, MXP.n, true); return; }
  else if(act==='mxnext'){ stopAll(); if(MX.pos < MX.order.length-1){ MX.pos++; reveal = {}; drawMixRun(); window.scrollTo(0, 0); playLine(DLG.mx, MX.order[MX.pos]); } else { MX.done = true; drawMixRun(); window.scrollTo(0, 0); } return; }
  else if(act==='mxprev'){ stopAll(); if(MX.pos > 0){ MX.pos--; reveal = {}; drawMixRun(); window.scrollTo(0, 0); playLine(DLG.mx, MX.order[MX.pos]); } return; }
  else if(act==='mxagain'){ mixStart(MX.sel, mixPref().n, false, MX.lv); return; }
  saveMixPref(); drawMixPick();
}

/* quiz */
let Q = null;
function buildQuiz(scope){
  let items = [];
  if(scope==='review') items = [...new Set(Object.keys(S.review).concat(Object.keys(S.unf)))].map(k=>{ const [id,i]=k.split(':'); return [DLG[id], +i]; }).filter(x=>x[0]&&x[0].lines[x[1]]);
  else if(scope[0]==='L'){ const n = +scope.slice(1); (n===0 ? FLOW[0] : B.dialogues.filter(d=>d.l===n)).forEach(d=>d.lines.forEach((ln,i)=>items.push([d,i]))); }
  else { const d = DLG[scope]; if(d) d.lines.forEach((ln,i)=>items.push([d,i])); }
  items = items.filter(([d,i]) => { const ln=d.lines[i]; if(ln.scene) return false; if(d.tango) return !!(ln.ja||ln.kana); return ln.ja.length >= 4; });
  items = shuffle(items).slice(0, scope[0]==='L' ? 10 : 8);
  const pool = B.dialogues.flatMap(d => d.lines.map((ln,i)=>({d,i,ln}))).filter(p => !p.ln.scene);
  return items.map(([d,i], qi) => {
    const ln = d.lines[i]; const type = qi % 2 === 0 ? 'hear' : 'mean';
    const field = type==='hear' ? 'ja' : 'zh';
    const near = d.drill ? shuffle(d.lines.map((l2,i2)=>({d,i:i2,ln:l2})).filter(p => p.ln[field] !== ln[field])).concat(shuffle(Object.values(DRILL).filter(x=>x!==d && x.l===d.l).flatMap(x=>x.lines.map((l2,i2)=>({d:x,i:i2,ln:l2}))))) : shuffle(pool.filter(p => p.ln[field] !== ln[field] && Math.abs(p.d.l - d.l) <= 1));
    const far = shuffle(pool.filter(p => p.ln[field] !== ln[field]));
    const opts = []; const seen = new Set([ln[field]]);
    for(const p of near.concat(far)){ if(opts.length>=3) break; if(!seen.has(p.ln[field])){ seen.add(p.ln[field]); opts.push(p.ln[field]); } }
    return {d, i, type, answer: ln[field], options: shuffle(opts.concat([ln[field]]))};
  });
}
function viewQuiz(scope){
  const qs = buildQuiz(scope);
  let back = '#/', backName = '首頁', title = '聽力測驗';
  if(scope==='review'){ back='#/review'; backName='複習清單'; title='複習測驗'; renderSide('review'); }
  else if(scope[0]==='L'){ const n=+scope.slice(1); back=`#/l/${n}`; backName=lessonLabel(n); title=`${lessonLabel(n)} 聽力測驗`; renderSide(n); }
  else if(DLG[scope] && DLG[scope].drill){ const k=DLG[scope].drill; back=`#/g/${k}`; backName='同文型練習'; title=`${gLabel(k)} 小測驗`; renderSide(DLG[scope].l||1); }
  else if(DLG[scope] && DLG[scope].tango){ const n=DLG[scope].l; back=`#/t/${n}`; backName=`第${n}課單語`; title=`第${n}課單語測驗`; renderSide(n); }
  else if(DLG[scope]){ back=`#/d/${scope}`; backName=`對話 ${scope}`; title=`${DLG[scope].src?`第${DLG[scope].l}課${DLG[scope].src.label}`:'對話 '+scope}「${DLG[scope].title}」測驗`; renderSide(DLG[scope].l); }
  if(!qs.length){ $('#view').innerHTML = `<div class="crumb"><a href="${back}">‹ ${backName}</a></div><div class="card">沒有可以出題的句子。</div>`; return; }
  Q = {scope, qs, idx:0, score:0, back, backName, title};
  renderQ();
}
function renderQ(){
  const q = Q.qs[Q.idx]; current = null;
  $('#view').innerHTML = `
  <div class="crumb"><a href="${Q.back}">‹ ${esc(Q.backName)}</a></div>
  <h1>${patHTML(Q.title)}</h1>
  <div class="small mute">第 ${Q.idx+1} / ${Q.qs.length} 題・答對 ${Q.score}</div>
  <div class="bar"><i style="width:${Q.idx/Q.qs.length*100}%"></i></div>
  <div class="card" style="margin-top:10px">
    <div class="q">${q.type==='hear' ? '🎧 你聽到的是哪一句？' : '🎧 這句話是什麼意思？'}</div>
    <div class="row" style="margin-bottom:10px">
      <button class="btn" id="qPlay">🔊 再聽一次</button>
      ${speedSegHTML('qs')}
    </div>
    <div class="opts">${q.options.map((o,k)=>`<button class="opt ${q.type==='hear'?'jp':''}" data-k="${k}">${esc(o)}</button>`).join('')}</div>
    <div class="row" style="margin-top:10px"><button class="btn sm alt" id="qIdk">🙋 我不會</button></div>
    <div id="qFeedback"></div>
  </div>`;
  const d = q.d;
  const lineObj = {id:d.id};
  $('#qPlay').onclick = () => playLine(d, q.i);
  document.querySelectorAll('[data-qs]').forEach(b => b.onclick = () => { S.speed = +b.dataset.qs; save(); syncSpeedUI(); playLine(d, q.i); });
  document.querySelectorAll('.opt').forEach(b => b.onclick = () => answerQ(q.options[+b.dataset.k], b));
  $('#qIdk').onclick = () => answerQ(null, null);
  setTimeout(()=>playLine(d, q.i), 250);
}
function answerQ(choice, btn){
  const q = Q.qs[Q.idx]; if(q.answered) return; q.answered = true;
  const right = choice === q.answer;
  document.querySelectorAll('.opt').forEach(b => { b.disabled = true; if(q.options[+b.dataset.k]===q.answer) b.classList.add('right'); });
  if(btn && !right) btn.classList.add('wrong');
  $('#qIdk').disabled = true;
  if(right) Q.score++; else addReview(q.d, q.i, choice===null ? '我不會' : '答錯');
  const ln = q.d.lines[q.i];
  $('#qFeedback').innerHTML = `
    <div class="result ${right?'good':'bad'}">${right ? '⭕ 答對了！' : (choice===null ? '沒關係，來看出處 👇' : '❌ 答錯了，來看出處 👇')}</div>
    <div class="ja">${esc(ln.ja)}</div><div class="kana">${esc(ln.kana)}</div><div class="zh">${esc(ln.zh)}</div>
    ${right ? `<details><summary class="small">看出處</summary>${srcHTML(q.d,q.i)}</details>` : srcHTML(q.d, q.i)}
    ${!right?'<div class="small mute" style="margin-top:6px">已加入複習清單。</div>':''}
    <div class="row" style="margin-top:10px"><button class="btn" id="qNext">${Q.idx+1<Q.qs.length?'下一題 ›':'看結果'}</button></div>`;
  $('#qNext').onclick = () => { stopAll(); Q.idx++; if(Q.idx<Q.qs.length) renderQ(); else finishQ(); };
}
function finishQ(){
  const pct = Math.round(Q.score/Q.qs.length*100);
  if(DLG[Q.scope]){ S.quiz[Q.scope] = Math.max(S.quiz[Q.scope]||0, pct); S.done[Q.scope] = true; save(); }
  if(Q.scope[0]==='L'){ const n=+Q.scope.slice(1); B.dialogues.filter(d=>d.l===n).forEach(d=>{ if(S.quiz[d.id]==null) S.quiz[d.id]=pct; }); save(); }
  const nav = quizNavHTML(Q.scope);
  $('#view').innerHTML = `<div class="crumb"><a href="${Q.back}">‹ ${esc(Q.backName)}</a></div>
  <h1>${esc(Q.title)}：結果</h1>
  <div class="card"><div style="font-size:40px;font-weight:800;color:${pct>=80?'var(--ok)':'var(--alert)'}">${pct}%</div><div>答對 ${Q.score} / ${Q.qs.length} 題</div>
  ${nav?`<div class="qnav">${nav}</div>`:''}
  <div class="row" style="margin-top:12px"><button class="btn${nav?' alt':''}" id="again">再測一次</button><a class="btn alt" style="text-decoration:none" href="#/review">📝 複習清單（${revCount()}）</a><a class="btn ghost" style="text-decoration:none" href="${Q.back}">回到${esc(Q.backName)}</a></div></div>`;
  $('#again').onclick = () => viewQuiz(Q.scope);
}

/* ---------------- 🗣 開口練習（角色扮演） ----------------
   選一個角色 → 對方的句子照順序播放（文字先隱藏，可點開）→ 輪到你時停下來，只顯示場景／插圖／角色名稱「輪到你了，請開口說」
   💡 看提示（點了才顯示：說意圖，不翻譯）、🔁 再聽一次對方、🎙 錄音（可選）→「我講完了，看答案」：①原句 ②③另外兩種說法（課外）
   內容：rp.js（window.RP，點開才載入）；音檔 audio/<對話id>-r_<句號>_<0|1>.mp3（只在播放時下載） */
const RP_SKIPD = new Set(['8-T1','13-T3','14-T1','14-T2','17-T1']), RP_SKIPR = new Set(['みんな','ワン・アルン','リー・ラフル','田中・加藤']);
function rpRoles(d, idxs){ const seen = []; idxs.forEach(i => { const ln = d.lines[i]; if(ln.scene || RP_SKIPR.has(d.sp[ln.s].name) || seen.includes(ln.s)) return; seen.push(ln.s); }); return seen; }
function rpOK(d, idxs){ return !RP_SKIPD.has(d.id) && rpRoles(d, idxs).length >= 2; }
function rpBtn(id, g){ return `<button class="rpbtn" data-act="rp" data-d="${id}"${g!=null?` data-g="${g}"`:''} title="選一個角色，輪到你時開口說">🗣 開口練習</button>`; }
let RPS = null; // {d, idxs, role, pos, title, scene, rv:{}, phase, t0, timer, rec, recUrl, cue}
let rpLoading = null;
function loadRP(){ if(window.RP) return Promise.resolve(); if(rpLoading) return rpLoading;
  rpLoading = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'rp.js'; s.onload = res; s.onerror = () => { rpLoading = null; rej(); }; document.head.appendChild(s); }); return rpLoading; }
async function rpOpen(id, g){
  const d = DLG[id]; if(!d) return;
  const idxs = g!=null && d.groups ? d.groups.find(x => x.si===+g).idx : d.lines.map((_, i) => i);
  const sg = g!=null && d.groups ? d.groups.find(x => x.si===+g) : null;
  try{ await loadRP(); }catch(e){ toast('需要網路才能第一次載入開口練習'); return; }
  stopAll();
  RPS = {d, idxs, role:null, pos:0, rv:{}, phase:'pick', title: sg ? `💬 情境${sg.si+1}　${sg.t}` : `${d.src ? `第${d.l}課 ${d.src.label}` : `實用會話 ${d.id}`}「${d.title}」`,
    scene: sg ? sg.t : d.scene, ref: d.situ ? `場合使用（課外）・依第${d.l}課 ${d.src.label}（課本 p.${d.src.page}）` : d.src ? `第${d.l}課 ${d.src.label}・課本 p.${d.src.page}` : `實用會話 ${d.id}（依第${d.l}課文型自編）`};
  let el = document.getElementById('rpbox');
  if(!el){ el = document.createElement('div'); el.id = 'rpbox'; el.className = 'rpbox'; el.setAttribute('role','dialog'); el.setAttribute('aria-modal','true'); el.setAttribute('aria-label','開口練習'); document.body.appendChild(el); }
  document.body.style.overflow = 'hidden';
  try{ history.pushState({rp:1}, ''); RPS.pushed = true; }catch(e){}
  rpDraw();
}
function rpClose(silent){
  if(!RPS) return; const s = RPS; rpStopRec(); clearInterval(s.timer); RPS = null; stopAll();
  const el = document.getElementById('rpbox'); if(el) el.remove(); document.body.style.overflow = '';
  if(s.recUrl) URL.revokeObjectURL(s.recUrl);
  if(!silent && s.pushed && history.state && history.state.rp) history.back();
}
window.addEventListener('popstate', () => { if(RPS){ RPS.pushed = false; rpClose(true); } });
window.addEventListener('hashchange', () => rpClose(true));
const rpName = (d, s) => d.sp[s].name;
const rpMine = ln => !ln.scene && RPS && ln.s === RPS.role;
function rpIll(){ const s = RPS, d = s.d; if(d.situ) return ''; const L = illList(d); if(!L.length) return '';
  const i = s.idxs[s.pos]; let j = L.findIndex(e => e[4] && i >= e[4][0] && i <= e[4][1]); if(j < 0) j = L.findIndex(e => !e[4]); if(j < 0) j = 0;
  const [f,w,h,p] = L[j]; return `<figure class="rpill"><img src="pages/ill2/${f}" width="${w}" height="${h}" alt="課本插圖 p.${p}"><figcaption>插圖 p.${p}</figcaption></figure>`; }
function rpRowHTML(i){ const s = RPS, d = s.d, ln = d.lines[i], k = 'rp'+i;
  if(ln.scene) return `<div class="rprow rpscene"><span class="stag">場景</span>${esc(ln.ja)}<span class="zh">${esc(ln.zh)}</span></div>`;
  const mine = rpMine(ln), lv = mine ? 2 : (s.rv[k]||0);
  const body = lv>=1 ? `<div class="ja">${jaHTML(ln)}</div>${S.showKana?`<div class="kana">${esc(ln.kana)}</div>`:''}${lv>=2?`<div class="zh">${esc(ln.zh)}</div>`:''}` : maskHTML(ln.ja);
  const srcKey = d.id+':'+i;
  return `<div class="rprow${mine?' me':''}${JW_PICK===srcKey?' jw-pick':''}" data-key="${srcKey}"><div class="rpwho" style="color:${spkColor(d, ln.s)}">${esc(rpName(d, ln.s))}${mine?'<span class="rpyou">你</span>':''}</div>
    <div class="rptext${lv?'':' masked'}"${mine?'':` data-act="rprv" data-k="${k}" role="button" tabindex="0" aria-label="${lv>=2?'再點一次隱藏':lv?'顯示中文':'顯示日文'}"`}>${body}</div>
    ${mine?'':`<button class="ibtn s" data-act="rpplay" data-i="${i}" aria-label="再聽一次" title="再聽一次">🔊</button>`}${jwPickBtn(srcKey, lv>=1)}${jwHintHTML(srcKey)}</div>`; }
function rpDraw(){
  const s = RPS; if(!s) return; const el = document.getElementById('rpbox'); const d = s.d;
  const head = `<div class="rphead"><div><div class="rptitle">🗣 開口練習（角色扮演）</div><div class="small mute">${esc(s.title)}</div></div><button class="ibtn" data-act="rpclose" aria-label="關閉">✕</button></div>`;
  if(s.phase==='pick'){
    const roles = rpRoles(d, s.idxs);
    el.innerHTML = `<div class="rpwrap">${head}
      <div class="rpcard"><div class="rpscn">🎬 ${esc(s.scene)}</div>
      <div class="rpq">你要扮演誰？</div>
      <div class="rpchips">${roles.map(r => `<button class="rpchip" data-act="rprole" data-r="${esc(r)}" style="border-color:${spkColor(d, r)};color:${spkColor(d, r)}">${esc(rpName(d, r))}<span class="small mute">（${s.idxs.filter(i => d.lines[i].s===r).length} 句）</span></button>`).join('')}</div>
      <div class="small mute" style="margin-top:10px">對方的句子會自動播放；輪到你時會停下來。不會先給你中文或日文——想一想這個場合你會怎麼說，開口說出來，再看答案（3 種說法）。</div>
      <div class="row" style="margin-top:10px">${speedSegHTML()}</div></div></div>`;
    return;
  }
  const shown = s.idxs.slice(0, s.pos).concat(s.phase==='done' ? [] : []);
  const cur = s.idxs[s.pos], ln = cur!=null ? d.lines[cur] : null;
  let card = '';
  if(s.phase==='turn' || s.phase==='ans'){
    const R = ((window.RP||{})[d.id]||{})[cur] || ['（這句沒有提示）', []];
    const lastOther = [...s.idxs.slice(0, s.pos)].reverse().find(i => !d.lines[i].scene && d.lines[i].s !== s.role);
    if(s.phase==='turn'){
      card = `<div class="rpcard rpturn">
        ${rpIll()}
        <div class="rpscn">🎬 ${esc(s.scene)}</div>
        <div class="rpme"><span class="rpwho" style="color:${spkColor(d, ln.s)}">${esc(rpName(d, ln.s))}</span><span class="rpyou">你</span></div>
        <div class="rpsay">輪到你了，請開口說 🗣</div>
        <div class="rptimer small mute" id="rpTimer">⏱ 0 秒</div>
        <div class="rpcue${s.cue?' open':''}">${s.cue ? `💡 ${esc(R[0])}` : `<button class="btn sm ghost" data-act="rpcue">💡 看提示</button>`}</div>
        <div class="row rpacts">
          ${lastOther!=null?`<button class="btn sm ghost" data-act="rpagain" data-i="${lastOther}">🔁 再聽一次對方</button>`:''}
          ${CAN_REC?`<button class="btn sm ghost${s.rec?' on':''}" data-act="rprec">${s.rec?'⏹ 停止錄音':s.recUrl?'🎙 重錄':'🎙 錄音（可選）'}</button>`:''}
          <button class="btn" data-act="rpans">我講完了，看答案</button>
        </div></div>`;
    } else {
      const lab = d.situ ? '情境原句' : d.src ? '課本原句' : '會話原句';
      const one = (n, badge, cls, ja, kana, zh, play) => `<div class="rpopt"><div class="rpn">${n}</div><div class="rpbody"><span class="rptag ${cls}">${badge}</span><div class="ja">${esc(ja)}</div>${S.showKana?`<div class="kana">${esc(kana)}</div>`:''}<div class="zh">${esc(zh)}</div></div><button class="ibtn s" ${play} aria-label="播放" title="播放">🔊</button></div>`;
      card = `<div class="rpcard rpanswer">
        <div class="rpme"><span class="rpwho" style="color:${spkColor(d, ln.s)}">${esc(rpName(d, ln.s))}</span><span class="rpyou">你</span><span class="small mute">可以這樣說：</span></div>
        <div class="rpcue open small">💡 ${esc(R[0])}</div>
        ${one('①', lab, 'txt', ln.ja, ln.kana, ln.zh, `data-act="rpplay" data-i="${cur}"`)}
        ${R[1].map((a, j) => one(j?'③':'②', '課外（非課本原文）', 'xtra', a[0], a[1], a[2], `data-act="rpalt" data-i="${cur}" data-a="${j}"`)).join('')}
        <div class="small mute rpref">① 出處：${esc(s.ref)}・${esc(lineNo(d, cur).lab)}　②③ 為本 App 自編的自然說法（第1～18課程度）</div>
        <div class="row rpacts">${s.recUrl?`<button class="btn sm ghost" data-act="rpmine">▶ 聽我的錄音</button><button class="btn sm ghost" data-act="rpcmp">🔁 原句＋我的錄音</button>`:''}
          <button class="btn" data-act="rpnext">繼續 ▶</button></div></div>`;
    }
  } else if(s.phase==='done'){
    card = `<div class="rpcard"><div class="rpsay">🎉 練習完成！</div><div class="small mute">你扮演「${esc(rpName(d, s.role))}」說了 ${s.idxs.filter(i => d.lines[i].s===s.role).length} 句。換個角色再練一次，就能從另一邊聽、另一邊說。</div>
      <div class="row rpacts"><button class="btn" data-act="rprestart">再練一次</button><button class="btn ghost" data-act="rppick">換角色</button><button class="btn ghost" data-act="rpclose">結束</button></div></div>`;
  } else if(s.phase==='play'){
    card = `<div class="rpcard rpplaying"><div class="small mute">🔊 對方說話中…（文字先隱藏，可點一下顯示）</div><button class="btn sm ghost" data-act="rpskip">跳過 ⏭</button></div>`;
  }
  el.innerHTML = `<div class="rpwrap">${head}
    <div class="rpscript">${shown.map(rpRowHTML).join('')}</div>${card}</div>`;
  if(s.phase==='turn') rpTick();
  const tgt = el.querySelector('.rpcard'); if(tgt) tgt.scrollIntoView({block:'nearest'});
}
function rpTick(){ const s = RPS; clearInterval(s.timer); const f = () => { const t = document.getElementById('rpTimer'); if(!t || !RPS || RPS.phase!=='turn'){ clearInterval(s.timer); return; } t.textContent = `⏱ ${Math.floor((Date.now()-s.t0)/1000)} 秒`; }; f(); s.timer = setInterval(f, 1000); }
function rpSrc(u){ return `${u}${spdSlow()?'_s':''}.mp3`; }
async function rpPlayUrl(base, token){ try{ await playMP3(rpSrc(base), token); return true; }catch(e){ return false; } }
async function rpRun(){
  const s = RPS; if(!s) return; stopAll(); const token = playToken; const d = s.d;
  while(RPS===s && s.pos < s.idxs.length){
    const i = s.idxs[s.pos], ln = d.lines[i];
    if(rpMine(ln)){ s.phase = 'turn'; s.t0 = Date.now(); s.cue = false; rpDraw(); return; }
    if(ln.scene){ s.pos++; continue; }
    s.phase = 'play'; rpDraw();
    const ok = await rpPlayUrl(`audio/${d.id}_${i}`, token);
    if(token!==playToken || RPS!==s) return;
    if(!ok){ await speakTTS(ln.say||ln.ja, token); if(token!==playToken || RPS!==s) return; }
    s.pos++; await wait(450); if(token!==playToken || RPS!==s) return;
  }
  if(RPS===s){ s.phase = 'done'; rpDraw(); }
}
/* 🎙 錄音（可選）：只存在這個畫面，關掉就清除，不上傳 */
const CAN_REC = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
let rpRecorder = null;
function rpMime(){ if(!window.MediaRecorder || !MediaRecorder.isTypeSupported) return ''; for(const m of ['audio/mp4','audio/webm;codecs=opus','audio/webm','audio/ogg;codecs=opus']) if(MediaRecorder.isTypeSupported(m)) return m; return ''; }
function rpStopRec(){ if(rpRecorder && rpRecorder.state==='recording') try{ rpRecorder.stop(); }catch(e){} }
async function rpToggleRec(){
  const s = RPS; if(!s) return;
  if(rpRecorder && rpRecorder.state==='recording'){ rpRecorder.stop(); return; }
  stopAll(); let stream;
  try{ stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true, noiseSuppression:true, autoGainControl:true}}); }
  catch(e){ toast(e && e.name==='NotAllowedError' ? '麥克風權限被拒，請到設定允許' : '無法使用麥克風'); return; }
  const mime = rpMime(), chunks = [];
  try{ rpRecorder = mime ? new MediaRecorder(stream, {mimeType:mime}) : new MediaRecorder(stream); }catch(e){ rpRecorder = new MediaRecorder(stream); }
  const r = rpRecorder; let tm = null;
  r.ondataavailable = e => { if(e.data && e.data.size) chunks.push(e.data); };
  r.onstop = () => { clearTimeout(tm); stream.getTracks().forEach(t => t.stop()); if(rpRecorder===r) rpRecorder = null;
    if(RPS!==s) return; if(s.recUrl) URL.revokeObjectURL(s.recUrl); s.recUrl = URL.createObjectURL(new Blob(chunks, {type: r.mimeType || mime || 'audio/mp4'})); s.rec = false; rpDraw(); };
  r.start(); s.rec = true; rpDraw(); tm = setTimeout(() => { if(r.state==='recording') r.stop(); }, 20000);
}
function rpPlayBlob(url){ return new Promise(res => { stopAll(); const a = new Audio(url); a.onended = a.onerror = () => res(); const p = a.play(); if(p && p.catch) p.catch(() => res()); }); }
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act^="rp"]'); if(!b) return; const act = b.dataset.act;
  if(act==='rp'){ e.preventDefault(); rpOpen(b.dataset.d, b.dataset.g); return; }
  const s = RPS; if(!s) return; const d = s.d;
  if(act==='rpclose') rpClose();
  else if(act==='rprole'){ s.role = b.dataset.r; s.pos = 0; s.rv = {}; rpRun(); }
  else if(act==='rppick'){ stopAll(); s.phase = 'pick'; rpDraw(); }
  else if(act==='rprestart'){ s.pos = 0; s.rv = {}; rpRun(); }
  else if(act==='rprv'){ const k = b.dataset.k; s.rv[k] = ((s.rv[k]||0)+1) % 3; const y = b.closest('.rpwrap').parentElement.scrollTop; rpDraw(); document.getElementById('rpbox').scrollTop = y; }
  else if(act==='rpplay' || act==='rpagain'){ stopAll(); const t = playToken; await rpPlayUrl(`audio/${d.id}_${b.dataset.i}`, t); }
  else if(act==='rpalt'){ stopAll(); const t = playToken; await rpPlayUrl(`audio/${d.id}-r_${b.dataset.i}_${b.dataset.a}`, t); }
  else if(act==='rpcue'){ s.cue = true; const c = b.closest('.rpcue'); const R = ((window.RP||{})[d.id]||{})[s.idxs[s.pos]]; c.classList.add('open'); c.textContent = '💡 ' + (R ? R[0] : ''); }
  else if(act==='rprec') rpToggleRec();
  else if(act==='rpans'){ rpStopRec(); clearInterval(s.timer); stopAll(); s.phase = 'ans'; rpDraw(); }
  else if(act==='rpmine'){ if(s.recUrl) rpPlayBlob(s.recUrl); }
  else if(act==='rpcmp'){ stopAll(); const t = playToken; await rpPlayUrl(`audio/${d.id}_${s.idxs[s.pos]}`, t); if(t!==playToken || !s.recUrl) return; await wait(350); rpPlayBlob(s.recUrl); }
  else if(act==='rpnext'){ if(s.recUrl){ URL.revokeObjectURL(s.recUrl); s.recUrl = null; } s.pos++; rpRun(); }
  else if(act==='rpskip'){ stopAll(); s.pos++; rpRun(); }
});
document.addEventListener('keydown', e => { if(RPS && e.key==='Escape') rpClose(); });

/* ---------------- 複製文字（v3.49） ----------------
   顯示出來的日文／假名／中文可以選取、長按複製；選字（拖曳、長按）時不會切換顯示或播放。
   顯示後的句子多一個小小的 📋：複製「日文（不含振り仮名）＋假名＋已顯示的中文」。還沒顯示的句子沒有文字，也沒有 📋。 */
const CPY_SEL = '[data-act="rv"]:not(button):not(.masked),[data-act="vfrv"]:not(.masked),[data-act="vfexrv"]:not(.masked),[data-act="rprv"]:not(.masked),[data-sact="rv"],.dtext,.bmrev';
const CPY_GUARD = '[data-act="rv"]:not(button),[data-act="vfrv"],[data-act="vfexrv"],[data-act="rprv"],[data-sact="rv"],.lrv';
function cpyClean(el){ const c = el.cloneNode(true); c.querySelectorAll('rt,rp,.cpyb,.sr,.mask,.swho,.mypos,.stag,.jwtag').forEach(x => x.remove()); return c.textContent.replace(/\s+/g, ' ').trim(); }
function cpyText(box){
  const out = []; ['.ja', '.kana', '.zh'].forEach(q => { const el = box.querySelector(q); if(el){ const t = cpyClean(el); if(t && !out.includes(t)) out.push(t); } });
  return out.join('\n');
}
function cpyDecorate(root){
  (root || document).querySelectorAll(CPY_SEL).forEach(box => {
    if(box.querySelector(':scope > .cpyb, :scope > * > .cpyb') || !box.querySelector('.ja')) return;
    const parts = box.querySelectorAll('.ja,.kana,.zh'); const last = parts[parts.length - 1]; if(!last) return;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'cpyb'; b.dataset.cpy = '1';
    b.setAttribute('aria-label', '複製這句（日文、假名、中文）'); b.title = '複製這句'; b.textContent = '📋';
    last.appendChild(b);
  });
}
async function cpyWrite(t){
  try{ if(navigator.clipboard && window.isSecureContext){ await navigator.clipboard.writeText(t); return true; } }catch(e){}
  const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0';
  document.body.appendChild(ta); ta.select(); let ok = false; try{ ok = document.execCommand('copy'); }catch(e){} ta.remove(); return ok;
}
let cpyDown = null;
window.addEventListener('pointerdown', e => { cpyDown = {t: Date.now(), x: e.clientX, y: e.clientY}; }, true);
window.addEventListener('click', async e => {
  const cb = e.target.closest && e.target.closest('.cpyb');
  if(cb){ e.preventDefault(); e.stopImmediatePropagation();
    const box = cb.closest(CPY_SEL.replace(/:not\(\.masked\)/g, '')) || cb.parentElement.parentElement;
    const ok = await cpyWrite(cpyText(box));
    cb.textContent = ok ? '✓ 已複製' : '✕ 無法複製'; cb.classList.add('done'); clearTimeout(cb._t); cb._t = setTimeout(() => { cb.textContent = '📋'; cb.classList.remove('done'); }, 1500);
    return; }
  const g = e.target.closest && e.target.closest(CPY_GUARD); if(!g || e.target.closest('button,a,input,label,select')) return;
  const sel = window.getSelection && window.getSelection();
  const selecting = sel && !sel.isCollapsed && sel.toString().trim() && (g.contains(sel.anchorNode) || g.contains(sel.focusNode));
  const d = cpyDown, longp = d && (Date.now() - d.t > 600 || Math.abs(e.clientX - d.x) > 10 || Math.abs(e.clientY - d.y) > 10);
  if(selecting || longp || e.detail > 1){ e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
// 複製選取的文字時，振り仮名（rt）不要重複出現
document.addEventListener('copy', e => {
  const sel = window.getSelection(); if(!sel || sel.isCollapsed || !sel.rangeCount) return;
  const frag = document.createElement('div'); for(let i = 0; i < sel.rangeCount; i++) frag.appendChild(sel.getRangeAt(i).cloneContents());
  if(!frag.querySelector('rt,rp,.cpyb,.sr,.mask,.vfexh,.jwtag')) return;
  frag.querySelectorAll('rt,rp,.cpyb,.sr,.mask,.vfexh,.jwtag').forEach(x => x.remove());
  frag.style.cssText = 'position:fixed;left:-9999px;top:0;white-space:pre-wrap'; document.body.appendChild(frag);
  const t = (frag.innerText || frag.textContent).replace(/\n{2,}/g, '\n').trim(); frag.remove();
  if(e.clipboardData){ e.clipboardData.setData('text/plain', t); e.preventDefault(); }
});
new MutationObserver(ms => { if(ms.some(m => m.addedNodes.length)) cpyDecorate(); }).observe(document.body, {childList: true, subtree: true});
document.addEventListener('DOMContentLoaded', () => cpyDecorate());

/* 點句子裡的單字：要先按「＋字」進入該句的選字模式，單純輕點才打開小卡片。
   沒有先按「＋字」時，點字和點句子一樣（顯示／隱藏），不會加入單語，也不會勾「複習」。選字、拖曳、長按不會開卡片。 */
window.addEventListener('click', e => {
  if(e.target.closest && e.target.closest('.jwbox, .cpyb, form.myform, a, input, label, select, textarea, button:not(.jw)')) return;
  const jw = e.target.closest && e.target.closest('.jw');
  if(!jw) return;
  /* 點在字上：沒有先按「＋字」就什麼都不做（也不收合句子、不勾複習）。 */
  e.preventDefault(); e.stopImmediatePropagation();
  const key = jwSrcKey(jw);
  if(!JW_PICK || JW_PICK !== key) return;
  jwOpen(jw);
}, true);
document.addEventListener('keydown', e => {
  if((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('jw')){
    const key = jwSrcKey(e.target);
    if(!JW_PICK || JW_PICK !== key) return;
    e.preventDefault(); e.stopPropagation(); jwOpen(e.target);
  }
});

/* ---------------- global clicks ---------------- */
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if(!b) return;
  const act = b.dataset.act;
  if(/^mx/.test(act) && act!=='mx'){ mixAct(act, b, e); return; }
  if(act==='jwpick'){ e.preventDefault(); e.stopPropagation(); jwTogglePick(b.dataset.k); return; }
  if(act==='jwsadd'||act==='jwscancel'||act==='jwssrc'){ e.preventDefault(); e.stopPropagation(); if(act==='jwscancel') jwEndPick(); else { const box = b.closest('.jwbox'); if(box && box._jw){ myAddWord(box._jw.info, box._jw.key); jwEndPick(); } } return; }
  if(act==='jwgo'){ e.preventDefault(); e.stopPropagation(); jwGoMine(b.dataset.id); return; }
  if(/^my(add|edit|cancel|del|tts|export|star|rm|srm|go|delok|delno|sort|filter|mode|next|prev|swap|group|gpr|tag)$/.test(act)){ e.preventDefault(); e.stopPropagation(); myAct(act, b); return; }
  if(/^bm(|upd|del|cancel|rv|go)$/.test(act)){ e.preventDefault(); e.stopPropagation(); bmAct(act, b); return; }
  if(act==='play'){ playLine(DLG[b.dataset.d], +b.dataset.i); }
  else if(act==='vfrv'){ const k = b.dataset.k; if(vfReveal[k]) delete vfReveal[k]; else vfReveal[k] = 1; vfRerender(k.split(':')[0]); }
  else if(act==='vfexrv'){ const k = b.dataset.k; vfExR[k] = ((vfExR[k]||0) + 1) % 3; if(!vfExR[k]) delete vfExR[k]; vfRerender(k.split(':')[0].replace(/^vfx/, 'vf')); }
  else if(act==='vfhow'){ const k = b.dataset.k; if(vfHow[k]) delete vfHow[k]; else vfHow[k] = 1; vfRerender(k.split(':')[0]); }
  else if(act==='vfshow'){ const j = b.dataset.j; vfSetAll(j, !DLG[j].lines.every((_, k) => vfReveal[j+':'+k])); }
  else if(act==='vfall'){ const j = b.dataset.j, d = DLG[j]; if(curPlaying && curPlaying.startsWith(j+':')){ stopAll(); setPlaying(null); } else playSeq(d, vfOrder(d), 600); }
  else if(act==='rep'){ playSeq(DLG[b.dataset.d], [+b.dataset.i], 900, 3); toast('重複 3 次'); }
  else if(act==='rv'){ if(e.target.closest('.bmbtn,.bmask,.texbmb,.jwbox,.cpyb')) return; if(JW_PICK && e.target.closest('.jw') && jwSrcKey(e.target.closest('.jw'))===JW_PICK) return; const k = b.dataset.k; reveal[k] = ((reveal[k]||0)+1) % 3; if(!(reveal[k]||0) && JW_PICK===k) JW_PICK = ''; const [id,i] = k.split(':'); rerenderLine(DLG[id], +i, current&&current.type==='review'?{review:true,showId:true}:{}); }
  else if(act==='idk'){
    const d = DLG[b.dataset.d], i = +b.dataset.i, k = d.id+':'+i;
    const sb = document.getElementById('src-'+k.replace(':','_'));
    if(sb && sb.innerHTML.trim()){ closeSrc(k); return; }   // 2nd 🙋 closes the panel
    reveal[k] = 2; addReview(d, i, '我不會'); if(d.mix && MX) MX.idk.add(i);
    rerenderLine(d, i, current&&current.type==='review'?{review:true,showId:true}:{});
    openSrc(d, i);
    toast('已加入複習清單');
  }
  else if(act==='bshow'){ e.preventDefault(); blockShow(b); }
  else if(act==='srcclose'){ closeSrc(b.dataset.k, b.classList.contains('bot')); }
  else if(act==='drv'){ const el = b.closest('.dline'); const lv = (+el.dataset.lv + 1) % 3; el.dataset.lv = lv; el.querySelector('.dtext').innerHTML = drillTextHTML(DLG[el.dataset.d], +el.dataset.i, lv); jwPaintMine(); }
  else if(act==='dall'){ const d = DLG[b.dataset.d]; if(curPlaying && curPlaying.startsWith(d.id+':')){ stopAll(); return; } const idxs = (d.split && d.groups) ? d.groups.flatMap(g=>g.idx) : d.lines.map((_,i)=>i); playSeq(d, idxs); }
  else if(act==='spd'){ S.speed = +b.dataset.sp; save(); syncSpeedUI(); }
  else if(act==='ill'){ openIll(b.dataset.d, +b.dataset.j); }
  else if(act==='bookpg'){ const d = DLG[b.dataset.d]; if(d) openBook(d); }
  else if(act==='blkpg'){ const d = DLG[b.dataset.d]; if(d){ const id = d.id+':'+b.dataset.i; if(innerWidth < SIDE_MIN || b.classList.contains('blkinl-x')) toggleBlkInline(d, +b.dataset.i); else if(PM && PM.mode==='side' && PM.id===id) closePageModal(); else openBlk(d, +b.dataset.i); } }
  else if(act==='pgcache'){ b.dataset.l==='b' ? cacheLessonPages('b', +b.dataset.a, +b.dataset.b) : cacheLessonPages(+b.dataset.l); }
  else if(act==='tangopg'){ toggleTangoPage(+b.dataset.n, +b.dataset.pg); }
  else if(act==='texall'){ const box = b.closest('.tlist') || document; const dts = [...box.querySelectorAll('details.tex')]; const open = dts.some(d => !d.open); dts.forEach(d => { d.open = open; const c = d.closest('.tcard'); if(c) syncTexChev(c); }); syncTexAllBtn(); }
  else if(act==='timgsz'){ e.preventDefault(); setTangoImgSize(b.dataset.sz); }
  else if(act==='tangoimg'){ e.preventDefault(); const k = b.dataset.k; if(!k) return; tangoImgOpen[k] = !tangoImgOpen[k]; const on = !!tangoImgOpen[k]; const box = document.getElementById('timg-'+k.replace(':','_')); if(box) box.classList.toggle('open', on); document.querySelectorAll(`.timg[data-k="${k}"]`).forEach(x => { x.classList.toggle('on', on); x.setAttribute('aria-expanded', on?'true':'false'); }); if(on && box){ const r = box.getBoundingClientRect(); if(r.bottom > innerHeight) box.scrollIntoView({block:'nearest', behavior:'smooth'}); } }
  else if(act==='texone'){ e.preventDefault(); const card = b.closest('.tcard'); const dt = card && card.querySelector('details.tex'); if(dt){ dt.open = !dt.open; syncTexChev(card); syncTexAllBtn(); } }
  else if(act==='playhelp'){ e.preventDefault(); toast(b.dataset.tip || b.title || '說明'); }
  else if(act==='got'){ if(window.SyncMerge) SyncMerge.tomb(S,'review',b.dataset.k); delete S.review[b.dataset.k]; save(); toast('太棒了！已從複習清單移除'); viewReview(); }
});
$('#speedBtn').onclick = () => { const i = Math.max(0, SPEEDS.findIndex(sp => spdEq(S.speed, sp))); S.speed = SPEEDS[(i + 1) % SPEEDS.length]; save(); toast('播放速度 ' + spdLabel(S.speed)); syncSpeedUI(); };
$('#settingsBtn').onclick = openSettings;
$('#sheet').addEventListener('click', e => { if(e.target.id==='sheet') closeSheet(); });
document.addEventListener('change', e => {
  const posSel = e.target.closest && e.target.closest('form.myform select[name="pos"]');
  if(posSel){
    const row = posSel.form && posSel.form.querySelector('.mytagrow[data-dim="pos"]');
    if(row) row.querySelectorAll('.mytag').forEach(x => { const on = x.dataset.v === posSel.value; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    return;
  }
  const cb = e.target.closest && e.target.closest('input[data-uf]'); if(!cb) return;
  const k = cb.dataset.uf;
  if(cb.checked) S.unf[k] = Date.now(); else { if(window.SyncMerge) SyncMerge.tomb(S,'unf',k); delete S.unf[k]; }
  save();
  document.querySelectorAll(`.line[data-key="${k}"]`).forEach(el => { el.classList.toggle('unf', cb.checked); if(el.classList.contains('exrow')) syncTexRev(el.closest('.tcard')); });
  const sl = document.querySelector('#side a[href="#/review"]'); if(sl) sl.textContent = `📝 複習清單（${revCount()}）`;
  toast(cb.checked ? '已加入複習清單（還不熟悉）。要存到「我的單語」請按 ☆' : '已從複習清單取消');
  if(current && current.type==='review' && !cb.checked){ const y = scrollY; viewReview(); window.scrollTo(0, y); }
});
document.addEventListener('keydown', e => { if((e.key==='Enter' || e.key===' ') && e.target.matches && e.target.matches('[role="button"][data-act]')){ e.preventDefault(); e.target.click(); } });
function closeSheet(){ $('#sheet').classList.add('hidden'); }
// 離線音檔：清單 = App 實際用到的全部音檔（本文、逐句、文型、實用會話、場合使用、開口練習另外說法、單字；各有 1.0x 與 0.8x）
const AUDIO_CACHE = 'nh-audio-v9';   // 與 sw.js 的 AUDIO 相同
async function audioList(){
  try{ await loadRP(); }catch(e){}
  const L = [], add = b => L.push(b + '.mp3', b + '_s.mp3');
  B.dialogues.concat(Object.values(SPLITD), Object.values(DRILL), Object.values(SITUD)).forEach(d => d.lines.forEach((_, i) => add(`audio/${d.id}_${i}`)));
  Object.keys(B.vocab).forEach((_, n) => add(`audio/w_${n}`));
  Object.keys(B.tango || {}).forEach(n => { const T = B.tango[n]; (T.lines||[]).forEach((_, i) => add(`audio/t${n}_${i}`)); });
  Object.entries(B.tangoEx || {}).forEach(([n, items]) => (items||[]).forEach((x, i) => add((x && x.au) || `audio/t${n}e_${i}`)));
  (B.mix || []).forEach((_, i) => add(`audio/mx_${i}`));
  (B.vf || []).forEach((v, j) => v.f.forEach((_, k) => add(`audio/vf${j}_${k}`)));
  Object.entries(B.vfx || {}).forEach(([j, m]) => Object.keys(m).forEach(k => add(`audio/vfx${j}_${k}`)));   // v3.51 🗣 造句
  YT_LIST().forEach(v => (v.items||[]).forEach((it, i) => (it.px||[]).forEach((_, k) => add(`audio/ytx_${v.id}_${i}_${k}`))));
  ((B.youtube && B.youtube.vf) || []).forEach((v, n) => (v.f||[]).forEach((_, k) => add(`audio/ytvf${n}_${k}`)));
  YT_LIST().slice(0, 1).forEach(v => ((B.youtube && B.youtube.vw) || []).forEach((w, n) => { for(let k = 0; k <= (w.ex||[]).length; k++) add(`audio/ytw_${v.id}_${n}_${k}`); }));   // v3.71 YouTube 單語
  YT_LIST().forEach(v => (v.items||[]).forEach((_, i) => { const D = DLG[`ytf_${v.id}_${i}`]; if(D) D.lines.forEach((_, k) => add(`audio/ytf_${v.id}_${i}_${k}`)); }));   // v3.66 完整說法例句   // v3.64 YouTube 單字變化表   // v3.63 YouTube 聽力造句
  myAudioIds().forEach(add);   // 我的單語：已配好的自然語音（mine.js）
  Object.entries(window.RP || {}).forEach(([did, m]) => Object.entries(m).forEach(([i, v]) => v[1].forEach((_, a) => add(`audio/${did}-r_${i}_${a}`))));
  return [...new Set(L)];
}
// 課本圖片：整頁 pages/pNNN.webp（272 頁）＋各段截圖 pages/sec/*.webp（插圖 pages/ill2 跟著 App 外殼一起存）
const PAGES_CACHE = 'nh-pages-v1';   // 與 sw.js 的 PAGES 相同
function imageList(){ const L = []; for(let p = BOOKL.pages[0]; p <= BOOKL.pages[1]; p++) L.push(pageSrc(p));
  Object.values(window.SEC || {}).forEach(es => es.forEach(e => L.push('pages/sec/' + e[0])));
  Object.values(window.BLK || {}).forEach(bs => bs.forEach(b => b[1].forEach(e => L.push('pages/' + e[0]))));
  Object.entries(B.tango || {}).forEach(([n, T]) => { (T.pages||[]).forEach(pg => L.push(`pages/tango/${n}-p${pg}.webp`)); if(!T.noImg) (T.lines||[]).forEach((ln,i) => { if(ln.kind!=='expr') L.push(`pages/tango/img/${n}-${i}.webp`); }); }); return [...new Set(L)]; }
const relKey = (u, re) => { try{ const m = new URL(u, location.href).pathname.match(re); return m ? m[1] : null; }catch(e){ return null; } };
const OFF = {
  audio: {name: AUDIO_CACHE, list: audioList, re: /\/(audio\/[^/]+\.mp3)$/, old: /^nh-audio-/},
  img:   {name: PAGES_CACHE, list: async () => imageList(), re: /\/(pages\/(?:p\d+|(?:sec|blk)\/[^/]+|tango\/(?:img\/)?[^/]+)\.webp)$/, old: /^nh-pages-/},
};
// 只算清單內的；prune 時順便清掉舊版快取、清單外的舊檔、重複的（不同網址寫法）
async function offScan(kind, prune){
  const o = OFF[kind], list = await o.list(), want = new Set(list), have = new Set(); let bytes = 0;
  if(prune) for(const k of await caches.keys()) if(o.old.test(k) && k !== o.name) await caches.delete(k);
  const c = await caches.open(o.name);
  for(const req of await c.keys()){
    const key = relKey(req.url, o.re);
    if(!key || !want.has(key) || have.has(key)){ if(prune) await c.delete(req); continue; }
    have.add(key);
    if(prune){ const r = await c.match(req); const n = r && +r.headers.get('content-length'); if(n) bytes += n; }
  }
  return {list, have, bytes};
}
const MB = n => (n / 1048576).toFixed(n >= 104857600 ? 0 : 1) + ' MB';
const offLine = (lab, r) => `${r.have.size >= r.list.length ? '✓ ' : ''}${lab}：${r.have.size} / ${r.list.length}${r.bytes ? `（${MB(r.bytes)}）` : ''}`;
async function cacheStatus(){
  if(!('caches' in window)) return '此瀏覽器不支援離線快取';
  try{ const a = await offScan('audio', true), g = await offScan('img', true);
    return `${offLine('🔊 音檔', a)}<br>${offLine('📖 課本圖片', g)}`; }
  catch(e){ return '無法讀取快取狀態'; }
}
async function downloadAllOffline(btn, info){
  if(!('caches' in window)) return toast('此瀏覽器不支援離線');
  btn.disabled = true; info.textContent = '準備中…';
  try{ if(navigator.storage && navigator.storage.persist) await navigator.storage.persist(); }catch(e){}
  const R = {audio: await offScan('audio', true), img: await offScan('img', true)}, st = {};
  const show = () => { info.innerHTML = Object.entries({audio: '🔊 音檔', img: '📖 課本圖片'}).map(([k, lab]) => { const r = R[k], x = st[k] || {done: 0, fail: 0};
    return `${lab}：${r.have.size + x.done} / ${r.list.length}${x.miss ? `（下載中，剩 ${x.miss - x.done - x.fail}${x.fail ? `，失敗 ${x.fail}` : ''}）` : ''}`; }).join('<br>'); };
  let fail = 0;
  for(const k of ['img', 'audio']){
    const miss = R[k].list.filter(u => !R[k].have.has(u)), c = await caches.open(OFF[k].name); let i = 0;
    st[k] = {miss: miss.length, done: 0, fail: 0}; show();
    const worker = async () => { while(i < miss.length){ const u = miss[i++];
      try{ const r = await fetch(u, {cache: 'no-cache'}); if(r.ok && r.status === 200){ await c.put(u, r); st[k].done++; } else st[k].fail++; }catch(e){ st[k].fail++; }
      if((st[k].done + st[k].fail) % 10 === 0) show(); } };
    await Promise.all(Array.from({length: 6}, worker)); fail += st[k].fail;
  }
  info.innerHTML = await cacheStatus();
  btn.disabled = false; btn.textContent = fail ? `⬇︎ 再試一次（${fail} 個失敗）` : '✓ 下載完成，離線也能用';
}
// 離線時還沒存的課本圖片：顯示說明文字，不顯示破圖
document.addEventListener('error', e => { const im = e.target; if(!im || im.tagName !== 'IMG' || !/\/?pages\//.test(im.getAttribute('src') || '') || im.dataset.offmsg) return;
  im.dataset.offmsg = 1; const d = document.createElement('div'); d.className = 'imgoff';
  d.innerHTML = navigator.onLine === false ? '📴 離線時尚未下載此頁，請連線後到 ⚙︎ 設定按「下載全部離線資料」。' : '圖片載入失敗，請稍後再試。';
  im.style.display = 'none'; im.insertAdjacentElement('afterend', d); }, true);
async function openSettings(){
  $('#sheetBody').innerHTML = `<h2 style="margin-top:0">⚙︎ 設定</h2>
  <div class="card" style="display:grid;gap:12px">
    <div><b>語音來源</b><div class="seg" style="margin-top:6px"><button data-eng="mp3" class="${S.engine==='mp3'?'on':''}">預錄 MP3（建議）</button><button data-eng="tts" class="${S.engine==='tts'?'on':''}">裝置語音</button></div>
      <div class="small mute">MP3 為 AI 合成的日語語音（VOICEVOX，依標準重音調整），離線可播。裝置語音使用手機/電腦內建 ja-JP 語音${jaVoice?`（目前：${esc(jaVoice.name)}）`:'（尚未偵測到日語語音）'}。</div></div>
    <div><b>顯示假名讀音</b><div class="seg" style="margin-top:6px"><button data-kana="1" class="${S.showKana?'on':''}">顯示</button><button data-kana="0" class="${!S.showKana?'on':''}">隱藏</button></div></div>
    <div><b>離線</b><div class="small" id="cacheInfo">檢查中…</div><button class="btn sm ghost" id="dlAll" style="margin-top:6px">⬇︎ 下載全部離線資料（音檔＋課本圖片，約 170 MB）</button><div class="small mute" style="margin-top:4px">只下載還沒存的；建議連 Wi-Fi。</div></div>
    <div><b>重設</b><div class="row" style="margin-top:6px"><button class="btn sm ghost" id="rsReview">清空複習清單</button><button class="btn sm ghost" id="rsAll">清除所有進度</button></div></div>
  </div>
  ${window.NhSync && NhSync.configReady() ? NhSync.panelHTML('settings') : ''}
  <div class="foot">版本 ${APP_VER}（開 App 先從本機快取畫出畫面；載入畫面的深綠色不會留在頁面上）</div>
  <div class="row" style="margin-top:10px"><button class="btn" id="closeS">完成</button></div>`;
  $('#sheet').classList.remove('hidden');
  $('#cacheInfo').innerHTML = await cacheStatus();
  document.querySelectorAll('[data-eng]').forEach(b => b.onclick = () => { S.engine = b.dataset.eng; save(); openSettings(); if(S.engine==='tts') speakTTS('こんにちは'); });
  document.querySelectorAll('[data-kana]').forEach(b => b.onclick = () => { S.showKana = b.dataset.kana==='1'; save(); openSettings(); route(); });
  $('#dlAll').onclick = () => downloadAllOffline($('#dlAll'), $('#cacheInfo'));
  $('#rsReview').onclick = () => { if(confirm('確定清空複習清單？')){ if(window.SyncMerge) SyncMerge.tombAll(S,'review'); S.review = {}; save(); route(); openSettings(); } };
  $('#rsAll').onclick = () => { if(confirm('確定清除所有進度與複習清單？')){ if(window.SyncMerge){ SyncMerge.tombAll(S,'review'); SyncMerge.tombAll(S,'done'); SyncMerge.tombAll(S,'quiz'); } S.done={}; S.quiz={}; S.review={}; save(); route(); openSettings(); } };
  $('#closeS').onclick = closeSheet;
  if(window.NhSync) NhSync.bindPanel($('#sheetBody'));
}

/* ---------------- 🔍 搜尋 ----------------
   全部內容建一個記憶體索引（第一次搜尋時才建，之後重複使用；離線也能用）：入門／本文／文型／實用會話／逐句／場合使用／開口練習的另外說法（rp.js，載得到才加）／單字
   比對日文、假名讀音、中文；忽略空白與標點、全形半形、片假名＝平假名（かいしゃ 找得到 会社，こーひー 找得到 コーヒー） */
const SQ_PUNCT = /[\s\u3000、。，,.．!！?？・･「」『』（）()［］\[\]【】〈〉《》〜~…‥:：;；"'“”‘’\/／＊*＋+=＝|｜-]/;
function sqChar(c){ let n = c.normalize('NFKC').toLowerCase(); n = n.replace(/[ァ-ヶ]/g, x => String.fromCharCode(x.charCodeAt(0) - 0x60)); return [...n].filter(x => !SQ_PUNCT.test(x)).join(''); }
function sqNorm(s){ let o = ''; for(const c of String(s||'')) o += sqChar(c); return o; }
// 正規化後的字串＋每個字對應回原字串的位置（用來標出命中的部分）
function sqMap(s){ const chars = [...String(s||'')], n = [], pos = []; let off = 0;
  chars.forEach(c => { const t = sqChar(c); for(const x of t){ n.push(x); pos.push([off, off + c.length]); } off += c.length; });
  return {n: n.join(''), pos}; }
function sqHi(s, q){ const m = sqMap(s), j = m.n.indexOf(q); if(j < 0 || !q) return esc(s);
  const qa = [...q].length, nn = [...m.n]; const k = [...m.n.slice(0, j)].length; // char index
  const a = m.pos[k][0], b = m.pos[Math.min(k + qa, nn.length) - 1][1]; s = String(s);
  return esc(s.slice(0, a)) + '<mark>' + esc(s.slice(a, b)) + '</mark>' + esc(s.slice(b)); }
let SIDX = null, SIDX_RP = false;
function sqItem(o){ o.nj = sqNorm(o.ja); o.nk = sqNorm(o.kana); o.nz = sqNorm(o.zh); return o; }
function buildIndex(){
  const I = [];
  B.dialogues.forEach(d => d.lines.forEach((ln, i) => { if(ln.scene) return;
    I.push(sqItem({t: d.src ? '本文' : '會話', l: d.l, ja: ln.ja, kana: ln.kana, zh: ln.zh, who: d.sp[ln.s].name, pg: d.src ? d.src.page : null, src: d.src ? `${d.src.label}` : `實用會話 ${d.id}`, href: '#/d/'+d.id, key: d.id+':'+i, au: `audio/${d.id}_${i}`})); }));
  Object.values(SPLITD).forEach(v => v.lines.forEach((ln, k) => I.push(sqItem({t: '逐句', l: v.l, ja: ln.ja, kana: ln.kana, zh: ln.zh, who: v.sp[ln.s].name, pg: v.src ? v.src.page : null, src: `${v.src.label}・${ln.lab}`, href: '#/d/'+v.split, key: v.id+':'+k, au: `audio/${v.id}_${k}`}))));
  Object.values(DRILL).forEach(d => d.lines.forEach((ln, i) => I.push(sqItem({t: d.l ? '文型' : '入門', l: d.l, ja: ln.ja, kana: ln.kana, zh: ln.zh, who: '', pg: ln.pg, src: gLabel(d.drill).replace(/ p\.[\d・–]+$/, ''), href: '#/g/'+d.drill, gk: d.drill, key: d.id+':'+i, au: `audio/${d.id}_${i}`}))));
  Object.values(SITUD).forEach(v => v.lines.forEach((ln, k) => I.push(sqItem({t: '場合使用', l: v.l, ja: ln.ja, kana: ln.kana, zh: ln.zh, who: v.sp[ln.s].name, pg: v.src.page, src: `依${v.src.label}・情境${ln.si+1}`, href: '#/d/'+v.situ, key: v.id+':'+k, au: `audio/${v.id}_${k}`}))));
  const firstUse = {}; B.dialogues.forEach(d => d.lines.forEach((ln, i) => (ln.v||[]).forEach(w => { if(!firstUse[w]) firstUse[w] = [d, i]; })));
  Object.entries(B.vocab).forEach(([w, v], vn) => { const f = firstUse[w];
    I.push(sqItem({t: '單字', l: v.l, ja: w, kana: v.r, zh: v.zh, who: '', pg: null, src: vLabel(w), href: f ? '#/d/'+f[0].id : (LESSON[v.l] ? '#/l/'+v.l : '#/'), key: f ? f[0].id+':'+f[1] : null, au: `audio/w_${vn}`})); });
  Object.entries(B.tango || {}).forEach(([n, T]) => { const d = DLG['t'+n]; if(!d) return;
    d.lines.forEach((ln, i) => I.push(sqItem({t:'單語', l:+n, ja:ln.ja, kana:ln.kana, zh:ln.zh, who:'', pg:ln.pg||null, src:`第${n}課單語`+(ln.pg?` p.${ln.pg}`:''), href:`#/t/${n}`, key:d.id+':'+i, au:`audio/${d.id}_${i}`}))); });
  Object.entries(B.tangoEx || {}).forEach(([n, items]) => { const d = DLG['t'+n+'e']; if(!d) return;
    d.lines.forEach((ln, i) => I.push(sqItem({t:'單語例句', l:+n, ja:ln.ja, kana:ln.kana, zh:ln.zh, who:'', pg:null, src:`第${n}課單語 ${ln.w}・例句 ${ln.ex}`, href:`#/t/${n}`, key:d.id+':'+i, au: ln.au || `audio/${d.id}_${i}`}))); });

  SIDX = I; return I;
}
function addRPIndex(){ if(SIDX_RP || !window.RP || !SIDX) return; SIDX_RP = true;
  Object.entries(window.RP).forEach(([id, m]) => { const d = DLG[id]; if(!d) return;
    Object.entries(m).forEach(([i, [cue, alts]]) => { const ln = d.lines[+i]; if(!ln) return;
      alts.forEach((a, ai) => SIDX.push(sqItem({t: '開口練習', l: d.l, ja: a[0], kana: a[1], zh: a[2], who: d.sp[ln.s].name, pg: d.src ? d.src.page : null, src: d.situ ? `場合使用 情境${ln.si+1}・另一種說法` : `${d.src ? d.src.label : '實用會話 '+d.id}・另一種說法`, href: '#/d/'+(d.situ||d.id), key: d.id+':'+i, au: `audio/${d.id}-r_${i}_${ai}`}))); }); }); }
const SQ_BADGE = {'本文':'txt', '逐句':'txt', '文型':'g', '入門':'g', '會話':'kw', '場合使用':'xt', '開口練習':'xt', '單字':'w', '單語':'w', '單語例句':'w'};
const SQ_LAB = {'場合使用':'場合使用・課外', '開口練習':'開口練習・課外', '會話':'實用會話'};
function searchFormHTML(q, cls){ return `<form class="sform${cls?' '+cls:''}" role="search" data-sform><input type="search" name="q" value="${esc(q||'')}" placeholder="搜尋日文、假名或中文（例：かいしゃ、咖啡）" aria-label="搜尋" enterkeyhint="search" autocomplete="off"><button class="btn sm" type="submit">🔍 搜尋</button></form>`; }
function runSearch(q){
  const nq = sqNorm(q); if(!nq) return [];
  if(!SIDX) buildIndex(); addRPIndex();
  return SIDX.filter(o => o.nj.includes(nq) || o.nk.includes(nq) || o.nz.includes(nq));
}
function viewSearch(q){
  renderSide('search'); current = null;
  const t0 = performance.now(), res = runSearch(q), nq = sqNorm(q), ms = Math.round(performance.now() - t0);
  const byL = {}; res.forEach(o => (byL[o.l] = byL[o.l] || []).push(o));
  const MAX = 400; let shown = 0;
  const LM = !!S.sListen; SVIEW = []; SREV = {};
  const item = (o, n) => {
    const top = `<a class="sgo" href="${o.href}" data-hl="${o.key||''}"><span class="sbadge ${SQ_BADGE[o.t]}">${SQ_LAB[o.t]||o.t}</span>${o.who?`<b class="swho2">${esc(o.who)}</b>`:''}<span class="small mute">${o.gk ? gPatHTML(o.gk, o.src) : patHTML(o.src)}${o.pg?`・p.${o.pg}`:''}</span></a>`;
    const btn = o.au ? `<button class="splay${LM?' big':''}" data-sact="play" data-sn="${n}" aria-label="播放這句" title="播放">${LM?'▶ 聽':'▶'}</button>` : '';
    return `<div class="sres${LM?' lm':''}" data-sn="${n}"><div class="srtop">${top}${btn}</div>${LM ? `<div class="sbody" data-sact="rv" data-sn="${n}" role="button" tabindex="0">${sTextHTML(o, 0, nq)}</div>` : `<a class="sgo sbody" href="${o.href}" data-hl="${o.key||''}">${sTextHTML(o, 2, nq)}</a>`}</div>`; };
  let n = 0;
  const groups = Object.keys(byL).sort((a, b) => (isNaN(a) ? 99 : +a) - (isNaN(b) ? 99 : +b)).map(l => { const L = LESSON[l]; const list = byL[l];
    const html = list.map(o => { if(shown >= MAX) return ''; shown++; SVIEW.push(o); return item(o, n++); }).join('');
    return `<section class="sgrp"><h2>${!L ? '補充單字' : +l ? `第${l}課　${esc(L.t)}` : esc(L.t)}<span class="small mute">（${list.length}）</span></h2>${html}</section>`; }).join('');
  $('#view').innerHTML = `<div class="crumb"><a href="#/">首頁</a> › 搜尋</div>
    <h1>🔍 搜尋</h1>${searchFormHTML(q)}
    ${!nq ? `<div class="card small mute">輸入日文（漢字或假名）或中文，按「搜尋」或 Enter。可以找本文、文型例句、實用會話、場合使用（課外）、單字。片假名、平假名都可以，例如「かいしゃ」會找到「会社」、「こーひー」會找到「コーヒー」。</div>`
      : res.length ? `<div class="scbar"><div class="small mute scount">「${esc(q)}」共 ${res.length} 筆，分布在 ${Object.keys(byL).length} 課${res.length > MAX ? `（先顯示前 ${MAX} 筆，請再加幾個字縮小範圍）` : ''}</div><div class="scbtns"><button class="bshow${LM?' on':''}" data-sact="lm" aria-pressed="${LM}">🎧 聽力模式：${LM?'開':'關'}</button><button class="bshow" data-sact="all">▶ 全部播放</button></div></div>${LM?`<div class="small mute slmtip">先聽，再點文字：第 1 次顯示日文、第 2 次加中文、第 3 次再隱藏。點上方出處可跳到課本那一句。</div>`:''}${groups}`
      : `<div class="card sempty">找不到「${esc(q)}」。<div class="small mute" style="margin-top:6px">試試看：少打幾個字、改用平假名（例：「かいしゃ」）、或用中文（例：「咖啡」）。</div></div>`}`;
  const inp = $('#view .sform input'); if(inp && !nq) setTimeout(() => inp.focus(), 50);
  if(!window.RP && nq) loadRP().then(() => { if(location.hash === '#/s/' + encodeURIComponent(q) && !SIDX_RP){ addRPIndex(); const y = scrollY; viewSearch(q); window.scrollTo(0, y); } }).catch(() => {});
}
let SVIEW = [], SREV = {}, sAllOn = false;
// lv 0 = 遮住；1 = 日文＋假名；2 = 再加中文
function sTextHTML(o, lv, nq){
  if(!lv) return maskHTML(o.ja);
  const hitJ = nq && o.nj.includes(nq), hitK = nq && !hitJ && o.nk.includes(nq), hitZ = nq && o.nz.includes(nq);
  return `<div class="ja">${hitJ ? sqHi(o.ja, nq) : esc(o.ja)}</div>${(hitK || S.showKana) && o.kana !== o.ja ? `<div class="kana">${hitK ? sqHi(o.kana, nq) : esc(o.kana)}</div>` : ''}${lv > 1 ? `<div class="zh">${hitZ ? sqHi(o.zh, nq) : esc(o.zh)}</div>` : ''}`; }
function sCurQ(){ const h = location.hash.replace(/^#\/?/, ''); try{ return decodeURIComponent(h.slice(2)); }catch(e){ return h.slice(2); } }
function sMark(n){ document.querySelectorAll('.sres.playing').forEach(e => e.classList.remove('playing'));
  if(n == null) return; const el = document.querySelector(`.sres[data-sn="${n}"]`); if(el){ el.classList.add('playing'); const r = el.getBoundingClientRect(); if(r.top < 70 || r.bottom > innerHeight - 20) el.scrollIntoView({block:'center', behavior:'smooth'}); } }
async function sPlay(n, token){
  const o = SVIEW[n]; if(!o || !o.au) return true;
  if(token === undefined){ stopAll(); token = playToken; }
  sMark(n);
  if(S.engine === 'mp3'){ try{ await playMP3(`${o.au}${spdSlow()?'_s':''}.mp3`, token); }catch(e){ if(token !== playToken) return false; await speakTTS(o.ja, token); } }
  else await speakTTS(o.ja, token);
  if(token !== playToken) return false; sMark(null); return true; }
function sAllBtn(){ document.querySelectorAll('[data-sact="all"]').forEach(b => b.textContent = sAllOn ? '⏹ 停止' : '▶ 全部播放'); }
async function sPlayAll(){
  if(sAllOn){ sAllOn = false; stopAll(); sMark(null); sAllBtn(); return; }
  stopAll(); const token = playToken; sAllOn = true; sAllBtn();
  for(let n = 0; n < SVIEW.length; n++){ if(!SVIEW[n].au) continue; const ok = await sPlay(n, token); if(!ok || token !== playToken) break; await wait(600); if(token !== playToken) break; }
  if(token === playToken){ sMark(null); } sAllOn = false; sAllBtn(); }
document.addEventListener('click', e => { const t = e.target.closest('[data-sact]'); if(!t) return; const act = t.dataset.sact;
  if(act === 'lm'){ S.sListen = !S.sListen; save(); sAllOn = false; stopAll(); const y = scrollY; viewSearch(sCurQ()); window.scrollTo(0, y); }
  else if(act === 'all') sPlayAll();
  else if(act === 'play'){ sAllOn = false; sAllBtn(); sPlay(+t.dataset.sn); }
  else if(act === 'rv'){ const n = +t.dataset.sn, lv = ((SREV[n] || 0) + 1) % 3; SREV[n] = lv; t.innerHTML = sTextHTML(SVIEW[n], lv, sqNorm(sCurQ())); } });
document.addEventListener('keydown', e => { if((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('[data-sact="rv"]')){ e.preventDefault(); e.target.click(); } });
let pendingHL = null;
function applyHL(){
  const k = pendingHL; pendingHL = null; if(!k) return;
  const [id, i] = k.split(':'); const d = DLG[id]; if(!d) return;
  let el = document.querySelector(`.line[data-key="${k}"]`) || document.querySelector(`.dline[data-key="${k}"]`); if(!el) return;
  const dt = el.closest('details'); if(dt && !dt.open) dt.open = true;
  reveal[k] = 2; if(el.classList.contains('line')){ rerenderLine(d, +i, {}); el = document.querySelector(`.line[data-key="${k}"]`); if(!el) return; }
  el.scrollIntoView({block:'center'}); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2200);
}
document.addEventListener('submit', e => { const f = e.target.closest('[data-sform]'); if(!f) return; e.preventDefault();
  const q = f.querySelector('input').value.trim(); const h = '#/s/' + encodeURIComponent(q); f.querySelector('input').blur();
  if(location.hash === h) route(); else location.hash = h; });
document.addEventListener('click', e => { const a = e.target.closest('a.sgo'); if(!a) return; pendingHL = a.dataset.hl || null;
  if(location.hash === a.getAttribute('href')){ e.preventDefault(); route(); } });

/* ---------------- router ---------------- */
function hideBoot(){
  const el = document.getElementById('boot');
  if(el){ el.classList.add('off'); el.setAttribute('aria-hidden','true'); setTimeout(() => { if(el.parentNode) el.remove(); }, 280); }
  document.documentElement.classList.add('booted');
}
function extrasNeeded(){
  const a = (location.hash.replace(/^#\/?/, '').split('/')[0] || '');
  const jobs = [];
  if(a==='t' || a==='review' || a==='s' || a==='mine' || a==='q'){ jobs.push(ensureTangoEx(), ensureVf()); }
  if(a==='mix' || a==='review' || a==='s' || a==='q') jobs.push(ensureMix());
  return jobs.length ? Promise.all(jobs) : Promise.resolve();
}
function renderRoute(){
  const h = location.hash.replace(/^#\/?/, '');
  const [a, b] = h.split('/');
  if(a==='l') viewLesson(+b);
  else if(a==='t') viewTango(+b);
  else if(a==='d') viewDialogue(b);
  else if(a==='q') viewQuiz(b);
  else if(a==='g') viewDrill(b);
  else if(a==='review') viewReview();
  else if(a==='mix') (b ? viewMixRun(b) : viewMixPick());
  else if(a==='mine') viewMine();
  else if(a==='yt') viewYt(b ? decodeURIComponent(b) : '');
  else if(a==='p') viewPage(b==='b' ? 'b' : +b, +(h.split('/')[2]||0));
  else if(a==='s'){ let q = ''; try{ q = decodeURIComponent(h.slice(2)); }catch(e){ q = h.slice(2); } viewSearch(q); }
  else viewHome();
}
let _routeN = 0;
function route(){
  stopAll(); closeSheet(); JW_PICK = ''; jwClose();
  if(!location.hash.startsWith('#/p/')) pv = null;
  const n = ++_routeN;
  const go = () => {
    if(n !== _routeN) return;
    renderRoute();
    updateChips(); window.scrollTo(0,0);
    hideBoot();
    if(pendingHL) setTimeout(applyHL, 60);
    if(pendingBM) setTimeout(applyBM, 80);
    if(pendingMineHL) setTimeout(applyMineHL, 80);
    jwPaintMine();
  };
  extrasNeeded().then(go).catch(err => { try{ console.warn(err); toast('部分資料載入失敗，請再試一次'); }catch(e){} go(); });
}
/* 雲端合併後立刻重畫目前頁面與側欄（不關掉設定、不把捲動跳回頂端；播放中只更新計數以免中斷）。 */
let keepReveal = false; // refreshView re-renders the same page: keep what the user revealed
function refreshView(){
  const y = window.scrollY;
  if(typeof curPlaying!=='undefined' && curPlaying){
    updateChips();
    return;
  }
  // remember UI state that a re-render would reset
  const savedReveal = Object.assign({}, reveal);
  const openSrcKeys = [...document.querySelectorAll('.srcbox[id^="src-"]')].filter(sb => sb.innerHTML.trim()).map(sb => { const s = sb.id.slice(4), j = s.lastIndexOf('_'); return s.slice(0, j)+':'+s.slice(j+1); });
  const openTex = [...document.querySelectorAll('.tcard')].map((c, n) => { const dt = c.querySelector('details.tex'); return dt && dt.open ? n : -1; }).filter(n => n >= 0);
  const openDet = [...document.querySelectorAll('details[data-blk], details.situgrp')].map((dt, n) => dt.open ? n : -1).filter(n => n >= 0);
  keepReveal = true;
  try{ reveal = savedReveal; renderRoute(); } finally { keepReveal = false; }
  const cards = document.querySelectorAll('.tcard');
  openTex.forEach(n => { const c = cards[n]; const dt = c && c.querySelector('details.tex'); if(dt){ dt.open = true; syncTexChev(c); } });
  const dets = document.querySelectorAll('details[data-blk], details.situgrp');
  openDet.forEach(n => { if(dets[n]) dets[n].open = true; });
  if(document.querySelector('.tlist')) syncTexAllBtn();
  openSrcKeys.forEach(k => { const [id, i] = k.split(':'); const d = DLG[id]; if(!d || !lineEl(k)) return; openSrc(d, +i); });
  updateChips();
  window.scrollTo(0, y);
  jwPaintMine();
}
window.addEventListener('hashchange', () => { if(sAllOn){ sAllOn = false; stopAll(); } S.listenFirst = true; reveal = {}; route(); syncBookPanel(); });
/* ---------------- page-view counter (footer) ----------------
   Abacus (https://abacus.jasoncameron.dev): free, no signup, CORS *. /hit creates the key on first use and returns {value}.
   Counted once per page load (not per hash route). Daily key uses the Asia/Taipei date. Offline or any error: show nothing. */
const VC_NS = 'thw40-nhstudy-k7q2vx';
let VC = null;
function viewCountText(){ return VC ? `今日瀏覽 ${VC.today.toLocaleString()} 次・總瀏覽 ${VC.total.toLocaleString()} 次` : ''; }
function taipeiDate(){
  try{ return new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Taipei', year:'numeric', month:'2-digit', day:'2-digit'}).format(new Date()); }
  catch(e){ return new Date(Date.now() + 8*3600e3).toISOString().slice(0, 10); }
}
async function countView(){
  if(navigator.onLine === false || !window.fetch) return;
  const hit = async key => {
    const ac = window.AbortController ? new AbortController() : null; const t = setTimeout(() => ac && ac.abort(), 6000);
    try{ const r = await fetch(`https://abacus.jasoncameron.dev/hit/${VC_NS}/${key}`, {cache:'no-store', signal: ac && ac.signal});
      if(!r.ok) throw 0; const j = await r.json(); if(typeof j.value !== 'number') throw 0; return j.value; }
    finally{ clearTimeout(t); }
  };
  try{
    const [total, today] = await Promise.all([hit('views-total'), hit('views-' + taipeiDate())]);
    VC = {total, today}; const el = document.getElementById('viewCount'); if(el) el.textContent = viewCountText();
  }catch(e){ VC = null; }
}
/* v3.61 YouTube 逐句聽力（參考印尼語 App 的 YouTube 區）
   - 資料：yt-data.js（BOOK.youtube）；app.js registerYt() 把每支影片註冊成虛擬對話 yt_<id>，句子 key = yt_<id>:i。
   - 播放：YouTube IFrame API，跳到句子開頭、播到句尾自動停；🔁 循環、−1s／−2s、倒退步數、速度 0.7／0.85／1（setPlaybackRate）。
   - 影片和聲音都留在 YouTube，不轉存、不放進離線快取；文字、假名、中文、複習、我的單語、🏷 都可離線。
   - 設定（影片大小、倒退步數、隱藏影片）存在獨立的 localStorage key nhStudy.yt，不寫入 bunkaListen.v2。 */
(function(){
const YT_KEY = 'nhStudy.yt';
const PREF = (() => { try{ const o = JSON.parse(localStorage.getItem(YT_KEY)||'{}') || {}; return {size: ['S','M','L'].includes(o.size) ? o.size : ((window.innerWidth||800) < 560 ? 'S' : 'M'), back: o.back === 2 ? 2 : 1, hide: !!o.hide}; }catch(e){ return {size:'M', back:1, hide:false}; } })();
function prefSave(){ try{ localStorage.setItem(YT_KEY, JSON.stringify(PREF)); }catch(e){} }
/* v3.67 影片高度可以拖拉：面板下緣的把手上下拖；高度另外存在 localStorage nhStudy.ytH（不寫入 bunkaListen.v2）。
   S／M／L 是預設高度（按了會清掉自訂高度）；連點兩下把手＝回到預設。拖拉時在影片上蓋一層透明板，iframe 才不會吃掉手勢。 */
const YTH_KEY = 'nhStudy.ytH', YTH_MIN = 90;
let YTH = (() => { try{ const o = JSON.parse(localStorage.getItem(YTH_KEY)||'null'); return o && +o.h > 0 ? +o.h : 0; }catch(e){ return 0; } })();
const ythMax = () => Math.max(YTH_MIN + 40, Math.round(Math.min((window.innerHeight||800) * 0.72, 900)));
const ythClamp = h => Math.round(Math.min(ythMax(), Math.max(YTH_MIN, h)));
function ythSave(){ try{ if(YTH) localStorage.setItem(YTH_KEY, JSON.stringify({h:YTH})); else localStorage.removeItem(YTH_KEY); }catch(e){} }
function ythApply(){ const f = document.querySelector('#ytDock .ytframe'); if(!f) return; f.style.height = YTH && !PREF.hide ? ythClamp(YTH)+'px' : '';
  const g = document.querySelector('#ytDock .ytgrip'); if(g){ g.setAttribute('aria-valuenow', String(Math.round(f.getBoundingClientRect().height))); g.setAttribute('aria-valuemax', String(ythMax())); } }
function ythSet(h){ YTH = h ? ythClamp(h) : 0; ythSave(); ythApply(); }
function ythReset(){ ythSet(0); PREF.size = (window.innerWidth||800) < 560 ? 'S' : 'M'; PREF.hide = false; prefSave(); paintDock(); toast('影片高度回到預設'); }
function ythBind(dock){
  const g = dock.querySelector('.ytgrip'), f = dock.querySelector('.ytframe'); if(!g || !f || g._b) return; g._b = 1;
  let st = null, lastUp = 0;
  const end = e => { if(!st) return; const moved = st.moved; try{ g.releasePointerCapture(st.id); }catch(_){}
    if(st.cover) st.cover.remove(); f.classList.remove('dragging'); document.documentElement.classList.remove('ytdragging'); st = null;
    if(moved){ ythSave(); lastUp = 0; } else { const t = Date.now(); if(t - lastUp < 380){ lastUp = 0; ythReset(); } else lastUp = t; } };
  g.addEventListener('pointerdown', e => { if(e.button > 0) return; e.preventDefault();
    const cover = document.createElement('div'); cover.className = 'ytcover'; f.appendChild(cover);
    st = {id:e.pointerId, y:e.clientY, h:f.getBoundingClientRect().height, top:f.getBoundingClientRect().top, moved:false, cover}; f.classList.add('dragging'); document.documentElement.classList.add('ytdragging');
    try{ g.setPointerCapture(e.pointerId); }catch(_){} });
  g.addEventListener('pointermove', e => { if(!st || e.pointerId !== st.id) return; e.preventDefault(); const dy = e.clientY - st.y; if(Math.abs(dy) > 3) st.moved = true;
    if(st.moved){ if(PREF.hide){ PREF.hide = false; prefSave(); paintDock(); } YTH = ythClamp(Math.min(st.h + dy, (window.innerHeight||800) - st.top - 30)); f.style.height = YTH+'px'; } });   // 把手不會被拖到畫面外
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end); g.addEventListener('lostpointercapture', end);
  g.addEventListener('keydown', e => { const k = e.key; if(k !== 'ArrowUp' && k !== 'ArrowDown' && k !== 'Home') return; e.preventDefault();
    if(k === 'Home'){ ythReset(); return; } ythSet(f.getBoundingClientRect().height + (k === 'ArrowDown' ? 20 : -20)); });
}
window.addEventListener('resize', () => { if(YTH) ythApply(); });
const YTS = {player:null, ready:false, vid:'', key:'', d:null, i:-1, st:0, en:0, timer:0, done:null, token:-1, paused:false, loop:'', rate:0, gen:0};
window.YTS = YTS;
const isOff = () => navigator.onLine === false;
const vidOf = id => YT_LIST().find(v => v.id === id);
const ytUrl = (videoId, t) => `https://www.youtube.com/watch?v=${videoId}${Math.floor(t||0) ? `&t=${Math.floor(t)}s` : ''}`;

/* ---------- IFrame API ---------- */
let apiP = null;
function loadApi(){
  if(window.YT && window.YT.Player) return Promise.resolve(window.YT);
  if(isOff()) return Promise.reject(new Error('offline'));
  if(apiP) return apiP;
  apiP = new Promise((res, rej) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { try{ if(typeof prev === 'function') prev(); }catch(e){} res(window.YT); };
    const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.async = true;
    s.onerror = () => { apiP = null; rej(new Error('YouTube API')); };
    document.head.appendChild(s);
    setTimeout(() => { if(!(window.YT && window.YT.Player)){ apiP = null; rej(new Error('timeout')); } }, 15000);
  });
  return apiP;
}
function alive(){ try{ return !!(YTS.player && YTS.ready && YTS.player.getIframe && document.body.contains(YTS.player.getIframe())); }catch(e){ return false; } }
function ensurePlayer(videoId){
  if(alive() && YTS.vid === videoId) return Promise.resolve(YTS.player);
  return loadApi().then(YT => new Promise((res, rej) => {
    const host = document.getElementById('ytPlayer'); if(!host){ rej(new Error('no dock')); return; }
    if(YTS.player){ try{ YTS.player.destroy(); }catch(e){} }
    YTS.player = null; YTS.ready = false; YTS.vid = videoId; YTS.rate = 0;
    const p = new YT.Player('ytPlayer', {videoId, width:'100%', height:'100%',
      playerVars: {rel:0, playsinline:1, modestbranding:1, cc_load_policy:0, fs:1, controls:1, origin: location.origin},
      events: {
        onReady: () => { YTS.player = p; YTS.ready = true; applyRate(); res(p); },
        onError: ev => { dockNote('這支影片現在無法在這裡播放，請按「在 YouTube App 開啟」。'); rej(ev); },
        onStateChange: ev => { if(ev && ev.data === 2 && YTS.key && !YTS.paused && YTS.done){ /* 在影片上按了暫停 */ YTS.paused = true; paintRows(); }
          else if(ev && ev.data === 1 && YTS.paused){ YTS.paused = false; paintRows(); } }
      }});
    YTS.player = p;
  }));
}
function applyRate(){
  const p = YTS.player; if(!p || !YTS.ready) return;
  const want = spdEq(S.speed, 0.7) ? 0.7 : spdEq(S.speed, 0.85) ? 0.85 : 1;
  if(YTS.rate === want) return;
  YTS.rate = want;
  try{ p.setPlaybackRate(want); }catch(e){}
  setTimeout(() => { let got = want; try{ got = p.getPlaybackRate(); }catch(e){}
    if(Math.abs(got - want) > 0.01 && YTS.key){ toast(`YouTube 這支影片目前用 ${got}x 播放（${spdLabel(want)} 不支援）`); } }, 600);
}

/* ---------- 播放一句 ---------- */
function clearTimer(){ if(YTS.timer){ clearInterval(YTS.timer); YTS.timer = 0; } }
function finish(ok){ clearTimer(); const f = YTS.done; YTS.done = null; YTS.key = ''; YTS.paused = false; paintRows(); if(f) f(ok); }
window.ytHalt = function(){ if(!YTS.done && !YTS.key) return; try{ if(alive()) YTS.player.pauseVideo(); }catch(e){} finish(false); };
function tick(){
  if(YTS.token !== playToken){ window.ytHalt(); return; }
  const p = YTS.player; if(!alive()){ finish(false); return; }
  applyRate();
  let t = 0; try{ t = p.getCurrentTime(); }catch(e){ return; }
  if(t >= YTS.en - 0.05){
    if(YTS.loop && YTS.loop === YTS.key){ try{ p.seekTo(YTS.st, true); p.playVideo(); }catch(e){} return; }
    try{ p.pauseVideo(); }catch(e){}
    finish(true);
  }
}
function startAt(p, at){
  try{ p.seekTo(at, true); p.playVideo(); }catch(e){}
  YTS.paused = false; clearTimer(); YTS.timer = setInterval(tick, 80); paintRows();
}
/* 給 app.js playLine 用：回傳 Promise<boolean>（播完＝true；被停止／換句＝false） */
window.ytPlayLine = function(d, i, token, rowKey){
  const ln = d.lines[i], v = d.yt;
  if(YTS.done) finish(false);
  if(isOff()){ dockNote(offMsg()); toast('離線中：影片要連網才能播放'); return Promise.resolve(false); }
  ensureDock(d);
  if(PREF.hide){ PREF.hide = false; prefSave(); paintDock(); }
  YTS.d = d; YTS.i = i; YTS.key = d.id+':'+i; YTS.st = +ln.st; YTS.en = +ln.en; YTS.token = token; YTS.paused = false;
  const my = ++YTS.gen;
  const pr = new Promise(res => { YTS.done = res; });
  paintRows();
  if(alive() && YTS.vid === v.videoId){ applyRate(); startAt(YTS.player, YTS.st); }   // 同步呼叫（iPhone 需要在點擊當下開始播放）
  else ensurePlayer(v.videoId).then(p => { if(my !== YTS.gen || !YTS.done) return; applyRate(); startAt(p, YTS.st); })
    .catch(() => { if(my !== YTS.gen) return; dockNote(isOff() ? offMsg() : '載入 YouTube 失敗，請確認網路，或按「在 YouTube App 開啟」。'); toast('無法載入 YouTube'); finish(false); });
  return pr;
};
function ytToggle(d, i){
  const key = d.id+':'+i;
  if(YTS.key === key && YTS.done && alive()){
    if(YTS.paused){ YTS.paused = false; try{ YTS.player.playVideo(); }catch(e){} }
    else { YTS.paused = true; try{ YTS.player.pauseVideo(); }catch(e){} }
    paintRows(); return;
  }
  playLine(d, i);
}
function ytBack(d, i, n){
  const key = d.id+':'+i;
  if(YTS.key === key && YTS.done && alive()){
    let t = YTS.st; try{ t = YTS.player.getCurrentTime(); }catch(e){}
    startAt(YTS.player, Math.max(YTS.st, t - n)); return;
  }
  playLine(d, i);
}
function ytLoop(d, i){
  const key = d.id+':'+i;
  if(YTS.loop === key){ YTS.loop = ''; toast('🔁 已關閉循環'); paintRows(); return; }
  YTS.loop = key; toast('🔁 這一句會一直重複，再按一次停止循環');
  if(YTS.key !== key || !YTS.done) playLine(d, i); else paintRows();
}
function paintRows(){
  document.querySelectorAll('.ytrow[data-key]').forEach(r => {
    const k = r.dataset.key, on = YTS.key === k && !!YTS.done, pz = on && YTS.paused;
    const b = r.querySelector('[data-act="ytplay"]');
    if(b){ b.textContent = on && !pz ? '⏸' : '▶'; b.classList.toggle('on', on && !pz); b.setAttribute('aria-label', on && !pz ? '暫停這一句' : pz ? '繼續播放這一句' : '播放這一句'); b.title = b.getAttribute('aria-label'); }
    const l = r.querySelector('[data-act="ytloop"]'); if(l){ const lo = YTS.loop === k; l.classList.toggle('on', lo); l.setAttribute('aria-pressed', lo ? 'true' : 'false'); }
    r.classList.toggle('ytpaused', pz);
  });
  const nb = document.querySelector('[data-act="ytdback"]'); if(nb) nb.disabled = !YTS.key;
}

/* ---------- 影片面板（S／M／L、倒退 1s／2s、隱藏）：黏在頁面上方，不是全螢幕 ---------- */
function offMsg(){ return '📴 離線中：影片要連網才能播放。句子文字、假名、中文、複習、我的單語、🏷 註記都可以離線使用；連上網路後再按 ▶。'; }
function dockHTML(v){
  return `<div id="ytDock" class="ytdock${isOff()?' off':''}" data-v="${esc(v.id)}">
    <div class="ytdbar"><span class="ytdt">▶ ${esc(v.title)}</span>
      <span class="seg ytsz" role="group" aria-label="影片大小">${['S','M','L'].map(z => `<button type="button" data-act="ytsize" data-z="${z}" class="${PREF.size===z?'on':''}" aria-label="影片${z==='S'?'小':z==='M'?'中':'大'}">${z}</button>`).join('')}</span>
      <span class="seg ytbk" role="group" aria-label="倒退秒數"><span class="ytbkl">倒退</span>${[1,2].map(n => `<button type="button" data-act="ytbackn" data-n="${n}" class="${PREF.back===n?'on':''}" title="每次倒退 ${n} 秒">${n}s</button>`).join('')}</span>
      <button type="button" class="btn sm ghost" data-act="ytdback" title="目前這一句倒退 ${PREF.back} 秒"${YTS.key?'':' disabled'}>−${PREF.back}s</button>
      <button type="button" class="btn sm ghost" data-act="ythide">${PREF.hide ? '顯示影片' : '隱藏'}</button></div>
    <div class="ytframe sz${PREF.size}${PREF.hide?' hid':''}"${YTH && !PREF.hide ? ` style="height:${ythClamp(YTH)}px"` : ''}><div id="ytPlayer"></div></div>
    <div class="ytgrip${PREF.hide?' hidden':''}" role="slider" tabindex="0" aria-orientation="vertical" aria-label="拖拉調整影片高度（連點兩下回到預設）" aria-valuemin="${YTH_MIN}" title="上下拖拉調整影片高度；連點兩下回到預設"><span></span></div>
    <div class="ytnote${isOff()?'':' hidden'}" data-ytnote>${isOff() ? esc(offMsg()) : ''}</div>
  </div>`;
}
function ensureDock(d){
  let dock = document.getElementById('ytDock');
  if(dock && dock.dataset.v === d.yt.id) return dock;
  if(dock){ if(YTS.player){ try{ YTS.player.destroy(); }catch(e){} } YTS.player = null; YTS.ready = false; YTS.vid = ''; dock.remove(); }
  const t = document.createElement('div'); t.innerHTML = dockHTML(d.yt); dock = t.firstElementChild;
  /* 放進頁面上方黏住的播放列（.player），捲動時影片和「全部播放／速度」一起留在畫面上方 */
  const host = document.querySelector('#view .player') || document.getElementById('ytDockSlot');
  if(host) host.appendChild(dock); else { const vw = document.getElementById('view'); vw.insertBefore(dock, vw.firstChild); }
  ythBind(dock); ythApply();
  return dock;
}
function paintDock(){
  const dock = document.getElementById('ytDock'); if(!dock) return;
  dock.querySelectorAll('[data-act="ytsize"]').forEach(b => b.classList.toggle('on', b.dataset.z === PREF.size));
  dock.querySelectorAll('[data-act="ytbackn"]').forEach(b => b.classList.toggle('on', +b.dataset.n === PREF.back));
  const f = dock.querySelector('.ytframe'); if(f){ f.className = `ytframe sz${PREF.size}${PREF.hide?' hid':''}`; }
  const gr = dock.querySelector('.ytgrip'); if(gr) gr.classList.toggle('hidden', !!PREF.hide); ythApply();
  const h = dock.querySelector('[data-act="ythide"]'); if(h) h.textContent = PREF.hide ? '顯示影片' : '隱藏';
  const nb = dock.querySelector('[data-act="ytdback"]'); if(nb){ nb.textContent = `−${PREF.back}s`; nb.title = `目前這一句倒退 ${PREF.back} 秒`; }
  document.querySelectorAll('[data-act="ytback"]').forEach(b => { b.textContent = `−${PREF.back}s`; b.title = b.ariaLabel = `倒退 ${PREF.back} 秒`; });
}
function dockNote(msg){ const n = document.querySelector('[data-ytnote]'); if(!n) return; n.textContent = msg || ''; n.classList.toggle('hidden', !msg); }
function netChange(){
  dockNote(isOff() ? offMsg() : '');
  const dk = document.getElementById('ytDock'); if(dk) dk.classList.toggle('off', isOff());
  if(!isOff() && dk && !YTS.player){ const v = vidOf(dk.dataset.v); if(v) ensurePlayer(v.videoId).catch(() => {}); }
  const b = document.querySelector('.ytoffbar'); if(b) b.classList.toggle('hidden', !isOff());
}
window.addEventListener('online', netChange); window.addEventListener('offline', netChange);

/* ---------- 句子列 ---------- */
function marksOf(d){ return (d.lines||[]).map((_, i) => d.id+':'+i).filter(k => BM.items[k]); }
window.ytRowHTML = function(d, i){
  const ln = d.lines[i], key = d.id+':'+i, lv = (reveal[key]||0), v = d.yt, mk = BM.items[key];
  const body = lv>=1 ? `<div class="ja">${jaHTML(ln)}</div>${S.showKana&&ln.kana?`<div class="kana">${esc(ln.kana)}</div>`:''}${lv>=2?`<div class="zh">${esc(ln.zh)}</div>${ln.note?`<div class="ytnt small">💡 ${esc(ln.note)}</div>`:''}`:''}` : maskHTML(ln.ja);
  const exh = lv>=2 ? ytExHTML(d, i) : '';
  const on = YTS.key === key && !!YTS.done, pz = on && YTS.paused, lo = YTS.loop === key;
  return `<div class="line srow ytrow${S.unf[key]?' unf':''}${JW_PICK===key?' jw-pick':''}${pz?' ytpaused':''}" data-key="${key}">
    <div class="ythead">${ufHTML(key)}<button type="button" class="ytpb${on&&!pz?' on':''}" data-act="ytplay" data-d="${d.id}" data-i="${i}" aria-label="${on&&!pz?'暫停這一句':'播放這一句'}" title="${on&&!pz?'暫停這一句':'播放這一句'}">${on&&!pz?'⏸':'▶'}</button><b class="ytno">${i+1}</b><span class="yttag">句子</span><span class="yttag yy">YouTube</span><a class="yttime" href="${esc(ytUrl(v.videoId, ln.st))}" target="_blank" rel="noopener" title="在 YouTube App 從 ${ytClockOf(ln.st)} 開始播放">${ytClockOf(ln.st)}–${ytClockOf(ln.en)}</a><a class="ytopen" href="${esc(ytUrl(v.videoId, ln.st))}" target="_blank" rel="noopener">在 YouTube App 開啟 ↗</a></div>
    <div class="stext${lv?'':' masked'}" data-act="rv" data-k="${key}" role="button" tabindex="0" aria-label="${lv>=2?'再點一次隱藏':lv?'顯示中文':'顯示日文'}">${body}</div>
    <div class="ytctl">${speedSegHTML()}<span class="ytbtns"><button type="button" class="ibtn s" data-act="play" data-d="${d.id}" data-i="${i}" aria-label="從頭再播一次" title="從頭再播一次">⟲</button><button type="button" class="ibtn s ytbk1" data-act="ytback" data-d="${d.id}" data-i="${i}" aria-label="倒退 ${PREF.back} 秒" title="倒退 ${PREF.back} 秒">−${PREF.back}s</button><button type="button" class="ibtn s${lo?' on':''}" data-act="ytloop" data-d="${d.id}" data-i="${i}" aria-pressed="${lo}" aria-label="循環這一句" title="循環這一句（再按一次停止）">🔁</button>${myStarHTML('y', d.id, i, key, 'ico')}${jwPickBtn(key, lv>=1)}${bmBtn(d, i)}</span></div>
    ${exh}
    ${jwHintHTML(key)}
    ${mk ? `<div class="ytupto">🏷 練習到這裡・${esc(bmTime(mk.t))}</div>` : ''}
  </div><div class="srcbox sx" id="src-${key.replace(':','_')}" data-for="${key}"></div>`;
};
/* ---------- v3.63 📖 詳細解說（句子點到第二次＝看中文時才出現，可收合）＋ 🗣 聽力造句 ---------- */
const EXO = {}, PXO = {};   // 展開狀態只放記憶體（重畫那一列時保持）
const ytFuri = t => furiHTML(String(t||'').replace(/([一-龯々〆ヵヶ]+)([ぁ-ゖ]+)《([^》]+)》/g, (m, k, ok, r) => r.length > ok.length && r.endsWith(ok) ? `${k}《${r.slice(0, -ok.length)}》${ok}` : m));
function ytExHTML(d, i){
  const it = (d.yt.items||[])[i] || {}, x = it.ex; if(!x) return '';
  const key = d.id+':'+i;
  const lk = ([k, lab]) => { const l = String(k).split('-')[0]; return `<a class="ytexl" href="${DRILL[k] ? '#/g/'+esc(k) : '#/l/'+esc(l)}">第${esc(l)}課 ${esc(k)}・${ytFuri(lab)} ›</a>`; };
  return `<details class="ytex" data-ytex="${key}"${EXO[key]?' open':''}><summary>📖 詳細解說</summary><div class="ytexb">
    ${(x.w||[]).length ? `<h4>① 單字拆解</h4><div class="ytexw">${x.w.map(([w, p, m, vf]) => `<div class="ytexr"><div class="ytexj">${ytFuri(w)}<span class="ytexp">${ytFuri(p)}</span></div><div class="ytexm">${ytFuri(m)}</div>${vf ? ytVfHTML(vf, key, d, i) : ''}</div>`).join('')}</div>` : ''}
    ${(x.p||[]).length ? `<h4>② 助詞</h4>${x.p.map(([p, r, full]) => `<div class="ytexpt"><b>${ytFuri(p)}</b>${ytFuri(r)}</div>${full ? ytFullHTML(full, d, i) : ''}`).join('')}` : ''}
    ${(x.s||[]).length ? `<h4>③ 文法・變化步驟</h4><ol class="ytexs">${x.s.map(t => `<li>${ytFuri(t)}</li>`).join('')}</ol>` : ''}
    ${x.m ? `<h4>④ 意思和語感</h4><p class="ytexn">${ytFuri(x.m)}</p>` : ''}
    ${(x.L||[]).length ? `<h4>⑤ 課本連結（文化初級）</h4><div class="ytexls">${x.L.map(lk).join('')}</div>` : ''}
  </div></details>`;
}
/* v3.66 🧩 完整說法拆解（預設展開，可收合）：句型拆解表＋每個日文例句都有 ▶ 自然語音 */
const FLO = {};
function ytFullHTML(F, d, i){
  const did = `ytf_${d.yt.id}_${i}`, D = DLG[did], fk = d.id+':'+i;
  const row = x => `<div class="ytfrow${curPlaying===did+':'+x.k?' playing':''}" data-key="${did}:${x.k}"><button type="button" class="ibtn s ytfpb" data-act="play" data-d="${did}" data-i="${x.k}" aria-label="播放" title="播放">▶</button><div class="ytfs"><div class="ytfj">${ytFuri(x.furi)}</div><div class="ytfk">${esc(x.kana)}</div><div class="ytfz">${ytFuri(x.zh)}</div></div></div>`;
  return `<details class="ytfull" data-ytf="${fk}"${FLO[fk] === false ? '' : ' open'}><summary>🧩 ${ytFuri(F.h)}</summary><div class="ytfullb">
    ${F.intro ? `<p class="ytfi">${ytFuri(F.intro)}</p>` : ''}
    ${(F.tb||[]).length ? `<div class="ytftb">${F.tb.map(([w, p, m]) => `<div class="ytftr"><span class="ytftw">${ytFuri(w)}</span><span class="ytexp">${ytFuri(p)}</span><span class="ytftm">${ytFuri(m)}</span></div>`).join('')}</div>` : ''}
    ${(F.g||[]).map(g => `<div class="ytfg"><div class="ytfgh">${ytFuri(g.h)}</div>${(g.s||[]).map(row).join('')}</div>`).join('')}
    ${D ? `<div class="ytfbar"><button type="button" class="btn sm" data-act="dall" data-d="${did}">▶ 全部播放</button><span class="small mute">速度照上方設定（0.7／0.85／1）</span></div>` : ''}
  </div></details>`;
}
/* v3.64 單字變化表（平時收合，點了展開；每一形都有自然語音）：共用單語頁的動詞變化元件 vfDetailsHTML */
const VFO = {};   // 展開狀態（記憶體）
function ytVfHTML(ref, key, d, i){
  const v = ((B.youtube && B.youtube.vf) || [])[ref.v]; if(!v) return '';
  const vid = v.vf != null ? 'vf'+v.vf : 'ytvf'+ref.v, yk = key+'|'+vid;
  if(!DLG[vid]){ ensureVf().then(() => { if(DLG[vid]) rerenderLine(d, i, {}); }).catch(() => {}); return `<div class="small mute ytvfwait">🔤 變化表載入中…</div>`; }
  if(v.m) DLG[vid].lines.forEach((ln, k) => { if(!ln.m && v.m[k]) ln.m = v.m[k]; });   // 單語頁共用的那組也補上中文意思
  const adj = v.g === 'iA', glab = adj ? 'い形容詞' : (VF_GL[v.g] || v.g);
  return vfDetailsHTML(vid, glab, {cls:'ytvfd', hit:ref.hit, yk, open:!!VFO[yk], adj,
    note: v.note ? `<div class="ytvfnote">💡 ${ytFuri(v.note)}</div>` : ''});
}
window.ytxRowHTML = function(d, k){
  const ln = d.lines[k], key = d.id+':'+k, lv = (reveal[key]||0);
  const body = lv>=1 ? `<div class="ja">${jaHTML(ln)}</div>${S.showKana&&ln.kana?`<div class="kana">${esc(ln.kana)}</div>`:''}${lv>=2?`<div class="zh">${esc(ln.zh)}</div>`:''}` : maskHTML(ln.ja);
  return `<div class="line srow ytxrow${S.unf[key]?' unf':''}${JW_PICK===key?' jw-pick':''}" data-key="${key}">
    <div class="ytxh">${ufHTML(key)}<b class="ytxno">${d.ytw ? k : k+1}</b><span class="yttag">${ln.s==='B'?'男聲':'女聲'}</span><span class="ytxbt"><button type="button" class="ibtn s" data-act="play" data-d="${d.id}" data-i="${k}" aria-label="播放" title="播放（再按一次從頭）">▶</button><button type="button" class="ibtn s" data-act="rep" data-d="${d.id}" data-i="${k}" aria-label="重複三次" title="重複三次">🔁</button>${myStarHTML('y', d.id, k, key, 'ico')}${jwPickBtn(key, lv>=1)}</span></div>
    <div class="stext${lv?'':' masked'}" data-act="rv" data-k="${key}" role="button" tabindex="0" aria-label="${lv>=2?'再點一次隱藏':lv?'顯示中文':'顯示日文'}">${body}</div>
    ${jwHintHTML(key)}
  </div><div class="srcbox sx" id="src-${key.replace(':','_')}" data-for="${key}"></div>`;
};
/* v3.71 📚 單語（整首歌一個區塊，放在最後一句下面）：每個單語＝讀音＋中文＋▶ 單語本身＋3 句造句（先聽，點灰條才看日文／中文） */
const VWO2 = {open:false};
function ytVwHTML(d){
  const v = d.yt, W = (B.youtube && B.youtube.vw) || []; if(!W.length) return '';
  const src = {}; (v.items||[]).forEach((it, i) => (it.vl||[]).forEach(n => { (src[n] = src[n] || []).push(i+1); }));
  const card = (w, n) => { const id = `ytw_${v.id}_${n}`, D = DLG[id]; if(!D) return '';
    return `<div class="ytwc" data-w="${n}"><div class="ytwh"><b class="ytwno">${n+1}</b><button type="button" class="ibtn s ytwpb" data-act="play" data-d="${id}" data-i="0" aria-label="播放單語" title="播放這個單語">▶</button>
      <div class="ytwm"><div><span class="ytwj">${furiHTML(w.furi)}</span> <span class="yttag">${esc(MY_POS_CHIP[w.pos]||'單語')}</span></div><div class="ytwz">${furiHTML(w.zh)}</div><div class="small mute">出自第 ${(src[n]||[]).join('、')} 句</div></div>
      <span class="ytxbt"><button type="button" class="btn sm ghost ytwall" data-act="dall" data-d="${id}">▶ 全部</button>${myStarHTML('y', id, 0, id+':0', 'ico')}</span></div>
      ${D.lines.map((_, k) => k ? ytxRowHTML(D, k) : '').join('')}</div>`; };
  return `<details class="ytvw" data-ytvw="1"${VWO2.open?' open':''}><summary>📚 單語（${W.length}）<span class="small mute">這首歌裡可以當單字學的詞・每個 3 句造句・自然語音・可離線</span></summary><div class="ytvwb">
    <div class="ytpxbar">${speedSegHTML()}</div>
    <div class="small mute ytpxh">先按 ▶ 聽單語，再聽造句；點灰條看日文＋假名，再點一次看中文；【紅字】是這個單語。☆ 可以把單語加入我的單語。</div>
    ${W.map(card).join('')}</div></details>`;
}
function ytPxHTML(d, i){
  const x = DLG[`ytx_${d.yt.id}_${i}`]; if(!x) return '';
  return `<details class="ytpx" data-ytpx="${x.id}"${PXO[x.id]?' open':''}><summary>🗣 聽力造句（${x.lines.length}）<span class="small mute">用這一句的文法換個說法・自然語音・可離線</span></summary><div class="ytpxb">
    <div class="ytpxbar">${speedSegHTML()}<button type="button" class="btn sm" data-act="dall" data-d="${x.id}">▶ 全部播放</button></div>
    <div class="small mute ytpxh">先聽，點灰條看日文＋假名，再點一次看中文；【紅字】是這一句的重點。</div>
    ${x.lines.map((_, k) => ytxRowHTML(x, k)).join('')}
  </div></details>`;
}
document.addEventListener('toggle', e => { const t = e.target; if(!t || !t.matches) return;
  if(t.matches('details.ytex')) EXO[t.dataset.ytex] = t.open; else if(t.matches('details.ytpx')) PXO[t.dataset.ytpx] = t.open; else if(t.matches('details.ytvfd')) VFO[t.dataset.yk] = t.open; else if(t.matches('details.ytfull')) FLO[t.dataset.ytf] = t.open; else if(t.matches('details.ytvw')) VWO2.open = t.open; }, true);
function marksBarHTML(d){
  const ks = marksOf(d); if(!ks.length) return `<div class="ytmarks empty small mute" data-ytmarks="${d.id}">🏷 在句子上按 🏷 可以記下「練習到這裡」的時間，可以記很多個。</div>`;
  const lt = ks.slice().sort((a, b) => (BM.items[b].t||0) - (BM.items[a].t||0))[0];
  return `<div class="ytmarks" data-ytmarks="${d.id}"><span class="small">🏷 這支影片 <b>${ks.length}</b> 個註記・最新：第${+lt.split(':')[1]+1}句・${esc(bmTime(BM.items[lt].t))}</span> <button type="button" class="btn sm" data-act="bmgo" data-k="${esc(lt)}">從最新的繼續</button>
    <div class="ytmklist small">${ks.map(k => `<button type="button" class="ytmk" data-act="bmgo" data-k="${esc(k)}">第${+k.split(':')[1]+1}句 ${ytClockOf(DLG[d.id].lines[+k.split(':')[1]].st)}・${esc(bmTime(BM.items[k].t))}</button>`).join('')}</div></div>`;
}
window.ytRefreshMarks = function(){
  document.querySelectorAll('[data-ytmarks]').forEach(el => { const d = DLG[el.dataset.ytmarks]; if(!d) return; const t = document.createElement('div'); t.innerHTML = marksBarHTML(d); el.replaceWith(t.firstElementChild); });
};

/* ---------- 頁面 ---------- */
const offBar = () => `<div class="ytoffbar card small${isOff()?'':' hidden'}">📴 現在離線：影片要連網才能播放。句子文字、假名、中文都可以離線看，複習、我的單語、🏷 註記也照常使用。</div>`;
const foot = () => `<p class="small mute ytfoot">影片和聲音都留在 YouTube（用 YouTube 內嵌播放器播放），本 App 不轉存影片或音檔；這裡只放逐句的文字、假名、中文和時間。字幕由語音辨識整理後逐句核對，若和影片有出入以影片為準。</p>`;
function viewYtHome(){
  renderSide('yt');
  const vs = YT_LIST();
  $('#view').innerHTML = `<div class="crumb"><a href="#/">首頁</a> › ▶ YouTube</div>
  <h1>▶ YouTube 逐句聽力</h1>
  <p class="small mute">課本以外的日文影片，一句一句練聽力：按 ▶ 只播那一句，播完自動停；先聽再點灰條看日文＋假名，再點一次看中文。速度 0.7／0.85／1、🔁 循環、倒退 1 秒／2 秒都可以用。</p>
  ${offBar()}
  <div class="grid ytgrid">${vs.map(v => { const d = DLG['yt_'+v.id], n = (v.items||[]).length, mk = marksOf(d).length;
    return `<a class="card ytcard" href="#/yt/${esc(v.id)}"><div class="lnum">▶ ${esc(v.kind||'影片')}・${n} 句・${ytClockOf(v.duration)}</div><div class="ltitle">${furiHTML(v.furi||v.title)}</div><div class="small mute">${esc(v.zh||'')}</div><div class="small mute">${esc(v.artist||v.channel||'')}</div>${mk?`<div class="small bmcard">🏷 ${mk} 個註記</div>`:''}<div class="small ytblurb">${esc(v.blurb||'')}</div></a>`; }).join('')}</div>
  ${foot()}`;
}
function viewYtVideo(id){
  const v = vidOf(id), d = v && DLG['yt_'+v.id];
  if(!d){ viewYtHome(); return; }
  renderSide('yt:'+v.id);
  current = {type:'yt', d, idxs: d.lines.map((_, i) => i)};
  if(!keepReveal) reveal = {};
  $('#view').innerHTML = `<div class="crumb"><a href="#/">首頁</a> › <a href="#/yt">▶ YouTube</a> › ${esc(v.title)}</div>
  <h1 class="yth1">${furiHTML(v.furi||v.title)}<span class="small mute">（${esc(v.zh||'')}）</span></h1>
  <div class="small mute ytmeta">${esc(v.artist||'')}${v.credit?`・${esc(v.credit)}`:''}・頻道 ${esc(v.channel||'')}・${ytClockOf(v.duration)}・${d.lines.length} 句・<a href="${esc(ytUrl(v.videoId, 0))}" target="_blank" rel="noopener">在 YouTube App 開啟整支影片 ↗</a></div>
  <p class="small mute">${esc(v.blurb||'')}</p>
  ${marksBarHTML(d)}
  ${playerHTML()}
  <div class="small mute ythelp">按 ▶ 播這一句（播完自動停，再按 ⏸ 暫停）；⟲ 從頭再播；−1s 倒退；🔁 一直重複這一句；☆ 把這一句加進我的單語；先點開句子再按「＋字」可以只加一個單字；🏷 記下練習到這裡；左邊「複習」打勾加入複習清單。</div>
  <div class="lines ytlines" data-blk>${blkBtn(false)}${d.lines.map((_, i) => ytRowHTML(d, i) + ytPxHTML(d, i)).join('')}</div>
  ${ytVwHTML(d)}
  ${foot()}`;
  ensureDock(d);
  bindPlayer();
  if(!isOff()) ensurePlayer(v.videoId).catch(() => { dockNote(isOff() ? offMsg() : '載入 YouTube 失敗，請確認網路，或按「在 YouTube App 開啟」。'); });
}
window.viewYt = function(id){ if(id) viewYtVideo(id); else viewYtHome(); };

/* ---------- 點擊 ---------- */
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('[data-act]'); if(!b) return;
  const act = b.dataset.act; if(!/^yt/.test(act)) return;
  e.preventDefault();
  const d = b.dataset.d ? DLG[b.dataset.d] : null, i = +b.dataset.i;
  if(act === 'ytplay' && d) ytToggle(d, i);
  else if(act === 'ytback' && d) ytBack(d, i, PREF.back);
  else if(act === 'ytloop' && d) ytLoop(d, i);
  else if(act === 'ytsize'){ PREF.size = b.dataset.z; PREF.hide = false; prefSave(); YTH = 0; ythSave(); paintDock(); }
  else if(act === 'ytbackn'){ PREF.back = +b.dataset.n === 2 ? 2 : 1; prefSave(); paintDock(); toast(`− 按鈕改為倒退 ${PREF.back} 秒`); }
  else if(act === 'ytdback'){ if(YTS.key && YTS.d) ytBack(YTS.d, YTS.i, PREF.back); }
  else if(act === 'ythide'){ PREF.hide = !PREF.hide; prefSave(); paintDock(); }
});
})();
window.NhApp = { S, save, LS_KEY, toast, route, refreshView, esc, updateChips };
route();
prefetchExtras();
setTimeout(countView, 1500); // after first render; never blocks the app

// 頂端列高度（含 iPhone 瀏海）→ CSS --hdr，讓播放列／側欄剛好貼在頂端列下面
(function(){ const t = document.querySelector('.top'); if(!t) return; const set = () => document.documentElement.style.setProperty('--hdr', t.offsetHeight + 'px');
  set(); window.addEventListener('resize', set); window.addEventListener('load', set); if(window.ResizeObserver) new ResizeObserver(set).observe(t); })();
/* ---- 版本號與「有新版本」提示（v3.43） ----
   頂端列顯示 vX.XX；新版 sw.js 裝好後在等待中 → 頂端列下方出現提示列「🆕 有新版本 vX.XX，按此更新」（不是全螢幕）。
   按「更新」→ 叫等待中的 SW skipWaiting → controllerchange 後重新整理一次（sessionStorage 防重複重整）。
   回到頁面／每 30 分鐘：reg.update()，並在連線時抓 version.json（no-store）比對；離線就不檢查、不報錯。 */
function verNum(v){ return String(v||'').split('.').map(x => +x || 0); }
function verNewer(a, b){ const x = verNum(a), y = verNum(b); for(let i = 0; i < Math.max(x.length, y.length); i++){ if((x[i]||0) !== (y[i]||0)) return (x[i]||0) > (y[i]||0); } return false; }
(function(){ const h = document.getElementById('hver'); if(h) h.textContent = 'v' + APP_VER; })();
(function(){ try{ const from = sessionStorage.getItem('nhUpdFrom'); if(from){ sessionStorage.removeItem('nhUpdFrom'); if(from !== APP_VER) setTimeout(() => toast('✅ 已更新到 v' + APP_VER), 600); } }catch(e){} })();
const UPD = {reg: null, ver: '', dismissed: '', asked: false, silent: false};
function updShow(ver){
  const bar = document.getElementById('updBar'); if(!bar) return;
  if(ver) UPD.ver = ver;
  const key = UPD.ver || 'waiting'; if(UPD.dismissed === key) return;
  bar.innerHTML = `<button type="button" class="updgo" data-upd="go">🆕 有新版本${UPD.ver ? ' v' + esc(UPD.ver) : ''}，按此更新</button><button type="button" class="updbtn" data-upd="go">更新</button><button type="button" class="updlater" data-upd="later">稍後</button>`;
  bar.classList.remove('hidden'); document.documentElement.classList.add('has-upd');
}
function updHide(){ const bar = document.getElementById('updBar'); if(bar){ bar.classList.add('hidden'); bar.innerHTML = ''; } document.documentElement.classList.remove('has-upd'); }
function updAskVer(w){ return new Promise(res => { try{ const ch = new MessageChannel(); const t = setTimeout(() => res(''), 1500); ch.port1.onmessage = e => { clearTimeout(t); res((e.data && e.data.v) || ''); }; w.postMessage({type:'ver'}, [ch.port2]); }catch(e){ res(''); } }); }
async function updWaiting(reg){
  if(!reg || !reg.waiting || !navigator.serviceWorker.controller) return;
  const v = await updAskVer(reg.waiting);
  // 頁面本身已經是新版（殼層快取優先，新版本靠 version.json 提示）→ 讓等待中的同版 SW 安靜接手，不重整、不提示
  if(v && !verNewer(v, APP_VER)){ if(v === APP_VER){ UPD.silent = true; reg.waiting.postMessage({type:'skipWaiting'}); } return; }
  updShow(v);
}
function updReload(){
  try{ const last = +sessionStorage.getItem('nhUpdAt') || 0; if(Date.now() - last < 10000) return; sessionStorage.setItem('nhUpdAt', String(Date.now())); sessionStorage.setItem('nhUpdFrom', APP_VER); }catch(e){}
  location.reload();
}
async function updGo(){
  const bar = document.getElementById('updBar'); if(bar) bar.innerHTML = '<span class="updgo">⏳ 更新中…</span>';
  UPD.asked = true;
  const reg = UPD.reg || (navigator.serviceWorker && await navigator.serviceWorker.getRegistration().catch(() => null));
  if(reg && !reg.waiting){ try{ await reg.update(); }catch(e){} for(let i = 0; i < 30 && !reg.waiting && reg.installing; i++) await new Promise(r => setTimeout(r, 500)); }
  if(reg && reg.waiting){ reg.waiting.postMessage({type:'skipWaiting'}); setTimeout(updReload, 4000); }   // controllerchange 沒來的保險
  else updReload();
}
document.addEventListener('click', e => { const b = e.target.closest('[data-upd]'); if(!b) return; e.preventDefault();
  if(b.dataset.upd === 'later'){ UPD.dismissed = UPD.ver || 'waiting'; updHide(); } else updGo(); });
async function updCheckJson(){
  if(!navigator.onLine) return;
  try{ const r = await fetch('version.json?t=' + Date.now(), {cache:'no-store'}); if(!r.ok) return; const j = await r.json();
    if(j && j.v && verNewer(j.v, APP_VER)){ UPD.ver = j.v; if(UPD.reg){ try{ await UPD.reg.update(); }catch(e){} } updShow(j.v); } }catch(e){}
}
if('serviceWorker' in navigator && location.protocol !== 'file:'){
  // sw.js 不走 HTTP 快取；回到頁面時檢查更新。新版 SW 接手後重新整理一次（第一次安裝不重整）。
  const hadCtl = !!navigator.serviceWorker.controller; let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if(!hadCtl || reloaded) return; if(UPD.silent && !UPD.asked){ UPD.silent = false; updHide(); return; } reloaded = true; updReload(); });
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js', {updateViaCache:'none'}).then(reg => {
    UPD.reg = reg;
    updWaiting(reg);
    reg.addEventListener('updatefound', () => { const w = reg.installing; if(!w) return;
      w.addEventListener('statechange', () => { if(w.state === 'installed' && navigator.serviceWorker.controller) updWaiting(reg); }); });
    const chk = () => { if(!navigator.onLine) return; reg.update().catch(()=>{}); updCheckJson(); };
    document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible') chk(); });
    window.addEventListener('online', chk);
    setInterval(chk, 30*60*1000);
    setTimeout(updCheckJson, 4000);
  }).catch(()=>{}));
}
})();
