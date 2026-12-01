/* SMG 재고관리 공통 모듈 (온인터앱 v142 방식): 입고 확인(입고예정·실입고 따로), 실사, 이동, 출고, 파일 일괄 등록,
   업로드 기록·파일 통째 되돌리기·문제 줄 삭제, 이력 수정·삭제, 손입력, 상품 관리. 막지 않고 경고만 합니다. */
(function (G) {
  'use strict';
  let A = null;
  const K = {};
  const PZ = () => G.SMGParse;
  const e = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const won = n => Number(n || 0).toLocaleString('ko-KR');
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const td = (l, v, c = '') => `<td data-l="${l}" class="${c}"><span class="cv">${v}</span></td>`;
  const norm = s => String(s ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
  const digits = s => String(s ?? '').replace(/\D/g, '');
  const sid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const fnv = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36).toUpperCase(); };
  const TXT = { IN: '입고', OUT: '출고/판매', MOVE: '매장 간 이동', ADJ: '재고 조정(실사)', UNDO: '취소(되돌림)' };
  const KIND = { IN: '입고', OUT: '출고·판매', MOVE: '상품 이동', ADJ: '실사(실재고)' };
  const QH = { IN: '입고수량', OUT: '출고수량', MOVE: '이동수량', ADJ: '실사수량', plan: '예정수량', actual: '실입고수량' };
  const f = () => A.fb;
  const me = () => A.me() || {};
  const fmtTs = ts => { try { const d = ts ? (ts.toDate ? ts.toDate() : new Date(ts)) : null; return d ? d.toLocaleString('sv-SE', { timeZone: 'Asia/Seoul', hour12: false }).slice(0, 16) : '처리 중'; } catch { return ''; } };
  const ST = {};
  const st = k => (ST[k] ||= { lines: [], kind: k, msg: '', warn: [] });
  const flash = (k, m, err) => { st(k).msg = m; st(k).err = !!err; };

  // ---------- 상품 ----------
  async function prodIndex() {
    const list = await A.products(); const byCode = new Map(), byName = new Map();
    for (const p of list) {
      for (const k of [p.id, p.sku, p.barcode]) if (k) { byCode.set(String(k).trim(), p); const d = digits(k); if (d.length >= 8) byCode.set(d, p); }
      const n = norm(p.name); if (n) { if (!byName.has(n)) byName.set(n, []); byName.get(n).push(p); }
    }
    const find = it => {
      const bc = digits(it.bc); if (bc && byCode.get(bc)) return byCode.get(bc);
      for (const k of [it.sku, it.idCode, it.bc]) if (k && byCode.get(String(k).trim())) return byCode.get(String(k).trim());
      const n = norm(it.name); const c = n && byName.get(n); if (c && c.length) return c[0];
      if (n && byCode.get(String(it.name).trim())) return byCode.get(String(it.name).trim());
      return null;
    };
    return { list, byCode, byName, find };
  }
  function newProdId(it) { const bc = digits(it.bc); if (bc.length >= 8) return bc; const s = String(it.sku || '').trim(); if (s && !s.includes('/') && s.length <= 80) return s; return 'N' + fnv(norm(it.name) || sid()); }
  async function makeProduct(it) {
    const id = newProdId(it); const bc = digits(it.bc);
    const d = { sku: id, barcode: bc.length >= 8 ? bc : '', name: String(it.name || bc || id).trim().slice(0, 200), category: String(it.category || '').slice(0, 60), price: 0, safetyStock: 0 };
    const ref = f().doc(f().db, 'products', id); const ex = await f().getDoc(ref);
    if (ex.exists()) return { id, ...ex.data() };
    await f().setDoc(ref, d); A.clearProducts && A.clearProducts(); return { id, ...d };
  }
  K.makeProduct = makeProduct;

  // ---------- 재고 변경 (막지 않음, 경고만) ----------
  async function doTx(o) {
    const F = f(); const type = o.type, productId = o.productId; const qty = Number(o.qty);
    if (!Number.isInteger(qty)) throw Error('수량을 숫자로 넣어 주세요');
    const p = (await F.getDoc(F.doc(F.db, 'products', productId))).data(); if (!p) throw Error('상품을 찾지 못했습니다');
    const M = me();
    return F.runTransaction(F.db, async t => {
      const txRef = o.txId ? F.doc(F.db, 'transactions', o.txId) : F.doc(F.collection(F.db, 'transactions'));
      if (o.txId && (await t.get(txRef)).exists()) throw Error('이미 적용됨');
      let from = null, dest = null;
      if (type === 'IN' || type === 'ADJ') dest = o.loc;
      else if (type === 'OUT') from = o.loc;
      else if (type === 'MOVE') { from = o.loc; dest = o.to; if (!dest || dest === from) throw Error('받는 곳을 골라 주세요'); }
      else if (type === 'UNDO') { from = o.from || null; dest = o.to || null; }
      const sRef = l => F.doc(F.db, 'stock', productId + '_' + l);
      const cur = {}; for (const l of [from, dest]) if (l && !(l in cur)) cur[l] = (await t.get(sRef(l))).data()?.qty || 0;
      let orig = null;
      if (type === 'UNDO') { orig = F.doc(F.db, 'transactions', o.revOf); const os = await t.get(orig); if (!os.exists()) throw Error('원래 기록을 찾지 못했습니다'); if (os.data().canceled) throw Error('이미 취소된 기록입니다'); }
      const base = { type, productId, sku: p.sku || productId, productName: p.name || '', note: String(o.note || '').slice(0, 200), uid: M.uid, userName: M.name || M.email || '', createdAt: F.serverTimestamp(), bizDate: o.bizDate || A.today() };
      if (o.file) base.file = o.file; if (o.revOf) base.revOf = o.revOf;
      const set = (l, q) => t.set(sRef(l), { productId, locationId: l, qty: q, lastTx: txRef.id });
      let rec, warn = '';
      if (type === 'IN') { const c = cur[dest]; set(dest, c + qty); rec = { ...base, fromLoc: null, toLoc: dest, locs: [dest], qty, before: c, after: c + qty }; if (qty <= 0) warn = qty === 0 ? '수량 0 — 재고 변화 없음' : '음수 입고 — 재고가 줄어요'; }
      else if (type === 'OUT') { const c = cur[from]; set(from, c - qty); rec = { ...base, fromLoc: from, toLoc: null, locs: [from], qty, before: c, after: c - qty }; if (c - qty < 0) warn = `재고 ${won(c)}개보다 많이 빠졌어요 (남은 재고 ${won(c - qty)})`; else if (qty === 0) warn = '수량 0 — 재고 변화 없음'; }
      else if (type === 'MOVE') { const c = cur[from], c2 = cur[dest]; set(from, c - qty); set(dest, c2 + qty); rec = { ...base, fromLoc: from, toLoc: dest, locs: [from, dest], qty, before: c, after: c - qty }; if (c - qty < 0) warn = `보내는 곳 재고 ${won(c)}개보다 많이 옮겼어요 (남은 재고 ${won(c - qty)})`; }
      else if (type === 'ADJ') { const c = cur[dest]; set(dest, qty); rec = { ...base, fromLoc: null, toLoc: dest, locs: [dest], qty: qty - c, before: c, after: qty, note: (base.note ? base.note + ' / ' : '') + `${c}→${qty}` }; if (qty < 0) warn = '실사 수량이 음수예요'; }
      else if (type === 'UNDO') {
        if (from) set(from, cur[from] - qty); if (dest) set(dest, cur[dest] + qty);
        rec = { ...base, fromLoc: from, toLoc: dest, locs: [from, dest].filter(Boolean), qty, before: from ? cur[from] : cur[dest], after: from ? cur[from] - qty : cur[dest] + qty };
        t.update(orig, { canceled: true, canceledAt: F.serverTimestamp(), canceledBy: M.name || M.email || '', revTx: txRef.id });
      } else throw Error('유형을 확인하세요');
      t.set(txRef, rec);
      return { id: txRef.id, warn, before: rec.before, after: rec.after };
    });
  }
  K.doTx = doTx;
  function reverseOf(r) {
    const q = r.qty;
    if (r.type === 'IN') return { from: r.toLoc, to: null, qty: q };
    if (r.type === 'OUT') return { from: null, to: r.fromLoc, qty: q };
    if (r.type === 'MOVE') return { from: r.toLoc, to: r.fromLoc, qty: q };
    if (r.type === 'ADJ') return { from: r.toLoc, to: null, qty: q };
    if (r.type === 'UNDO') return { from: r.toLoc || null, to: r.fromLoc || null, qty: q };
    return null;
  }
  async function undoTx(txId, why) {
    const F = f(); const s = await F.getDoc(F.doc(F.db, 'transactions', txId)); if (!s.exists()) throw Error('기록을 찾지 못했습니다');
    const r = s.data(); if (r.canceled) return { already: true };
    const rv = reverseOf(r); if (!rv) throw Error('되돌릴 수 없는 기록입니다');
    return doTx({ type: 'UNDO', productId: r.productId, from: rv.from, to: rv.to, qty: rv.qty, revOf: txId, note: (why || '취소') + ' · ' + (TXT[r.type] || r.type) + ' ' + won(r.qty) + '개', file: r.file || null, bizDate: r.bizDate || A.today() });
  }
  K.undoTx = undoTx;

  // ---------- 파일 기록 ----------
  async function sha(buf) { try { const h = await crypto.subtle.digest('SHA-256', buf); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); } catch { return fnv(new Uint8Array(buf).join(',')); } }
  async function findDup(hash) {
    if (!hash) return null; const F = f();
    try { const q = await F.getDocs(F.query(F.collection(F.db, 'uploadFiles'), F.where('hash', '==', hash))); const d = q.docs.map(x => ({ id: x.id, ...x.data() })).filter(x => x.status !== 'undone'); return d[0] || null; } catch { return null; }
  }
  async function recentFiles(kind, n = 30) {
    const F = f();
    try { const q = await F.getDocs(F.query(F.collection(F.db, 'uploadFiles'), F.orderBy('createdAt', 'desc'), F.limit(200))); return q.docs.map(x => ({ id: x.id, ...x.data() })).filter(x => !kind || x.kind === kind || (kind === 'IN' && x.kind === 'INBOUND')).slice(0, n); } catch (x) { return { err: x.message }; }
  }
  async function undoFile(id) {
    const F = f(); const ref = F.doc(F.db, 'uploadFiles', id); const d = (await F.getDoc(ref)).data(); if (!d) throw Error('파일 기록이 없습니다');
    let ok = 0; const fail = []; const lines = d.lines || [];
    for (let i = 0; i < lines.length; i++) { const l = lines[i]; if (!l.tx || l.removed) continue; try { const r = await undoTx(l.tx, '파일 되돌리기 ' + (d.fileName || '')); if (!r.already) ok++; lines[i] = { ...l, removed: true }; } catch (x) { fail.push((l.n || '') + ': ' + x.message); } }
    await F.updateDoc(ref, { status: fail.length ? 'partial' : 'undone', lines, undoneAt: F.serverTimestamp(), undoneBy: me().name || me().email || '' });
    return { ok, fail };
  }
  async function undoLine(id, i) {
    const F = f(); const ref = F.doc(F.db, 'uploadFiles', id); const d = (await F.getDoc(ref)).data(); if (!d) throw Error('파일 기록이 없습니다');
    const lines = d.lines || []; const l = lines[i]; if (!l || !l.tx) throw Error('줄을 찾지 못했습니다');
    await undoTx(l.tx, '줄 삭제 ' + (d.fileName || '')); lines[i] = { ...l, removed: true };
    const left = lines.filter(x => x.tx && !x.removed).length;
    await F.updateDoc(ref, { lines, status: left ? 'partial' : 'undone' });
  }
  K.undoFile = undoFile; K.undoLine = undoLine;
  function fileCard(list, title = '최근 올린 파일', open = '') {
    if (list && list.err) return `<div class="card"><h3>${title}</h3><p class="muted">기록을 읽지 못했어요: ${e(list.err)}</p></div>`;
    if (!list || !list.length) return `<div class="card kfiles"><h3>${title}</h3><p class="muted">아직 올린 파일이 없어요.</p></div>`;
    const L = A.locName || (x => x);
    return `<div class="card kfiles"><h3>${title} <span class="su">파일별 기록 · 통째 되돌리기 · 문제 줄 삭제</span></h3>${list.map(d => {
      const lines = d.lines || []; const live = lines.filter(l => l.tx && !l.removed).length; const undone = d.status === 'undone';
      return `<details class="kfile ${undone ? 'kundone' : ''}" ${open === d.id ? 'open' : ''} data-kfile="${e(d.id)}"><summary><b>${e(d.fileName || '손입력')}</b> <span class="badge">${e(KIND[d.kind] || (d.kind === 'INBOUND' ? '입고 확인' : d.kind))}</span> ${undone ? '<span class="badge low">되돌림</span>' : ''}<span class="muted"> · ${e(d.userName || '')} · ${fmtTs(d.createdAt)} · ${won(d.applied || 0)}줄 반영${d.failed ? ` · 실패 ${d.failed}` : ''}${live !== lines.filter(l => l.tx).length ? ` · 남은 ${live}줄` : ''} · ${e(L(d.loc))}${d.to ? ' → ' + e(L(d.to)) : ''}</span></summary>
        ${undone ? '' : `<p class="row kfbtns"><button type="button" class="sec" data-kundofile="${e(d.id)}">이 파일 통째 되돌리기</button></p>`}
        <div class="tw"><table class="rs"><thead><tr><th>상품</th><th class="n">수량</th><th>상태</th><th></th></tr></thead><tbody>${lines.slice(0, 400).map((l, i) => `<tr class="${l.removed ? 'kdel' : ''}">${td('상품', `${e(l.n || '')} <span class="muted">${e(l.bc || '')}</span>`)}${td('수량', won(l.q), 'n')}${td('상태', l.removed ? '<span class="badge pb">삭제됨</span>' : (l.err ? `<span class="badge low">${e(l.err)}</span>` : (l.w ? `<span class="badge near">${e(l.w)}</span>` : '<span class="badge ok">반영</span>')))}${td('', l.tx && !l.removed ? `<button type="button" class="sec kmini" data-kundoline="${e(d.id)}:${i}">이 줄 삭제</button>` : '')}</tr>`).join('')}</tbody></table></div></details>`;
    }).join('')}</div>`;
  }
  function bindFileCard(after) {
    $$('[data-kundofile]').forEach(b => b.onclick = async () => {
      if (!confirm('이 파일로 바뀐 재고를 모두 되돌릴까요? (기록은 남고, 되돌린 기록이 새로 쌓여요)')) return;
      b.disabled = true; b.textContent = '되돌리는 중…';
      try { const r = await undoFile(b.dataset.kundofile); after(`파일을 되돌렸어요 (${r.ok}줄)${r.fail.length ? ' · 실패 ' + r.fail.length + '건: ' + r.fail.slice(0, 3).join(' / ') : ''}`, r.fail.length > 0, b.dataset.kundofile); }
      catch (x) { after('되돌리기 실패: ' + x.message, true); }
    });
    $$('[data-kundoline]').forEach(b => b.onclick = async () => {
      const [id, i] = b.dataset.kundoline.split(':'); b.disabled = true;
      try { await undoLine(id, Number(i)); after('그 줄을 삭제했어요 (재고도 되돌렸어요)', false, id); } catch (x) { after('줄 삭제 실패: ' + x.message, true, id); }
    });
  }

  // ---------- 샘플 양식 ----------
  const TPL = {
    IN: { f: 'SMG_입고_양식.xlsx', s: '입고', h: ['바코드', '상품명', '입고수량', '비고'] },
    OUT: { f: 'SMG_출고_양식.xlsx', s: '출고', h: ['바코드', '상품명', '출고수량', '비고'] },
    MOVE: { f: 'SMG_이동_양식.xlsx', s: '이동', h: ['바코드', '상품명', '이동수량', '비고'] },
    ADJ: { f: 'SMG_실사_양식.xlsx', s: '실사', h: ['바코드', '상품명', '실사수량', '비고'] },
    plan: { f: 'SMG_입고예정_양식.xlsx', s: '입고예정', h: ['바코드', '상품명', '예정수량', '비고'] },
    actual: { f: 'SMG_실입고_양식.xlsx', s: '실입고', h: ['바코드', '상품명', '실입고수량', '비고'] },
    products: { f: 'SMG_상품등록_양식.xlsx', s: '상품', h: ['sku', 'barcode', 'name', 'category', 'price', 'safety_stock'] },
    cost: { f: 'SMG_원가_양식.xlsx', s: '원가', h: ['품번', '바코드', '상품명', '매가', '제조원가', '운송비', '로열티', '기타'] },
    pos: { f: 'SMG_POS매출_양식.xlsx', s: '상품 주문 상세내역', h: ['주문기준일자', '결제상태', '주문시작시각', '주문번호', '상품명', '상품코드', '카테고리', '수량', '상품가격', '실판매금액'] },
  };
  async function template(key) {
    const X = await A.xlsx(); const t = TPL[key];
    const ex = key === 'products' ? [['SMG-00001', '8800000000001', '(예시) 상품명', '카테고리', 10000, 5]]
      : key === 'cost' ? [['SMG-00001', '8800000000001', '(예시) 상품명', 10000, 3500, 200, 500, 0]]
        : key === 'pos' ? [['(토스포스 매출리포트와 같은 모양 · 이 줄은 비워 두는 줄)'], ['2026-11-30', '결제완료', '2026-11-30 13:00', 'EX-0001', '(예시) 상품명', 'SMG-00001', '카테고리', 2, 20000, 20000]]
          : [['8800000000001', '(예시) 상품명 — 바코드나 상품명 중 하나만 있어도 돼요', 10, '메모']];
    const ws = X.utils.aoa_to_sheet([t.h, ...ex]); ws['!cols'] = t.h.map((h, i) => ({ wch: i === 1 || h === 'name' || h === '상품명' ? 40 : 16 }));
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, t.s); X.writeFile(wb, t.f);
  }
  K.template = template;

  // ---------- 파일 읽기 ----------
  async function readInput(file, mode, pick) {
    const X = await A.xlsx(); PZ().setXLSX(X);
    const buf = await file.arrayBuffer(); const hash = await sha(buf);
    const wrap = { name: file.name, arrayBuffer: async () => buf };
    const r = await PZ().parseFile(wrap, mode, pick);
    return { ...r, hash, fileName: file.name };
  }
  function qtyOf(it, mode) { return mode === 'plan' ? (it.plan ?? it.qty) : (it.qty ?? it.plan); }
  function linesFrom(parsed, mode) {
    return (parsed.items || []).map(it => ({ bc: it.bc || '', name: it.name || '', sku: it.sku || '', q: qtyOf(it, mode), note: it.note || '', on: true }))
      .filter(l => (l.bc || l.name) && !/^\(예시\)/.test(l.name) && (l.q != null || l.bc));
  }

  // ---------- 매장 버튼 ----------
  function locBtns(list, cur, attr, skip) { return `<div class="kbtns" role="group">${list.map(l => `<button type="button" class="kloc ${l.id === cur ? 'on' : ''}" data-${attr}="${e(l.id)}" ${l.id === skip ? 'disabled' : ''}>${e(l.name)}</button>`).join('')}</div>`; }
  async function places() { const w = await A.wlocs(); const all = A.allLocs ? await A.allLocs() : await A.locs(); return { w, all }; }

  // ---------- 업로드 화면 (입고·출고·이동·실사) ----------
  const PAGE = {
    bulk: { title: '파일 일괄 등록', desc: '엑셀·CSV·구글 시트에서 복사한 표를 그대로 올리세요. 바코드·상품명·수량 칸을 알아서 찾고, 이상한 줄은 경고만 하고 막지 않아요.', kinds: ['IN', 'OUT', 'MOVE', 'ADJ'] },
    count: { title: '실사 (실재고 등록)', desc: '실제로 센 수량으로 재고를 맞춰요. 처음 재고 넣을 때도 여기서 하면 돼요. 직원도 할 수 있어요.', kinds: ['ADJ'] },
    move: { title: '상품 이동', desc: '보내는 곳 재고가 줄고 받는 곳 재고가 늘어요. 재고보다 많이 옮겨도 경고만 하고 진행해요.', kinds: ['MOVE'] },
    out: { title: '출고·판매', desc: '판매·출고 수량을 빼요. 재고가 모자라도 경고만 하고 진행해요.', kinds: ['OUT'] },
  };
  function upPage(pk) {
    const fn = async (pr) => {
      const S = st(pk); const cfg = PAGE[pk];
      if (pr && pr.get && pr.get('type') && cfg.kinds.includes(pr.get('type')) && !S.kindSet) { S.kind = pr.get('type'); S.kindSet = 1; }
      if (!cfg.kinds.includes(S.kind)) S.kind = cfg.kinds[0];
      const { w, all } = await places(); const cur = A.curLoc && A.curLoc();
      if (!S.loc || !w.some(l => l.id === S.loc)) S.loc = (w.find(l => l.id === cur) || w[0] || {}).id || '';
      if (S.kind === 'MOVE' && (!S.to || S.to === S.loc)) S.to = (all.find(l => l.id !== S.loc) || {}).id || '';
      const files = await recentFiles(S.kind, 15);
      return `<div class="card kit"><h3>${cfg.title}</h3><p class="muted">${cfg.desc}</p>
        ${S.msg ? `<div class="${S.err ? 'err' : 'msg'}" id="kMsg">${e(S.msg)}</div>` : ''}
        ${cfg.kinds.length > 1 ? `<div class="kgrp"><span class="klbl">무엇을 할까요</span><div class="kbtns">${cfg.kinds.map(k => `<button type="button" class="kloc ${S.kind === k ? 'on' : ''}" data-kkind="${k}">${KIND[k]}</button>`).join('')}</div></div>` : ''}
        <div class="kgrp"><span class="klbl">${S.kind === 'MOVE' ? '보내는 곳' : '매장·창고'}</span>${locBtns(w, S.loc, 'kloc')}</div>
        ${S.kind === 'MOVE' ? `<div class="kgrp"><span class="klbl">받는 곳</span>${locBtns(all, S.to, 'kto', S.loc)}</div>` : ''}
        ${uploadBox('k', S.kind)}
        ${handBox('k')}
      </div>${previewCard(pk)}${fileCard(files, '최근 올린 파일 (' + KIND[S.kind] + ')', S.openFile)}`;
    };
    fn.after = () => upAfter(pk);
    return fn;
  }
  function uploadBox(p, key) {
    return `<div class="kup"><div class="kdrop"><label class="kpick">📎 엑셀·CSV 파일 고르기<input type="file" id="${p}File" accept=".xlsx,.xls,.xlsm,.csv"></label><button type="button" class="sec" id="${p}Tpl">샘플 양식 받기</button></div>
      <details class="kpaste"><summary>표 붙여넣기 (구글 시트·엑셀에서 복사)</summary><textarea id="${p}Paste" rows="4" placeholder="바코드 상품명 수량을 복사해서 붙여 넣으세요"></textarea><button type="button" class="sec" id="${p}PasteGo">붙여넣은 표 읽기</button></details></div>`;
  }
  function handBox(p) {
    return `<details class="khand" ${st('hand_' + p).open ? 'open' : ''}><summary>손으로 한 줄씩 넣기</summary><div class="row"><label>상품 찾기<input id="${p}HQ" placeholder="상품명·바코드·SKU" autocomplete="off"></label><label class="kq">수량<input id="${p}HN" type="number" inputmode="numeric"></label><button type="button" id="${p}HAdd">줄 추가</button></div><div class="ksug" id="${p}HSug"></div></details>`;
  }
  function previewCard(pk) {
    const S = st(pk); if (!S.lines.length && !S.err2 && !S.parsed) return '';
    const L = A.locName || (x => x);
    const on = S.lines.filter(l => l.on); const warnN = S.lines.filter(l => l.on && l.w).length;
    const tbl = S.lines.length ? `<div class="tw"><table class="rs kprev"><thead><tr><th>상품</th><th class="n">현재고</th><th class="n">${S.kind === 'ADJ' ? '실사' : '수량'}</th><th class="n">반영 후</th><th>확인</th><th></th></tr></thead><tbody>${S.lines.map((l, i) => `<tr class="${l.on ? '' : 'koff'}">${td('상품', `<b>${e(l.name || '(이름 없음)')}</b> <span class="muted">${e(l.bc || l.sku || '')}</span>`)}${td('현재고', l.cur == null ? '-' : won(l.cur), 'n')}${td(S.kind === 'ADJ' ? '실사' : '수량', `<input class="kqin" data-kq="${i}" type="number" inputmode="numeric" value="${l.q ?? ''}">`, 'n')}${td('반영 후', l.after == null ? '-' : won(l.after), 'n')}${td('확인', (l.tags || []).map(t => `<span class="badge ${t[1]}">${e(t[0])}</span>`).join(' ') || '<span class="badge ok">정상</span>')}${td('', `<button type="button" class="sec kmini" data-kon="${i}">${l.on ? '빼기' : '넣기'}</button>`)}</tr>`).join('')}</tbody></table></div>` : '';
    return `<div class="card kpv" id="kPrev"><h3>미리보기 <span class="su">${e(S.fileName || '손입력')} · ${KIND[S.kind]} · ${e(L(S.loc))}${S.kind === 'MOVE' ? ' → ' + e(L(S.to)) : ''}</span></h3>
      ${S.readLine ? `<p class="muted">${e(S.readLine)}</p>` : ''}
      ${S.err2 ? `<div class="err">${e(S.err2)}</div>` : ''}
      ${S.dup ? `<div class="err kdup">이미 올린 파일이에요 (${e(S.dup.userName || '')}, ${fmtTs(S.dup.createdAt)}, ${won(S.dup.applied || 0)}줄). 같은 수량이 두 번 들어가요. 맞으면 그대로 반영하고, 아니면 취소하세요.</div>` : ''}
      ${(S.warns || []).length ? `<p class="muted">${e(S.warns.join(' '))}</p>` : ''}
      ${sheetPick(S)}${colPick(S)}
      ${tbl}
      <div class="kbar"><p>${won(on.length)}줄 반영${S.lines.length - on.length ? ` · 뺀 줄 ${S.lines.length - on.length}` : ''}${warnN ? ` · 경고 ${warnN}줄 (막지 않아요)` : ''}</p><button type="button" class="sec" id="kCancel">취소</button><button type="button" id="kGo" ${on.length ? '' : 'disabled'}>${S.dup ? '그래도 ' : ''}${won(on.length)}줄 ${pk === 'inbound_plan' ? '입고예정으로 저장' : pk === 'inbound_actual' ? '실입고로 저장' : '반영하기'}</button></div></div>`;
  }
  function sheetPick(S) {
    if (!S.parsed || !(S.parsed.sheets || []).length || S.parsed.sheets.length < 2) return '';
    return `<div class="kgrp"><span class="klbl">읽은 탭</span><div class="kbtns">${S.parsed.sheets.map(n => `<button type="button" class="kloc ${n === S.parsed.sheet ? 'on' : ''}" data-ksheet="${e(n)}">${e(n)}</button>`).join('')}</div></div>`;
  }
  function colPick(S) {
    const P = S.parsed; if (!P || !P.rows) return '';
    const rows = P.rows.filter(r => (r || []).some(c => String(c ?? '').trim())).slice(0, 6); if (!rows.length) return '';
    const width = Math.min(12, Math.max(...rows.map(r => r.length)));
    const pick = S.pick || {}; const prodCol = pick.prod ?? P.prod, qtyCol = pick.qty ?? P.qty;
    const auto = !(S.lines.length && S.lines.some(l => l.q != null));
    return `<details class="kcols" ${auto || S.colOpen ? 'open' : ''}><summary>칸 직접 고르기${auto ? ' — 자동으로 못 찾았어요, 상품 칸과 수량 칸을 눌러 주세요' : ''}</summary><div class="tw"><table class="raw kraw"><thead><tr>${Array.from({ length: width }, (_, c) => `<th><div class="kcb"><button type="button" class="kmini ${prodCol === c ? 'on' : 'sec'}" data-kcol="prod:${c}">상품</button><button type="button" class="kmini ${qtyCol === c ? 'on' : 'sec'}" data-kcol="qty:${c}">수량</button></div></th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${Array.from({ length: width }, (_, c) => `<td>${e(String(r[c] ?? '').slice(0, 30))}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`;
  }
  async function enrich(pk) {
    const S = st(pk); const ix = await prodIndex(); let sm = {}; try { sm = S.loc ? await A.stockMap([S.loc]) : {}; } catch (x) { sm = {}; }
    for (const l of S.lines) {
      const p = ix.find(l); l.pid = p ? p.id : ''; if (p && !l.name) l.name = p.name;
      l.cur = p ? (sm[p.id + '_' + S.loc] || 0) : 0; const q = l.q;
      const tags = [];
      if (!p) tags.push([l.bc ? '새 상품 (자동 등록)' : '바코드 없는 새 상품 (자동 등록)', 'near']);
      if (q == null || q === '' || isNaN(q)) { tags.push(['수량 없음 — 넣거나 빼 주세요', 'low']); l.after = null; }
      else {
        const n = Number(q);
        if (S.kind === 'ADJ') l.after = n; else if (S.kind === 'IN') l.after = l.cur + n; else l.after = l.cur - n;
        if (n === 0) tags.push(['0개', 'pb']); if (n < 0) tags.push(['음수', 'near']);
        if ((S.kind === 'OUT' || S.kind === 'MOVE') && l.after < 0) tags.push([`재고 부족 (현재 ${won(l.cur)})`, 'near']);
        if (S.kind === 'ADJ' && n !== l.cur) tags.push([`차이 ${n - l.cur > 0 ? '+' : ''}${won(n - l.cur)}`, 'pb']);
      }
      l.tags = tags; l.w = tags.filter(t => t[1] !== 'ok').map(t => t[0]).join(', ');
      if (q == null || q === '' || isNaN(q)) l.on = false;
    }
  }
  async function loadFile(pk, file, mode, pick) {
    const S = st(pk); S.msg = ''; S.file = file; S.err2 = '';
    try {
      const r = await readInput(file, mode, pick); S.parsed = r; S.readLine = r.readLine; S.warns = [...(r.sheetWarns || []), ...(r.warns || [])];
      S.lines = linesFrom(r, mode); S.fileName = file.name; S.hash = r.hash; S.dup = await findDup(r.hash);
      const valid = S.lines.filter(l => l.q != null).length;
      if (!valid) S.err2 = r.err || '상품·수량 줄을 찾지 못했어요. 아래 "칸 직접 고르기"에서 상품 칸과 수량 칸을 눌러 주세요.';
    } catch (x) { S.err2 = '파일을 읽지 못했어요: ' + x.message; S.lines = []; S.parsed = null; }
    await enrich(pk);
  }
  async function loadText(pk, text, mode, pick) {
    const S = st(pk); S.msg = ''; S.err2 = ''; const X = await A.xlsx(); PZ().setXLSX(X);
    const r = PZ().parseText(text, mode, pick); S.parsed = r; S.readLine = r.readLine; S.warns = r.warns || []; S.lines = linesFrom(r, mode); S.fileName = '붙여넣기'; S.hash = ''; S.dup = null; S.text = text; S.file = null;
    if (!S.lines.filter(l => l.q != null).length) S.err2 = r.err || '상품·수량 줄을 찾지 못했어요. "칸 직접 고르기"에서 골라 주세요.';
    await enrich(pk);
  }
  function modeOf(kind) { return kind === 'ADJ' ? 'count' : kind === 'MOVE' ? 'move' : kind === 'OUT' ? 'out' : kind === 'plan' ? 'plan' : 'count'; }
  async function applyLines(pk) {
    const S = st(pk); const lines = S.lines.filter(l => l.on && l.q != null && !isNaN(l.q));
    const F = f(); const id = 'u' + sid(); const M = me();
    const ref = F.doc(F.db, 'uploadFiles', id);
    await F.setDoc(ref, { fileName: S.fileName || '손입력', hash: S.hash || '', kind: S.kind, loc: S.loc, to: S.kind === 'MOVE' ? S.to : null, rows: lines.length, applied: 0, failed: 0, status: 'applying', uid: M.uid, userName: M.name || M.email || '', createdAt: F.serverTimestamp(), lines: [] });
    const out = []; let ok = 0, fail = 0; const warns = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]; const rec = { n: l.name || l.bc, bc: l.bc || '', q: Number(l.q) };
      try {
        let pid = l.pid; if (!pid) { const p = await makeProduct(l); pid = p.id; }
        rec.p = pid;
        const r = await doTx({ type: S.kind, productId: pid, loc: S.loc, to: S.to, qty: Number(l.q), note: `${S.fileName || '손입력'}${l.note ? ' ' + l.note : ''}`.slice(0, 200), txId: `${id}_${i}`, file: id });
        rec.tx = r.id; if (r.warn) { rec.w = r.warn; warns.push(`${rec.n}: ${r.warn}`); } ok++;
      } catch (x) { rec.err = x.code === 'permission-denied' ? '권한 없음' : x.message; fail++; }
      out.push(rec);
      const b = $('#kGo'); if (b) b.textContent = `반영 중… ${i + 1}/${lines.length}`;
    }
    await F.updateDoc(ref, { status: 'done', applied: ok, failed: fail, lines: out, finishedAt: F.serverTimestamp() });
    return { id, ok, fail, warns, errs: out.filter(r => r.err).map(r => `${r.n}: ${r.err}`) };
  }
  function resetPrev(S) { S.lines = []; S.parsed = null; S.err2 = ''; S.dup = null; S.fileName = ''; S.hash = ''; S.pick = null; S.readLine = ''; S.warns = []; S.file = null; S.text = ''; }
  function upAfter(pk) {
    const S = st(pk); const rer = () => A.render();
    $$('[data-kkind]').forEach(b => b.onclick = () => { S.kind = b.dataset.kkind; S.msg = ''; resetPrev(S); rer(); });
    $$('[data-kloc]').forEach(b => b.onclick = async () => { S.loc = b.dataset.kloc; if (S.lines.length) await enrich(pk); rer(); });
    $$('[data-kto]').forEach(b => b.onclick = async () => { S.to = b.dataset.kto; rer(); });
    bindUpload('k', pk, () => modeOf(S.kind), () => S.kind);
    bindHand('k', pk);
    bindPreview(pk, async () => {
      const b = $('#kGo'); b.disabled = true;
      try { const r = await applyLines(pk); resetPrev(S); S.openFile = r.id; flash(pk, `${KIND[S.kind]} ${r.ok}줄 반영했어요${r.fail ? ` · 실패 ${r.fail}줄: ${r.errs.slice(0, 3).join(' / ')}` : ''}${r.warns.length ? ` · 경고: ${r.warns.slice(0, 5).join(' / ')}` : ''}`, r.fail > 0); }
      catch (x) { flash(pk, '반영 실패: ' + x.message, true); }
      rer();
    });
    bindFileCard((m, err, id) => { flash(pk, m, err); S.openFile = id; rer(); });
  }
  function bindUpload(p, pk, modeFn, tplKey) {
    const S = st(pk);
    const fi = $('#' + p + 'File'); if (fi) fi.onchange = async () => { const file = fi.files[0]; if (!file) return; S.pick = null; await loadFile(pk, file, modeFn()); A.render(); };
    const tp = $('#' + p + 'Tpl'); if (tp) tp.onclick = () => template(typeof tplKey === 'function' ? tplKey() : tplKey);
    const pg = $('#' + p + 'PasteGo'); if (pg) pg.onclick = async () => { const t = $('#' + p + 'Paste').value; if (!t.trim()) return; S.pick = null; await loadText(pk, t, modeFn()); A.render(); };
    const drop = document.querySelector('.kdrop'); if (drop && fi) { drop.ondragover = ev => { ev.preventDefault(); drop.classList.add('kover'); }; drop.ondragleave = () => drop.classList.remove('kover'); drop.ondrop = async ev => { ev.preventDefault(); drop.classList.remove('kover'); const file = ev.dataTransfer.files[0]; if (file) { S.pick = null; await loadFile(pk, file, modeFn()); A.render(); } }; }
    S.modeFn = modeFn;
  }
  function bindPreview(pk, go) {
    const S = st(pk);
    $$('[data-kq]').forEach(i => i.onchange = async () => { const l = S.lines[+i.dataset.kq]; l.q = i.value === '' ? null : Number(i.value); if (l.q != null && !isNaN(l.q)) l.on = true; await enrich(pk); A.render(); });
    $$('[data-kon]').forEach(b => b.onclick = () => { const l = S.lines[+b.dataset.kon]; l.on = !l.on; A.render(); });
    $$('[data-ksheet]').forEach(b => b.onclick = async () => { S.pick = { sheet: b.dataset.ksheet }; if (S.file) await loadFile(pk, S.file, S.modeFn(), S.pick); A.render(); });
    $$('[data-kcol]').forEach(b => b.onclick = async () => { const [k, c] = b.dataset.kcol.split(':'); S.pick = { ...(S.pick || {}), sheet: S.parsed && S.parsed.sheet, [k]: Number(c) }; S.colOpen = 1; if (S.file) await loadFile(pk, S.file, S.modeFn(), S.pick); else if (S.text) await loadText(pk, S.text, S.modeFn(), S.pick); A.render(); });
    const c = $('#kCancel'); if (c) c.onclick = () => { resetPrev(S); S.msg = '취소했어요. 재고는 그대로예요.'; S.err = false; A.render(); };
    const g = $('#kGo'); if (g) g.onclick = go;
  }
  function bindHand(p, pk) {
    const S = st(pk); const q = $('#' + p + 'HQ'), box = $('#' + p + 'HSug'); if (!q) return;
    let ix = null, picked = null;
    const show = async () => { ix ||= await prodIndex(); const s = norm(q.value); picked = null; if (!s) { box.innerHTML = ''; return; }
      const hit = ix.list.filter(x => [x.name, x.sku, x.barcode, x.id].some(v => norm(v).includes(s))).slice(0, 8);
      box.innerHTML = hit.map(x => `<button type="button" class="sec kmini" data-kpick="${e(x.id)}">${e(x.name)} <span class="muted">${e(x.barcode || x.sku || '')}</span></button>`).join('') + `<span class="muted">${hit.length ? '' : '없는 상품이면 그대로 추가하면 새 상품으로 등록돼요'}</span>`;
      box.querySelectorAll('[data-kpick]').forEach(b => b.onclick = () => { picked = ix.list.find(x => x.id === b.dataset.kpick); q.value = picked.name; box.innerHTML = `<span class="badge ok">${e(picked.name)} 선택됨</span>`; });
    };
    q.oninput = show;
    $('#' + p + 'HAdd').onclick = async () => {
      const name = q.value.trim(); const n = $('#' + p + 'HN').value; if (!name) return;
      const pp = picked || null; const isBc = /^\d{8,14}$/.test(name);
      S.lines.push({ bc: pp ? (pp.barcode || '') : (isBc ? name : ''), name: pp ? pp.name : (isBc ? '' : name), sku: pp ? pp.sku : '', q: n === '' ? null : Number(n), on: true });
      if (!S.fileName) S.fileName = '손입력'; st('hand_' + p).open = 1; await enrich(pk); A.render();
    };
  }

  // ---------- 입고 확인 (입고예정·실입고 따로, 서버 저장) ----------
  const IB = 'inbound';
  async function planDoc(loc) { const F = f(); const s = await F.getDoc(F.doc(F.db, 'inboundPlans', 'open_' + loc)); return s.exists() ? s.data() : null; }
  async function savePlan(loc, d) { const F = f(); const M = me(); await F.setDoc(F.doc(F.db, 'inboundPlans', 'open_' + loc), { ...d, loc, status: 'open', updatedBy: M.name || M.email || '', uid: M.uid, updatedAt: F.serverTimestamp() }); }
  async function inboundPage() {
    const S = st(IB); const { w } = await places(); const cur = A.curLoc && A.curLoc();
    if (!S.loc || !w.some(l => l.id === S.loc)) S.loc = (w.find(l => l.id === cur) || w[0] || {}).id || '';
    let plan = null; try { plan = S.loc ? await planDoc(S.loc) : null; } catch (x) { S.msg = '입고예정을 불러오지 못했어요: ' + x.message; S.err = true; }
    S.plan = plan; const items = plan ? plan.items || [] : [];
    const ix = await prodIndex(); const sm = await A.stockMap([S.loc]);
    const rows = items.map((x, i) => { const p = ix.find(x); const d = x.actual == null ? null : x.actual - (x.plan || 0); return { ...x, i, p, cur: p ? sm[p.id + '_' + S.loc] || 0 : 0, d }; });
    const nPlan = rows.filter(r => r.plan != null).length, nAct = rows.filter(r => r.actual != null).length;
    const same = rows.filter(r => r.actual != null && r.plan != null && r.d === 0).length, diff = rows.filter(r => r.actual != null && r.plan != null && r.d !== 0).length, extra = rows.filter(r => r.plan == null && r.actual != null).length, miss = rows.filter(r => r.plan != null && r.actual == null).length;
    const files = await recentFiles('IN', 10);
    const mode = S.box || '';
    return `<div class="card kit"><h3>입고 확인</h3><p class="muted">입고예정과 실입고(실제로 받은 수량)를 따로 올려요. 순서는 상관없고, 다른 직원·다른 기기에서도 같은 내용이 보여요. 확정하면 실입고 수량만큼 재고가 늘어요.</p>
      ${S.msg ? `<div class="${S.err ? 'err' : 'msg'}" id="kMsg">${e(S.msg)}</div>` : ''}
      <div class="kgrp"><span class="klbl">매장·창고</span>${locBtns(w, S.loc, 'kloc')}</div>
      <div class="kbig"><button type="button" id="ibPlanBtn" class="${mode === 'plan' ? 'on' : ''}">입고예정 올리기<span>${nPlan ? won(nPlan) + '종 올라와 있음' : '아직 없음'}</span></button><button type="button" id="ibActBtn" class="${mode === 'actual' ? 'on' : ''}">실입고(실재고) 올리기<span>${nAct ? won(nAct) + '종 올라와 있음' : '아직 없음'}</span></button></div>
      ${mode ? `<div class="kbox"><h4>${mode === 'plan' ? '입고예정' : '실입고'} 올리기</h4>
        <p class="k-kind-hint">올리기 전에 콜라보 상품인지 상설 상품인지 골라 주세요. 안 골라도 올리기는 막을 수 없어요.</p>
        <div class="k-kind"><button type="button" class="col ${S.goods === 'collab' ? 'on' : ''}" data-kgoods="collab">콜라보 상품</button><button type="button" class="reg ${S.goods === 'regular' ? 'on' : ''}" data-kgoods="regular">상설 상품</button></div>
        ${uploadBox('ib', mode)}${handBox('ib')}</div>` : ''}
      </div>${previewCard(IB + '_' + mode)}
      ${rows.length ? `<div class="card kcmp"><h3>비교 <span class="su">${plan.planFile ? '예정: ' + e(plan.planFile) : ''}${plan.actFile ? ' · 실입고: ' + e(plan.actFile) : ''} · ${e(plan.updatedBy || '')} ${fmtTs(plan.updatedAt)}</span></h3>
        <p>${won(rows.length)}종 · 일치 ${same} · 차이 ${diff} · 예정에 없던 상품 ${extra} · 아직 안 들어옴 ${miss}</p>
        <div class="tw"><table class="rs"><thead><tr><th>상품</th><th class="n">예정</th><th class="n">실입고</th><th class="n">차이</th><th class="n">현재고</th><th></th></tr></thead><tbody>${rows.map(r => `<tr class="${r.d ? 'near' : ''}">${td('상품', `<b>${e(r.name || r.bc)}</b> <span class="muted">${e(r.bc || '')}${r.p ? '' : ' · 새 상품'}</span> ${r.goods === 'collab' ? '<span class="ibs-badge col">콜라보</span>' : r.goods === 'regular' ? '<span class="ibs-badge reg">상설</span>' : '<span class="ibs-badge none">구분 없음</span>'}`)}${td('예정', r.plan == null ? '-' : won(r.plan), 'n')}${td('실입고', `<input class="kqin" type="number" inputmode="numeric" data-ibact="${r.i}" value="${r.actual ?? ''}">`, 'n')}${td('차이', r.d == null ? (r.plan != null ? '<span class="badge pb">미입고</span>' : '-') : `<b class="${r.d ? 'bad' : ''}">${r.d > 0 ? '+' : ''}${won(r.d)}</b>`, 'n')}${td('현재고', won(r.cur), 'n')}${td('', `<button type="button" class="sec kmini" data-ibdel="${r.i}">빼기</button>`)}</tr>`).join('')}</tbody></table></div>
        <div class="kbar"><p>${nAct ? `실입고 ${won(nAct)}종을 재고에 넣어요` : '실입고를 올리면 확정할 수 있어요'}${miss ? ` · 미입고 ${miss}종은 넣지 않아요` : ''}</p><button type="button" class="sec" id="ibClear">입고예정·실입고 비우기</button><button type="button" id="ibPlanGo" class="sec" ${nPlan ? '' : 'disabled'}>예정 수량대로 확정</button><button type="button" id="ibGo" ${nAct ? '' : 'disabled'}>실입고 수량으로 입고 확정</button></div></div>` : ''}
      ${fileCard(files, '확정한 입고 기록', S.openFile)}`;
  }
  inboundPage.after = () => {
    const S = st(IB); const rer = () => A.render();
    $$('[data-kloc]').forEach(b => b.onclick = () => { S.loc = b.dataset.kloc; S.msg = ''; rer(); });
    $('#ibPlanBtn').onclick = () => { S.box = S.box === 'plan' ? '' : 'plan'; rer(); };
    $('#ibActBtn').onclick = () => { S.box = S.box === 'actual' ? '' : 'actual'; rer(); };
    $$('[data-kgoods]').forEach(b => b.onclick = () => { S.goods = b.dataset.kgoods; rer(); });
    const mode = S.box;
    if (mode) {
      const pk = IB + '_' + mode; const P = st(pk); P.kind = 'IN'; P.loc = S.loc;
      bindUpload('ib', pk, () => mode, mode); bindHand('ib', pk);
      bindPreview(pk, async () => {
        const items = (S.plan && S.plan.items || []).map(x => ({ ...x }));
        const key = x => digits(x.bc) || norm(x.name);
        // 같은 파일 안의 같은 상품은 더하고, 이미 올라와 있던 수량은 이 파일 값으로 바꿈(다시 올려도 두 번 더해지지 않음)
        const sum = new Map();
        for (const l of P.lines.filter(l => l.on && l.q != null && !isNaN(l.q))) { const k = key(l); const o = sum.get(k) || { bc: l.bc || '', name: l.name || '', q: 0 }; o.q += Number(l.q); if (!o.name && l.name) o.name = l.name; sum.set(k, o); }
        for (const [k, l] of sum) {
          let t = items.find(x => key(x) === k);
          if (!t) { t = { bc: l.bc, name: l.name, plan: null, actual: null, goods: S.goods || '' }; items.push(t); }
          if (!t.name && l.name) t.name = l.name;
          if (S.goods) t.goods = S.goods;
          else if (t.goods == null) t.goods = '';
          if (mode === 'plan') t.plan = l.q; else t.actual = l.q;
        }
        const d = { items, planFile: (S.plan && S.plan.planFile) || '', actFile: (S.plan && S.plan.actFile) || '', createdAt: (S.plan && S.plan.createdAt) || f().serverTimestamp() };
        if (mode === 'plan') d.planFile = P.fileName || '손입력'; else d.actFile = P.fileName || '손입력';
        try { await savePlan(S.loc, d); resetPrev(P); S.box = ''; const kindLbl = S.goods === 'collab' ? '콜라보로 구분해서 ' : S.goods === 'regular' ? '상설로 구분해서 ' : '구분을 고르지 않아 구분 없음으로 '; flash(IB, `${mode === 'plan' ? '입고예정' : '실입고'}을 ${kindLbl}저장했어요. 다른 기기에서도 보여요.`); }
        catch (x) { flash(IB, '저장 실패: ' + x.message, true); }
        rer();
      });
    }
    const keep = ({ items, planFile, actFile, createdAt }) => ({ items, planFile: planFile || '', actFile: actFile || '', createdAt: createdAt || f().serverTimestamp() });
    $$('[data-ibact]').forEach(i => i.onchange = async () => { try { const items = S.plan.items.map(x => ({ ...x })); items[+i.dataset.ibact].actual = i.value === '' ? null : Math.round(Number(i.value)); await savePlan(S.loc, keep({ ...S.plan, items })); } catch (x) { flash(IB, '저장 실패: ' + x.message, true); } rer(); });
    $$('[data-ibdel]').forEach(b => b.onclick = async () => { try { const items = S.plan.items.filter((x, j) => j !== +b.dataset.ibdel); await savePlan(S.loc, keep({ ...S.plan, items })); } catch (x) { flash(IB, '저장 실패: ' + x.message, true); } rer(); });
    const clr = $('#ibClear'); if (clr) clr.onclick = async () => { if (!confirm('올려 둔 입고예정·실입고를 비울까요? (재고는 그대로예요)')) return; try { await f().deleteDoc(f().doc(f().db, 'inboundPlans', 'open_' + S.loc)); flash(IB, '비웠어요. 재고는 그대로예요.'); } catch (x) { flash(IB, '비우기 실패: ' + x.message, true); } rer(); };
    const conf = async byPlan => {
      const items = (S.plan.items || []).filter(x => (byPlan ? x.plan : x.actual) != null && !isNaN(byPlan ? x.plan : x.actual));
      const pk = IB + '_go'; const P = st(pk); resetPrev(P); P.kind = 'IN'; P.loc = S.loc;
      P.lines = items.map(x => ({ bc: x.bc, name: x.name, q: byPlan ? x.plan : x.actual, on: true })); P.fileName = '입고 확인 ' + ([S.plan.actFile, S.plan.planFile].filter(Boolean).join(' / ') || '');
      await enrich(pk); P.lines.forEach(l => { if (l.q != null) l.on = true; });
      try { const r = await applyLines(pk); await f().deleteDoc(f().doc(f().db, 'inboundPlans', 'open_' + S.loc)); S.openFile = r.id; flash(IB, `입고 확정 ${r.ok}종${r.fail ? ` · 실패 ${r.fail}종: ${r.errs.slice(0, 3).join(' / ')}` : ''}. 아래 기록에서 통째로 되돌리거나 줄만 지울 수 있어요.`, r.fail > 0); }
      catch (x) { flash(IB, '입고 확정 실패: ' + x.message, true); }
      rer();
    };
    const go = $('#ibGo'); if (go) go.onclick = async () => { go.disabled = true; go.textContent = '확정 중…'; await conf(false); };
    const pg = $('#ibPlanGo'); if (pg) pg.onclick = async () => { pg.disabled = true; await conf(true); };
    bindFileCard((m, err, id) => { flash(IB, m, err); S.openFile = id; rer(); });
  };

  // ---------- 업로드 기록 ----------
  async function filesPage() {
    const S = st('files'); const list = await recentFiles('', 60);
    return `<div class="card"><h3>업로드 기록</h3><p class="muted">누가·언제·어떤 파일을 올렸는지 남아요. 잘못 올린 파일은 통째로 되돌리고, 문제 줄만 지울 수도 있어요.</p>${S.msg ? `<div class="${S.err ? 'err' : 'msg'}" id="kMsg">${e(S.msg)}</div>` : ''}</div>${fileCard(list, '올린 파일', S.openFile)}`;
  }
  filesPage.after = () => { const S = st('files'); bindFileCard((m, err, id) => { flash('files', m, err); S.openFile = id; A.render(); }); };

  // ---------- 손입력 (입출고 등록) ----------
  async function entryPage(pr) {
    const S = st('entry'); const { w, all } = await places(); const cur = A.curLoc && A.curLoc();
    if (pr && pr.get && pr.get('type') && !S.typeSet) { S.type = pr.get('type'); S.typeSet = 1; }
    S.type ||= 'IN'; if (!S.loc || !w.some(l => l.id === S.loc)) S.loc = (w.find(l => l.id === cur) || w[0] || {}).id || '';
    if (S.type === 'MOVE' && (!S.to || S.to === S.loc)) S.to = (all.find(l => l.id !== S.loc) || {}).id || '';
    const ix = await prodIndex(); const p = S.pid ? ix.list.find(x => x.id === S.pid) : null; let curQ = null;
    if (p) { const sm = await A.stockMap([S.loc]); curQ = sm[p.id + '_' + S.loc] || 0; }
    return `<div class="card kit kentry"><h3>입출고 등록</h3>${S.msg ? `<div class="${S.err ? 'err' : 'msg'}" id="kMsg">${e(S.msg)}</div>` : ''}
      <div class="kgrp"><span class="klbl">유형</span><div class="kbtns">${['IN', 'OUT', 'MOVE', 'ADJ'].map(k => `<button type="button" class="kloc ${S.type === k ? 'on' : ''}" data-etype="${k}">${k === 'ADJ' ? '실사(재고 맞추기)' : TXT[k]}</button>`).join('')}</div></div>
      <div class="kgrp"><span class="klbl">${S.type === 'MOVE' ? '보내는 곳' : '매장·창고'}</span>${locBtns(w, S.loc, 'kloc')}</div>
      ${S.type === 'MOVE' ? `<div class="kgrp"><span class="klbl">받는 곳</span>${locBtns(all, S.to, 'kto', S.loc)}</div>` : ''}
      <label>상품 찾기<input id="eQ" value="${e(p ? p.name : (S.newName || ''))}" placeholder="상품명·바코드·SKU (없으면 새 상품으로 등록돼요)" autocomplete="off"></label>
      <div class="ksug" id="eSug">${p ? `<span class="badge ok">${e(p.name)} · 현재고 ${won(curQ)}</span>` : ''}</div>
      <div class="row"><label>${S.type === 'ADJ' ? '실사 수량(맞출 재고)' : '수량'}<input id="eN" type="number" inputmode="numeric" value="${e(S.n ?? '')}"></label><label>메모<input id="eNote" placeholder="예: 거래처, 사유" value="${e(S.note || '')}"></label></div>
      <button type="button" id="eSave" class="kwide">등록</button></div>`;
  }
  entryPage.after = () => {
    const S = st('entry'); const rer = () => A.render();
    $$('[data-etype]').forEach(b => b.onclick = () => { S.type = b.dataset.etype; S.msg = ''; rer(); });
    $$('[data-kloc]').forEach(b => b.onclick = () => { S.loc = b.dataset.kloc; rer(); });
    $$('[data-kto]').forEach(b => b.onclick = () => { S.to = b.dataset.kto; rer(); });
    let ix = null; const q = $('#eQ'), box = $('#eSug');
    q.oninput = async () => { ix ||= await prodIndex(); S.pid = ''; S.newName = q.value; const s = norm(q.value); if (!s) { box.innerHTML = ''; return; }
      const hit = ix.list.filter(x => [x.name, x.sku, x.barcode, x.id].some(v => norm(v).includes(s))).slice(0, 8);
      box.innerHTML = hit.map(x => `<button type="button" class="sec kmini" data-epick="${e(x.id)}">${e(x.name)} <span class="muted">${e(x.barcode || x.sku || '')}</span></button>`).join('') + (hit.length ? '' : '<span class="muted">찾는 상품이 없어요. 그대로 등록하면 새 상품으로 만들어요.</span>');
      box.querySelectorAll('[data-epick]').forEach(b => b.onclick = () => { S.pid = b.dataset.epick; S.n = $('#eN').value; S.note = $('#eNote').value; rer(); }); };
    $('#eSave').onclick = async () => {
      const n = $('#eN').value; S.n = n; S.note = $('#eNote').value; const btn = $('#eSave');
      if (n === '' || isNaN(Number(n))) { flash('entry', '수량을 넣어 주세요', true); return rer(); }
      btn.disabled = true;
      try {
        let pid = S.pid; if (!pid) { const name = q.value.trim(); if (!name) { flash('entry', '상품을 찾아 골라 주세요', true); return rer(); } const isBc = /^\d{8,14}$/.test(name); const it = { bc: isBc ? name : '', name: isBc ? '' : name, sku: name }; const ex = (await prodIndex()).find(it); const p = ex || await makeProduct({ bc: it.bc, name: it.name }); pid = p.id; }
        const r = await doTx({ type: S.type, productId: pid, loc: S.loc, to: S.to, qty: Math.round(Number(n)), note: S.note });
        flash('entry', `${TXT[S.type]} 등록했어요 (재고 ${won(r.before)} → ${won(r.after)})${r.warn ? ' · 경고: ' + r.warn : ''}`, false); S.pid = pid; S.n = ''; S.note = '';
      } catch (x) { flash('entry', (x.code === 'permission-denied' ? '권한이 없습니다' : x.message), true); }
      rer();
    };
  };

  // ---------- 이력 (수정·삭제) ----------
  async function txList(from, to, n = 1000) {
    const F = f(); const C = F.collection(F.db, 'transactions'); const ids = (await A.locs()).map(l => l.id); const all = A.canAll();
    let q;
    if (from || to) { const w = [F.where('bizDate', '>=', from || '2000-01-01'), F.where('bizDate', '<=', to || '2999-12-31')]; if (!all) { if (!ids.length) return []; w.unshift(F.where('locs', 'array-contains-any', ids.slice(0, 30))); } q = F.query(C, ...w, F.orderBy('bizDate', 'desc'), F.limit(n)); }
    else { if (!all && !ids.length) return []; q = all ? F.query(C, F.orderBy('createdAt', 'desc'), F.limit(n)) : F.query(C, F.where('locs', 'array-contains-any', ids.slice(0, 30)), F.orderBy('createdAt', 'desc'), F.limit(n)); }
    return (await F.getDocs(q)).docs.map(d => ({ id: d.id, ...d.data() }));
  }
  async function historyPage(pr) {
    const S = st('hist'); const q = (pr.get('q') || '').toLowerCase(), t = pr.get('type') || '', from = pr.get('from') || '', to = pr.get('to') || '';
    let rows = await txList(from, to);
    rows = rows.filter(r => (!q || (String(r.productName) + r.sku).toLowerCase().includes(q)) && (!t || r.type === t));
    const L = A.locName || (x => x);
    const sign = r => r.type === 'OUT' ? -r.qty : r.type === 'UNDO' ? (r.fromLoc && !r.toLoc ? -r.qty : r.qty) : r.qty;
    return `<div class="card"><form class="row" id="hf"><label>상품<input name="q" value="${e(q)}"></label><label>유형<select name="type"><option value="">전체</option>${Object.entries(TXT).map(([k, v]) => `<option value="${k}" ${k === t ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label>업무일자 시작<input type="date" name="from" value="${e(from)}"></label><label>업무일자 종료<input type="date" name="to" value="${e(to)}"></label><button>조회</button><button type="button" class="sec" id="hx">CSV</button></form><p class="muted">잘못 넣은 기록은 [수정]·[삭제]로 고쳐요. 삭제하면 재고도 되돌리고, 취소 기록이 남아요.</p>${S.msg ? `<div class="${S.err ? 'err' : 'msg'}" id="kMsg">${e(S.msg)}</div>` : ''}</div>
      <div class="card"><p class="muted">${won(rows.length)}건${rows.length > 300 ? ' (300건 표시)' : ''}</p><div class="tw"><table class="rs khist"><thead><tr><th>업무일자</th><th>유형</th><th>상품</th><th>위치</th><th class="n">수량</th><th class="n">재고</th><th>담당</th><th>메모</th><th></th></tr></thead><tbody>${rows.slice(0, 300).map(r => `<tr class="${r.canceled ? 'kdel' : ''}" data-txrow="${e(r.id)}">${td('업무일자', `<span class="nw">${e(r.bizDate || '')}</span><br><span class="muted">${fmtTs(r.createdAt)}</span>`)}${td('유형', `<span class="badge ${r.type}">${TXT[r.type] || r.type}</span>${r.canceled ? ' <span class="badge low">취소됨</span>' : ''}`)}${td('상품', `${e(r.productName)} <span class="muted">${e(r.sku)}</span>`)}${td('위치', r.fromLoc && r.toLoc ? `${e(L(r.fromLoc))} → ${e(L(r.toLoc))}` : e(L(r.fromLoc || r.toLoc)))}${td('수량', (sign(r) > 0 ? '+' : '') + won(sign(r)), 'n')}${td('재고', `${won(r.before)}→${won(r.after)}`, 'n')}${td('담당', e(r.userName))}${td('메모', e(r.note))}${td('', r.canceled || r.type === 'UNDO' ? '' : `<span class="nw"><button type="button" class="sec kmini" data-txed="${e(r.id)}">수정</button> <button type="button" class="sec kmini" data-txdel="${e(r.id)}">삭제</button></span>`)}</tr>${S.edit === r.id ? `<tr class="kedit"><td colspan="9"><div class="row"><label>${r.type === 'ADJ' ? '맞출 재고' : '수량'}<input id="txN" type="number" inputmode="numeric" value="${r.type === 'ADJ' ? r.after : r.qty}"></label><label>메모<input id="txNote" value="${e(r.note)}"></label><button type="button" id="txSave">고친 내용으로 저장</button><button type="button" class="sec" id="txCancel">닫기</button></div></td></tr>` : ''}`).join('')}</tbody></table></div></div>`;
  }
  historyPage.after = (pr) => {
    const S = st('hist'); const rer = () => A.render();
    $('#hf').onsubmit = ev => { ev.preventDefault(); location.hash = '#/history?' + new URLSearchParams([...new FormData(ev.target)]).toString(); };
    $('#hx').onclick = async () => { const fm = $('#hf'); const rows = await txList(fm.from.value, fm.to.value, 5000); const L = A.locName || (x => x); A.download('history.csv', [['업무일자', '처리 시각(KST)', '유형', 'SKU', '상품명', '출발', '도착', '수량', '전', '후', '담당', '메모', '취소됨'], ...rows.map(r => [r.bizDate || '', fmtTs(r.createdAt), TXT[r.type] || r.type, r.sku, r.productName, L(r.fromLoc) || '', L(r.toLoc) || '', r.qty, r.before, r.after, r.userName, r.note, r.canceled ? 'Y' : ''])]); };
    $$('[data-txdel]').forEach(b => b.onclick = async () => { if (!confirm('이 기록을 삭제할까요? 재고도 되돌려요.')) return; b.disabled = true; try { await undoTx(b.dataset.txdel, '이력에서 삭제'); flash('hist', '삭제했어요. 재고도 되돌렸어요.'); } catch (x) { flash('hist', '삭제 실패: ' + x.message, true); } S.edit = ''; rer(); });
    $$('[data-txed]').forEach(b => b.onclick = () => { S.edit = b.dataset.txed; rer(); });
    const c = $('#txCancel'); if (c) c.onclick = () => { S.edit = ''; rer(); };
    const sv = $('#txSave'); if (sv) sv.onclick = async () => {
      sv.disabled = true; const id = S.edit; const F = f();
      try {
        const r = (await F.getDoc(F.doc(F.db, 'transactions', id))).data(); const n = Math.round(Number($('#txN').value)); if (isNaN(n)) throw Error('수량을 넣어 주세요');
        await undoTx(id, '이력에서 수정');
        const loc = r.type === 'OUT' || r.type === 'MOVE' ? r.fromLoc : r.toLoc;
        const res = await doTx({ type: r.type, productId: r.productId, loc, to: r.type === 'MOVE' ? r.toLoc : null, qty: n, note: $('#txNote').value || r.note || '', bizDate: r.bizDate });
        flash('hist', `고쳤어요 (재고 ${won(res.before)} → ${won(res.after)})${res.warn ? ' · 경고: ' + res.warn : ''}`);
      } catch (x) { flash('hist', '수정 실패: ' + x.message, true); }
      S.edit = ''; rer();
    };
  };

  // ---------- 상품 CSV·삭제 ----------
  async function importProducts(file) {
    const X = await A.xlsx(); const buf = await file.arrayBuffer(); let wb;
    if (/\.csv$/i.test(file.name)) { let t = new TextDecoder('utf-8').decode(buf); if (t.includes('\uFFFD')) t = new TextDecoder('euc-kr').decode(buf); wb = X.read(t.replace(/^\uFEFF/, ''), { type: 'string', raw: true }); }
    else wb = X.read(buf, { type: 'array' });
    const rows = PZ() ? (PZ().setXLSX(X), PZ().normalizeSheetRows(X.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: true }))) : [];
    const hi = rows.findIndex(r => r.some(c => /^(sku|barcode|name|상품명|바코드|품번)$/i.test(String(c).trim())));
    if (hi < 0) throw Error('머리글(sku, barcode, name 또는 상품명·바코드)을 찾지 못했어요. 상품 양식을 받아 써 주세요.');
    const H = rows[hi].map(c => String(c).trim().toLowerCase());
    const col = (...k) => H.findIndex(h => k.includes(h));
    const ci = { sku: col('sku', '품번', 'sku코드'), barcode: col('barcode', '바코드'), name: col('name', '상품명', '품명'), category: col('category', '카테고리', '분류'), price: col('price', '가격', '매가', '판매가', '단가'), safety: col('safety_stock', 'safetystock', '안전재고') };
    const F = f(); const ix = await prodIndex(); let n = 0, skip = 0;
    for (const r of rows.slice(hi + 1)) {
      const g = k => ci[k] >= 0 ? String(r[ci[k]] ?? '').trim() : '';
      const name = g('name'), bc = digits(g('barcode')), sku = g('sku'); if (!name && !bc && !sku) continue; if (/^\(예시\)/.test(name)) { skip++; continue; }
      const ex = ix.find({ bc, sku, name: '' }) || (sku ? ix.byCode.get(sku) : null);
      const id = ex ? ex.id : newProdId({ bc, sku, name });
      const d = { sku: sku || (ex && ex.sku) || id };
      if (bc) d.barcode = bc; if (name) d.name = name; else if (!ex) d.name = bc || sku;
      if (g('category')) d.category = g('category'); if (g('price') !== '') { const v = Number(g('price').replace(/[,원]/g, '')); if (!isNaN(v)) d.price = Math.max(0, Math.round(v)); }
      if (g('safety') !== '') { const v = parseInt(g('safety'), 10); if (!isNaN(v)) d.safetyStock = Math.max(0, v); }
      if (!ex) { d.barcode ??= ''; d.category ??= ''; d.price ??= 0; d.safetyStock ??= 0; }
      await F.setDoc(F.doc(F.db, 'products', id), d, { merge: true }); n++;
    }
    A.clearProducts && A.clearProducts();
    return { n, skip };
  }
  async function deleteProduct(id) { const F = f(); await F.deleteDoc(F.doc(F.db, 'products', id)); A.clearProducts && A.clearProducts(); }
  K.importProducts = importProducts; K.deleteProduct = deleteProduct;

  // ---------- 설치 ----------
  K.install = function (adapter) {
    A = adapter; const R = A.routes;
    R['/bulk'] = upPage('bulk'); R['/count'] = upPage('count'); R['/move'] = upPage('move'); R['/out'] = upPage('out');
    R['/inbound'] = inboundPage; R['/files'] = filesPage; R['/tx/new'] = entryPage; R['/history'] = historyPage;
    if (A.aliases) for (const [a, b] of Object.entries(A.aliases)) R[a] = R[b];
  };
  K.NAV = [['#/inbound', '입고 확인'], ['#/count', '실사(실재고)'], ['#/move', '상품 이동'], ['#/files', '업로드 기록']];
  K.state = ST; K.txt = TXT; K.prodIndex = prodIndex; K.flash = flash;
  G.SMGKit = K;
})(typeof window !== 'undefined' ? window : globalThis);
