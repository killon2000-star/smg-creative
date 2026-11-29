/* SMG 재고 파일 읽기 (온인터앱 v142 파서 이식): 아무 형식 엑셀·CSV에서 상품·수량 찾기.
   브라우저(window.SMGParse)와 ES 모듈 양쪽에서 씀. */
(function (G) {
var XLSX = G.XLSX;
const foldText = s => String(s ?? '').normalize('NFKC').replace(/\u3000/g, ' ');
function countNum(v) { const t = String(v ?? '').replace(/[₩,원\s]/g, '').replace(/(개|ea|pcs)$/i, ''); if (t === '' || t === '-') return null; const n = Number(t); return isNaN(n) ? null : n; }
function countMatchRow(r) { return r; }
function fillMerges(rows, merges = []) {
  for (const m of merges) { const v = rows[m.s.r] && rows[m.s.r][m.s.c]; if (v === '' || v == null) continue;
    for (let r = m.s.r; r <= Math.min(m.e.r, rows.length - 1); r++) { rows[r] ||= []; for (let c = m.s.c; c <= m.e.c; c++) if ((r !== m.s.r || c !== m.s.c) && (r === m.s.r || m.e.r - m.s.r < 4) && (rows[r][c] === '' || rows[r][c] == null)) rows[r][c] = v; } }
  return rows;
}
const COUNT_WORDS = ['실입고수량', '실제수량확인', '실제수량', '수량확인', '확인수량', '실제재고', '현장수량', '실재고', '실수량', '실입고', '실수령', '센수량', '실사'];
function normHead(s) { return String(s ?? '').replace(/[\s\n\r\t()（）\[\]{}:：·.\-_/]/g, '').toLowerCase(); }
function countWord(label) { const c = normHead(label); if (!c) return ''; let best = ''; for (const w of COUNT_WORDS) if (c.includes(normHead(w)) && w.length > best.length) best = w; return best; }
function cleanLabel(s) { return String(s ?? '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim(); }
function excelSerialDate(n) {
  if (typeof n !== 'number' || !isFinite(n) || n < 20000 || n > 80000) return '';
  if (typeof XLSX !== 'undefined' && XLSX.SSF && XLSX.SSF.parse_date_code) {
    const d = XLSX.SSF.parse_date_code(n);
    if (!d) return '';
    const p = x => String(x).padStart(2, '0');
    return d.y + '-' + p(d.m) + '-' + p(d.d);
  }
  return '';
}
function cellText(v) {
  if (v == null || v === '') return '';
  if (Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v)) {
    const p = x => String(x).padStart(2, '0');
    return v.getFullYear() + '-' + p(v.getMonth() + 1) + '-' + p(v.getDate());
  }
  if (typeof v === 'number' && isFinite(v)) {
    if (Math.abs(v) >= 1e11 && Math.abs(v) < 1e15) return String(Math.round(v));
    if (Math.abs(v - Math.round(v)) < 1e-9) return String(Math.round(v));
    return String(v);
  }
  const s = foldText(v).trim();
  if (/^\d+(?:\.\d+)?[eE]\+\d+$/.test(s)) {
    const n = Number(s);
    if (isFinite(n) && n >= 1e11 && n < 1e15) return String(Math.round(n));
  }
  return s;
}
function normalizeSheetRows(rows) { return (rows || []).map(r => (r || []).map(cellText)); }
function isDateCell(s) { return /^\d{4}[./-]\d{1,2}[./-]\d{1,2}$/.test(s); }
function isTimeCell(s) { return /^\d{1,2}:\d{2}(\s*[~\-～]\s*\d{1,2}:\d{2})?$/.test(s); }
function isMemoCell(s) { return /^DP\s*수량/i.test(s) || /수량\s*[:：]\s*\d/.test(s); }
function isBarcodeCell(s) { const t = cellText(s).replace(/[\s']/g, ''); return /^880\d{9,12}$/.test(t) || /^\d{12,14}$/.test(t); }
function isPlainNum(s) { return /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) || /^-?\d+(\.\d+)?$/.test(s); }
function isPrivateHead(label) { return /수령|담당|전화|연락|휴대폰|핸드폰|주소|address|phone|tel|mobile/.test(normHead(label)); }
function isPhoneCell(s) { return /(?:^|\D)01[016789][-\s]?\d{3,4}[-\s]?\d{4}(?:\D|$)/.test(String(s || '')); }
function peelQty(s) { const m = String(s ?? '').trim().match(/^(.*[가-힣A-Za-z_])\s+(\d{1,3}(?:,\d{3})+|\d{1,6})$/); return m ? { text: m[1].trim(), n: countNum(m[2]) } : { text: String(s ?? '').trim(), n: null }; }
function rowBlank(r) { return !(r || []).some(c => String(c ?? '').trim()); }
function headerish(row) {
  const cells = (row || []).map(c => String(c ?? '').trim()).filter(Boolean);
  if (cells.length < 2 || cells.some(c => isBarcodeCell(c) || isDateCell(c))) return false;
  let hits = 0;
  for (const c of cells) { const n = normHead(c); if (countWord(c) || /바코드|상품명|품명|품번|입고|거래처|상품종류|비고|예정일|수령|수량|재고|코드|갯수|^ea$|^qty$|^name$|^이름$/.test(n) || n === 'no') hits++; }
  return hits >= 2;
}
function mapLabels(labels) {
  let bc = -1, name = -1, nameKo = -1, sku = -1, idc = -1;
  labels.forEach((h, i) => {
    const n = normHead(h); if (!n || /토스/.test(n)) return;
    if (/^(상품코드|상품id|앱상품코드|pid)$/.test(n)) { idc = idc < 0 ? i : idc; return; }
    if (/바코드|barcode|ean|jan|upc|gtin/.test(n) && !/상품명|품명/.test(n)) { bc = bc < 0 ? i : bc; return; }
    if (n === '코드' && bc < 0) { bc = i; return; }
    if (/한글/.test(n) && /상품명|품명/.test(n)) nameKo = i;
    else if (/상품명|품명|제품명|품목명/.test(n) || n === '품목' || n === '이름' || n === 'name') { if (name < 0) name = i; }
    else if (/품번|^sku$/.test(n)) sku = sku < 0 ? i : sku;
  });
  if (nameKo >= 0) name = nameKo;
  if (name < 0 && sku >= 0) name = sku;
  const prod = bc >= 0 ? bc : (idc >= 0 ? idc : name);
  return { qty: -1, prod, bc, name, sku, idc, countCol: false, planCol: -1, actCol: -1 };
}
function planRank(h) {
  const n = normHead(h);
  if (!n || /실입고|dp수량|판매가|구매제한|재고/.test(n)) return 0;
  if (/판매수량/.test(n) && !/1차납품|납품/.test(n)) return 0;
  if (/1차납품|납품수량/.test(n)) return 80;
  if (n === '입고합계' || n === '입고수량합계') return 72;
  if (n === '입고수량') return 70;
  if (n === '확정수량' || n === '수원수량') return 68;
  if (n === '예정수량') return 60;
  if (n === '발주수량') return 50;
  return 0;
}
let SALE = false; // 출고·판매 파일일 때만 '판매수량'을 수량으로 인정
function actualRank(h) {
  const n = normHead(h);
  if (SALE && n && /판매수량|판매량|판매개수|판매수/.test(n) && !/판매가|금액/.test(n)) return 92;
  if (!n || /판매수량|dp수량|판매가|구매제한/.test(n)) return 0;
  if (n.includes('실입고수량')) return 100;
  if (/되돌릴수량|꺼낼수량|출고수량|이동수량/.test(n)) return 95;
  if (n.includes('실입고')) return 90;
  if (n.includes('실제수량확인')) return 85;
  if (/실재고|실제수량|실사/.test(n)) return 80;
  if (n.includes('실수량')) return 75;
  if (n === '수량개') return 70;
  return 0;
}
function genericRank(h) {
  const n = normHead(h);
  if (!n || planRank(h) || actualRank(h) || /실입고|dp수량|판매가|구매제한/.test(n)) return 0;
  if (/판매수량/.test(n) && !/1차납품|납품/.test(n)) return 0;
  if (n === '확정수량' || n === '수원수량') return 45;
  if (n === '수량' || n === '개수' || n === '갯수' || n === 'qty' || n === 'ea' || n === '입고') return 40;
  if (n === '재고' || n === '현재고' || n === '재고수량') return 25;
  return 0;
}
function catalogHead(labels) {
  const ns = labels.map(normHead);
  const hasProd = ns.some(n => /상품코드|바코드|상품명/.test(n));
  const hasQty = ns.some(n => /납품수량|예정수량|실입고|수량/.test(n));
  if (hasProd && hasQty) return false;
  return ns.some(n => /판매가|구매제한|토스상품명|pos등록/.test(n));
}
function isLabelCell(s) {
  const n = normHead(s);
  if (!n || n.length >= 30) return false;
  if (countNum(s) != null) return false;
  if (countWord(s)) return true;
  if (/^(no|번호|순번|구분)$/.test(n)) return true;
  const keys = ['바코드','상품명','품명','품번','옵션','입고','거래처','상품종류','비고','예정일','수량','재고','코드','품목','상품','갯수','개수','이름','qty','ea','name','barcode'];
  const hit = keys.filter(k => n.includes(normHead(k)));
  if (!hit.length) return false;
  // 'QR코드 키링'처럼 제목 단어가 이름 안에만 있으면 데이터 줄로 본다.
  const rest = hit.reduce((s, k) => s.split(normHead(k)).join(''), n);
  if (rest.length >= 4 && /[가-힣a-z]/i.test(rest)) return false;
  return true;
}
function rowHeaderScore(row) {
  const cells = (row || []).map(c => String(c ?? '').trim()).filter(Boolean);
  if (cells.length < 2 || cells.some(isBarcodeCell)) return 0;
  const uniq = new Set(cells.map(c => cleanLabel(c)));
  if (uniq.size < 2) return 0;
  const labels = cells.filter(isLabelCell).length;
  const nums = cells.filter(c => isPlainNum(c)).length;
  if (labels < 2 || (nums > 1 && nums >= labels)) return 0;
  return labels * 10 - nums * 3;
}
function headerTail(row) {
  const cells = (row || []).map(c => String(c ?? '').trim()).filter(Boolean);
  if (!cells.length || cells.some(isBarcodeCell) || cells.some(c => isPlainNum(c) && !isLabelCell(c))) return false;
  if (new Set(cells.map(c => cleanLabel(c))).size < 2) return false;
  return cells.every(isLabelCell);
}
function bodyNums(rows, start, col) {
  let n = 0;
  for (let i = start; i < Math.min(rows.length, start + 80); i++) {
    const v = String((rows[i] || [])[col] ?? '').trim();
    if (!v || v === '-' || isBarcodeCell(v) || isDateCell(v) || isTimeCell(v)) continue;
    if (countNum(v) != null) n++;
  }
  return n;
}
function refineQtyMap(labels, rows, start, map, mode) {
  let plan = -1, planR = 0, act = -1, actR = 0, gen = -1, genR = 0;
  labels.forEach((h, i) => {
    const nums = bodyNums(rows, start, i); if (!nums) return;
    const pr = planRank(h), ar = actualRank(h), gr = genericRank(h);
    if (ar > actR) { actR = ar; act = i; }
    if (pr > planR) { planR = pr; plan = i; }
    if (gr > genR) { genR = gr; gen = i; }
  });
  mode = mode || 'plan';
  if (plan < 0 && act < 0 && gen >= 0) { if (mode === 'plan') plan = gen; else act = gen; }
  else if (mode === 'plan' && act >= 0 && plan < 0) { plan = act; act = -1; }
  else if ((mode === 'actual' || mode === 'count' || mode === 'move') && act < 0 && plan >= 0 && gen < 0) { act = plan; plan = -1; }
  const qty = act >= 0 ? act : -1;
  return { ...map, planCol: plan, actCol: act, qty, countCol: act >= 0, planLabel: plan >= 0 ? cleanLabel(labels[plan]) : '', qtyLabel: qty >= 0 ? cleanLabel(labels[qty]) : '' };
}
function sheetScore(name, rows) {
  const peek = (rows || []).slice(0, 80);
  const header = findHeader(peek);
  if (!header) {
    const body = peek.filter(r => !rowBlank(r) && !headerish(r));
    const g = typeof guessHeaderless === 'function' ? guessHeaderless(body) : null;
    if (g && (g.bc >= 0 || g.name >= 0) && g.qty >= 0) return { score: 20 + Math.min(body.length, 20), planLabel: '', qtyLabel: '추정 수량' };
    return { score: 0 };
  }
  const map = refineQtyMap(header.labels, peek, header.end + 1, header.map, 'plan');
  const actN = map.actCol >= 0 ? bodyNums(peek, header.end + 1, map.actCol) : 0;
  const planN = map.planCol >= 0 ? bodyNums(peek, header.end + 1, map.planCol) : 0;
  const rawAct = header.labels.reduce((b, h, i) => Math.max(b, actualRank(h) && bodyNums(peek, header.end + 1, i) ? actualRank(h) : 0), 0);
  const rawPlan = header.labels.reduce((b, h, i) => Math.max(b, planRank(h) && bodyNums(peek, header.end + 1, i) ? planRank(h) : 0), 0);
  if ((header.map.bc < 0 && header.map.name < 0) || (actN + planN === 0 && rawAct + rawPlan === 0)) return { score: 0 };
  let score = rawAct * 100 + Math.min(actN, 60) + rawPlan * 10 + Math.min(planN, 40);
  if (rawAct && rawPlan) score += 500;
  const tab = normHead(name);
  if (/물류|입고/.test(tab)) score += 80;
  if (catalogHead(header.labels)) score -= 2000;
  const sale = header.labels.findIndex(h => { const n = normHead(h); return n.includes('판매수량') && !/1차납품|납품/.test(n); });
  const realAct = header.labels.findIndex(h => actualRank(h) >= 90);
  if (!SALE && sale >= 0 && bodyNums(peek, header.end + 1, sale) > 0 && (realAct < 0 || bodyNums(peek, header.end + 1, realAct) === 0)) score -= 1000;
  if (/출고정보|매대|노션/.test(tab) && !rawAct && !rawPlan) score -= 400;
  return { score, planLabel: map.planLabel, qtyLabel: map.qtyLabel };
}
function chooseSheet(list) {
  const ranked = (list || []).map(s => ({ name: s.name, rows: s.rows, sc: sheetScore(s.name, s.rows) })).filter(s => s.sc.score > 0).sort((a, b) => b.sc.score - a.sc.score);
  if (!ranked.length) return null;
  const warns = [];
  if (ranked[1] && ranked[1].sc.score >= ranked[0].sc.score * 0.85) warns.push(`다른 탭 '${ranked[1].name}'도 비슷합니다.`);
  return { name: ranked[0].name, rows: ranked[0].rows, warns, sc: ranked[0].sc };
}
function readLineText(tab, planLabel, qtyLabel) {
  const where = tab ? `'${tab}' 탭을 읽었어요` : '표를 읽었어요';
  const bits = [];
  if (planLabel) bits.push('예정 = ' + planLabel);
  if (qtyLabel) bits.push('실입고 = ' + qtyLabel);
  return where + (bits.length ? ' · ' + bits.join(' · ') : '');
}
function findHeader(rows) {
  let best = -1, bestS = 0;
  for (let i = 0; i < Math.min(rows.length, 80); i++) { const s = rowHeaderScore(rows[i]); if (s > bestS) { bestS = s; best = i; } }
  if (best < 0) {
    for (let i = 0; i < rows.length; i++) {
      if (!headerish(rows[i])) continue;
      const labels = rows[i].map(cleanLabel);
      const map = refineQtyMap(labels, rows, i + 1, mapLabels(labels));
      if (map.qty >= 0 || map.prod >= 0 || map.bc >= 0) return { start: i, end: i, labels, map };
    }
    return null;
  }
  let start = best, end = best;
  while (start > 0 && best - start < 4 && (rowHeaderScore(rows[start - 1]) > 0 || headerTail(rows[start - 1]))) start--;
  while (end + 1 < rows.length && end - start < 5 && (rowHeaderScore(rows[end + 1]) > 0 || headerTail(rows[end + 1]))) end++;
  const width = Math.max(0, ...rows.slice(start, end + 1).map(r => (r || []).length));
  const labels = Array.from({ length: width }, (_, k) => { const parts = []; for (let r = start; r <= end; r++) { const v = cleanLabel((rows[r] || [])[k] || ''); if (v && !parts.includes(v)) parts.push(v); } return parts.join(' '); });
  return { start, end, labels, map: refineQtyMap(labels, rows, end + 1, mapLabels(labels)) };
}
function guessHeaderless(dataRows) {
  const cols = Math.max(0, ...dataRows.map(r => r.length));
  const stats = [];
  for (let c = 0; c < cols; c++) {
    let n = 0, bc = 0, date = 0, time = 0, memo = 0, num = 0, sku = 0, text = 0;
    for (const r of dataRows) {
      const v = String(r[c] ?? '').trim(); if (!v || v === '-') continue; n++;
      if (isBarcodeCell(v)) bc++; else if (isDateCell(v)) date++; else if (isTimeCell(v)) time++; else if (isMemoCell(v)) memo++;
      else if (isPlainNum(v)) num++; else if (/_[0-9]{2}_|[A-Za-z]{2,}_/.test(v)) sku++; else if (/[가-힣A-Za-z]{2,}/.test(v)) text++;
    }
    stats.push({ c, n, bc, date, time, memo, num, sku, text });
  }
  const ok = s => s.n && s.date / s.n < .5 && s.time / s.n < .5 && s.memo / s.n < .5;
  const bcCol = stats.filter(s => s.bc >= 1).sort((a, b) => b.bc - a.bc)[0];
  const nameCol = stats.filter(s => ok(s) && (!bcCol || s.c !== bcCol.c) && s.sku + s.text >= 1 && s.num / Math.max(1, s.n) < .5).sort((a, b) => (b.sku * 3 + b.text) - (a.sku * 3 + a.text))[0];
  const anchor = Math.max(bcCol ? bcCol.c : -1, nameCol ? nameCol.c : -1);
  const qty = stats.filter(s => s.c > anchor && ok(s) && s.bc === 0 && s.num / Math.max(1, s.n) >= .6).sort((a, b) => a.c - b.c)[0];
  return { prod: bcCol ? bcCol.c : (nameCol ? nameCol.c : -1), qty: qty ? qty.c : -1, bc: bcCol ? bcCol.c : -1, name: nameCol ? nameCol.c : -1, countCol: false };
}
function lastFilledLabel(labels) {
  const list = labels || [];
  for (let i = list.length - 1; i >= 0; i--) if (foldText(list[i] || '').trim()) return i;
  return -1;
}
function clipBigo(rows) {
  const h = findHeader(rows || []);
  if (!h) return rows || [];
  const b = h.labels.findIndex(x => { const n = normHead(x); return n === '비고' || n.startsWith('비고'); });
  if (b < 0) return rows || [];
  // 비고가 마지막 제목 칸일 때만 오른쪽(주소·전화 등)을 버린다. 비고 오른쪽에 상품명·바코드가 있으면 그대로 둔다.
  if (b < lastFilledLabel(h.labels)) return rows || [];
  return (rows || []).map(r => (r || []).slice(0, b + 1));
}
function isJunkRow(r) {
  const cells = (r || []).map(c => foldText(c).trim()).filter(Boolean);
  if (!cells.length) return true;
  if (cells.some(c => /합계|총계|소계|총합|^total$|^sum$/i.test(String(c).replace(/\s/g, '')))) return true;
  if (cells.length === 1 && !isBarcodeCell(foldText(cells[0])) && !isPlainNum(cells[0])) return true;
  return false;
}
function inboundIdIn(rows) {
  for (const r of (rows || []).slice(0, 8)) {
    for (let i = 0; i < (r || []).length; i++) if (normHead(r[i]) === '입고번호' && r[i + 1]) return foldText(r[i + 1]).trim();
  }
  return '';
}
function foldStockItems(items, splitOpt) {
  const groups = new Map();
  for (const r of items) {
    const key = splitOpt ? ('o:' + [r.idCode || '', r.opt || '', r.bc || '', normHead(r.name || '')].join('\t')) : (r.bc ? 'b:' + r.bc : 'n:' + normHead(r.name || '#' + items.indexOf(r)));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const out = [];
  for (const [key, rows] of groups) {
    const opts = [...new Set(rows.map(r => r.opt).filter(Boolean))];
    if (!splitOpt && key.startsWith('b:') && opts.length > 1) { out.push({ ...(rows.find(r => r.name && !r.opt) || rows[0]), lines: 1 }); continue; }
    if (rows.length === 1) { out.push({ ...rows[0], lines: 1 }); continue; }
    const base = rows.find(r => r.name) || rows[0];
    const plans = rows.map(r => r.plan).filter(v => v != null);
    const qtys = rows.map(r => r.qty).filter(v => v != null);
    const whs = rows.map(r => r.wh).filter(v => v != null);
    const cabs = rows.map(r => r.cabQty).filter(v => v != null);
    const folded = { ...base, plan: plans.length ? plans.reduce((a, b) => a + b, 0) : null, qty: qtys.length ? qtys.reduce((a, b) => a + b, 0) : null, blank: !qtys.length, lines: rows.length };
    if (whs.length || cabs.length) { folded.bins = true; folded.wh = whs.reduce((a, b) => a + b, 0); folded.cabQty = cabs.reduce((a, b) => a + b, 0); folded.qty = folded.wh + folded.cabQty; folded.blank = false; }
    out.push(folded);
  }
  return out;
}
function qtyWarns(items) {
  const vals = [];
  items.forEach(r => { if (r.plan > 0) vals.push(r.plan); if (r.qty > 0) vals.push(r.qty); });
  if (vals.length < 4) return [];
  const s = vals.slice().sort((a, b) => b - a);
  const warns = [];
  if (s[0] >= 1000 && s.length > 1 && s[0] >= s[1] * 2.5) warns.push('다른 줄보다 수량이 훨씬 큰 상품이 있습니다.');
  if (items.some(r => r.plan > 0 && r.qty > 0 && Math.abs(r.qty - r.plan) >= 30 && Math.abs(r.qty - r.plan) / r.plan >= 0.5)) warns.push('예정과 실입고가 크게 다른 상품이 있습니다.');
  return warns;
}
function countParseRows(rows, pick) {
  const mode = (pick && pick.mode) || 'plan';
  const list = clipBigo(rows || []);
  const header = findHeader(list);
  const data = [];
  list.forEach((r, i) => {
    if (rowBlank(r)) return;
    if (header && i >= header.start && i <= header.end) return;
    if (header && i < header.start) return;
    if (headerish(r)) return;
    data.push(r);
  });
  const body = data.length ? data : list.filter(r => !rowBlank(r) && !headerish(r));
  if (!body.length) return { err: '표에서 데이터 줄을 찾지 못했습니다.' };
  let map = header ? refineQtyMap(header.labels, list, header.end + 1, mapLabels(header.labels), mode) : guessHeaderless(body);
  const labels = header ? header.labels : [];
  if (pick && pick.prod != null) {
    const sample = body.map(r => String(r[pick.prod] ?? '').trim()).find(Boolean) || '';
    map = { ...map, prod: pick.prod, bc: isBarcodeCell(sample) ? pick.prod : -1, name: isBarcodeCell(sample) ? map.name : pick.prod };
  }
  if (pick && pick.qty != null) map = { ...map, qty: pick.qty, countCol: true };
  if (pick && pick.plan != null) map = { ...map, planCol: pick.plan };
  if (map.prod < 0 && map.bc < 0 && map.name < 0) return { err: '상품 칸(바코드·상품명)을 찾지 못했습니다. 아래 칸 버튼으로 골라 주세요.' };
  const width = Math.max(labels.length, ...body.slice(0, 40).map(r => r.length));
  const bigo = labels.findIndex(h => normHead(h) === '비고' || normHead(h).startsWith('비고'));
  const clipAfterBigo = bigo >= 0 && bigo === lastFilledLabel(labels);
  const vals = c => body.map(r => String(r[c] ?? '').trim()).filter(Boolean);
  const priv = (label, vs) => isPrivateHead(label) || (vs.length && (vs.filter(isPhoneCell).length / vs.length >= .3 || vs.filter(v => /주소\s*[:：]/.test(v)).length / vs.length >= .3));
  const cols = [];
  for (let c = 0; c < width; c++) {
    if (clipAfterBigo && c > bigo) continue;
    const label = cleanLabel(labels[c] || '');
    const vs = vals(c);
    if (priv(label, vs)) continue;
    const n = normHead(label);
    const numeric = vs.length && vs.filter(isPlainNum).length / vs.length >= .6;
    let role = '';
    if (n && /바코드|barcode|ean|jan|upc|gtin/.test(n) && !/상품명|품명/.test(n)) role = 'prod';
    else if (n && (/상품명|품명|제품명|품목명|품번|상품코드|품목코드/.test(n) || n === '이름' || n === 'name')) role = 'prod';
    else if (n && !/^(no|번호|순번)$/.test(n) && (countWord(label) || /수량|재고|현재고|개수|갯수|qty|^ea$/.test(n)) && (numeric || !!countWord(label) || /수량|재고|현재고|개수|갯수|qty|^ea$/.test(n))) role = 'qty';
    else if (!n && !header && numeric && vs.every(v => !isPhoneCell(v) && !isDateCell(v) && !isTimeCell(v))) role = 'qty';
    else if (!n && !header && vs.filter(isBarcodeCell).length >= 1) role = 'prod';
    else if (!n && !header && vs.filter(v => /[가-힣A-Za-z]{2,}/.test(v) && !isMemoCell(v) && !isTimeCell(v) && !isDateCell(v)).length >= 1 && !numeric) role = 'prod';
    if (!role) continue;
    cols.push({ i: c, role, label: label || ('칸 ' + (c + 1)) });
  }
  const cell = (r, i) => i >= 0 ? foldText(r[i] ?? '').trim() : '';
  const noteCol = labels.findIndex(h => { const n = normHead(h); return n === '비고' || n.startsWith('비고'); });
  const skuCol = map.sku >= 0 ? map.sku : labels.findIndex(h => /품번|^sku$/.test(normHead(h)) && !/상품명|품명/.test(normHead(h)));
  let idCol = map.idc >= 0 ? map.idc : -1;
  if (idCol >= 0) {
    const vs = body.map(r => cell(r, idCol)).filter(Boolean);
    const bcN = vs.filter(v => isBarcodeCell(foldText(v))).length;
    if (vs.length && bcN / vs.length >= 0.6) { if (map.bc < 0) map = { ...map, bc: idCol }; idCol = -1; }
  }
  const vendCol = labels.findIndex(h => /거래처/.test(normHead(h)) && !/수령/.test(normHead(h)));
  const planCol = map.planCol >= 0 ? map.planCol : -1;
  const ipCol = labels.findIndex(h => normHead(h) === 'ip');
  const whCol = labels.findIndex(h => { const n = normHead(h); return /창고/.test(n) && !/하부장|매대|물류|보관/.test(n); });
  const shelfCol = labels.findIndex(h => /하부장|매대/.test(normHead(h)));
  const bins = mode === 'count' && whCol >= 0 && shelfCol >= 0;
  if (bins) map = { ...map, qty: whCol, countCol: true, qtyLabel: '창고+매대' };
  const optCol = labels.findIndex(h => /옵션/.test(normHead(h)) && !/상품명|품명/.test(normHead(h)));
  const items = [];
  body.forEach(r => {
    if (isJunkRow(r)) return;
    const filled = (r || []).map(c => foldText(c).trim()).filter(Boolean);
    if (filled.length && !filled.some(c => isBarcodeCell(foldText(c))) && filled.every(isLabelCell)) return;
    const stop = clipAfterBigo ? bigo : (r || []).length;
    let bc = foldText(cell(r, map.bc)).replace(/^'+/, '').replace(/\s/g, '');
    if (!isBarcodeCell(bc)) { bc = ''; for (let c = 0; c < stop; c++) { const t = foldText((r || [])[c] ?? '').trim().replace(/\s/g, ''); if (isBarcodeCell(t)) { bc = t; break; } } }
    const idCode = idCol >= 0 ? cell(r, idCol) : '';
    const skuCell = skuCol >= 0 ? cell(r, skuCol) : '';
    let name = cell(r, map.name >= 0 ? map.name : (map.bc !== map.prod ? map.prod : -1));
    if (map.name < 0 && map.prod >= 0 && map.prod !== map.bc && !isBarcodeCell(cell(r, map.prod))) name = cell(r, map.prod);
    const opt = cell(r, optCol);
    const keepOpt = !!(pick && (pick.splitOpt || pick.rawName));
    if (!keepOpt && opt && opt !== '-' && opt !== '—' && !isLabelCell(opt) && name && !name.includes(opt)) name = (name + ' ' + opt).trim();
    const peeled = peelQty(name); name = peeled.text;
    if (/^(합계|총계|소계|total)$/i.test(name)) return;
    if (!bc && isLabelCell(name)) return;
    let qty = null, blank = false;
    if (map.qty >= 0) { const q = cell(r, map.qty); if (!q || isLabelCell(q)) blank = true; else qty = countNum(q); }
    if (blank && map.countCol) qty = null;
    else if ((qty == null || blank) && !map.countCol && peeled.n != null) { qty = peeled.n; blank = false; }
    if (!bc && !name && (blank || qty == null)) return;
    if (!bc && !name && !/[가-힣A-Za-z]/.test(r.join(' '))) return;
    const planRaw = cell(r, planCol);
    const plan = planRaw === '' || isLabelCell(planRaw) ? null : countNum(planRaw);
    const lotCol = labels.findIndex(h => normHead(h) === '입고일');
    let wh = null, cabQty = null, rowBins = false;
    if (bins) {
      const whRaw = cell(r, whCol), cabRaw = cell(r, shelfCol);
      wh = whRaw === '' || isLabelCell(whRaw) ? null : countNum(whRaw);
      cabQty = cabRaw === '' || isLabelCell(cabRaw) ? null : countNum(cabRaw);
      if (wh == null || cabQty == null) { blank = true; qty = null; }
      else { wh = Math.max(0, wh); cabQty = Math.max(0, cabQty); qty = wh + cabQty; blank = false; rowBins = true; }
    }
    items.push(countMatchRow({ name, bc, idCode, sku: skuCell || (/_|[A-Za-z]{2,}\d/.test(name) ? name : ''), qty: blank ? null : qty, plan, blank, countCol: !!map.countCol, vendor: cell(r, vendCol), lot: cell(r, lotCol), ip: cell(r, ipCol), note: cell(r, noteCol), opt: opt && !isLabelCell(opt) ? opt : '', wh, cabQty, bins: rowBins }));
  });
  const folded = foldStockItems(items, !!(pick && pick.splitOpt));
  const prodLabel = cleanLabel(labels[map.bc >= 0 ? map.bc : map.prod] || '') || (map.bc >= 0 ? '바코드' : '상품');
  const qtyLabel = map.qtyLabel || cleanLabel(labels[map.qty] || '') || '';
  const planLabel = map.planLabel || (planCol >= 0 ? cleanLabel(labels[planCol]) : '');
  return { items: folded, cols, prod: map.prod, qty: map.qty, prodLabel, qtyLabel, planLabel, countCol: !!map.countCol, warns: qtyWarns(folded) };
}

function sheetsOf(wb) {
  return wb.SheetNames.map(n => { const ws = wb.Sheets[n]; if (!ws || !ws['!ref']) return null;
    let mr = 0, mc = 0; for (const k of Object.keys(ws)) { if (k[0] === '!') continue; const v = ws[k]; if (v && v.v !== '' && v.v != null) { const a = XLSX.utils.decode_cell(k); if (a.r > mr) mr = a.r; if (a.c > mc) mc = a.c; } }
    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: mr, c: mc } });
    return { name: n, rows: normalizeSheetRows(fillMerges(XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true, blankrows: true }), ws['!merges'] || [])) }; }).filter(Boolean);
}
async function readBook(f) {
  if (/\.csv$/i.test(f.name || '')) { const buf = await f.arrayBuffer(); let t = new TextDecoder('utf-8').decode(buf); if (t.includes('\uFFFD')) t = new TextDecoder('euc-kr').decode(buf); return XLSX.read(t.replace(/^\uFEFF/, ''), { type: 'string', raw: true }); }
  return XLSX.read(await f.arrayBuffer(), { type: 'array' });
}
function textRows(text) {
  return String(text || '').replace(/\r/g, '').split('\n').map(l => l.includes('\t') ? l.split('\t') : (l.includes(',') ? l.split(',') : l.split(/\s{2,}/))).map(r => r.map(c => cellText(c)));
}
/* rows 또는 시트 목록 → 읽은 결과. mode: plan(예정)|actual(실입고)|count(실사·실재고)|move|out|in */
function parseSheets(list, mode, pick) {
  SALE = mode === 'out';
  const m = mode === 'plan' ? 'plan' : (mode === 'move' || mode === 'out' ? 'move' : (mode === 'actual' ? 'actual' : 'count'));
  let sheet = null;
  if (pick && pick.sheet) sheet = list.find(s => s.name === pick.sheet) || null;
  if (!sheet) { const c = chooseSheet(list); sheet = c ? list.find(s => s.name === c.name) : list[0]; if (c) sheet = { ...sheet, warns: c.warns }; }
  if (!sheet) return { err: '표를 찾지 못했습니다.', items: [], sheets: list.map(s => s.name) };
  const r = countParseRows(sheet.rows, { ...(pick || {}), mode: m });
  const ok = (r.items || []).length > 0;
  return { ...r, items: r.items || [], err: r.err || (ok ? '' : '상품·수량 줄을 찾지 못했습니다. 아래에서 칸을 직접 골라 주세요.'), sheet: sheet.name, sheets: list.map(s => s.name), sheetWarns: sheet.warns || [], rows: sheet.rows, readLine: readLineText(sheet.name, r.planLabel, r.qtyLabel) };
}
async function parseFile(f, mode, pick) { const wb = await readBook(f); return parseSheets(sheetsOf(wb), mode, pick); }
function parseText(t, mode, pick) { return parseSheets([{ name: '붙여넣기', rows: textRows(t) }], mode, pick); }
const api = { setXLSX: x => { XLSX = x; }, parseFile, parseText, parseSheets, sheetsOf, readBook, countParseRows, chooseSheet, cellText, isBarcodeCell, normHead, countNum, foldText, fillMerges, normalizeSheetRows };
G.SMGParse = api;
if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
