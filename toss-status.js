/* 토스포스 올린 날짜·빠진 날짜 현황. 온인터앱 v146·v147 방식, salesDaily + uploadFiles(POS)에 맞춤. */
(function (G) {
  'use strict';
  let A = {
    render: function () {},
    toast: function (m) { try { console.log(m); } catch (e) {} },
    locs: async function () { return []; },
    locName: function (id) { return id || ''; },
    getUser: function () { return {}; },
    today: function () {
      return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    },
    loadDays: async function () { return []; },
    loadUploads: async function () { return []; },
    snapshotDays: async function () { return {}; },
    saveUpload: async function () {},
    undoUpload: async function () {},
    canSales: function () { return true; }
  };
  const ui = { ym: '', loc: '' };

  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function addDays(ymd, n) {
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d + n));
    return dt.toISOString().slice(0, 10);
  }
  function addMonths(ymd, n) {
    const [y, m, d] = ymd.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1 + n, 1));
    const dim = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
    return dt.toISOString().slice(0, 8) + String(Math.min(d, dim)).padStart(2, '0');
  }
  function windowStart(ref) { return addMonths((ref || A.today()).slice(0, 8) + '01', -2); }
  function md2(d) { return (d || '').slice(5, 7) + '/' + (d || '').slice(8, 10); }
  function wd(d) { return '일월화수목금토'[new Date(d + 'T00:00:00+09:00').getDay()]; }
  function kst(iso) {
    if (!iso) return '';
    try {
      const x = iso && iso.toDate ? iso.toDate() : new Date(iso);
      return x.toLocaleString('sv-SE', { timeZone: 'Asia/Seoul', hour12: false }).replace('T', ' ').slice(0, 19);
    } catch (e) { return String(iso).slice(0, 19); }
  }
  function hasDay(days, d) {
    const rec = days.find(x => x.date === d);
    if (!rec) return false;
    if (rec.cleared) return false;
    return (rec.items && rec.items.length > 0) || (rec.qty || 0) !== 0 || (rec.amount || 0) !== 0;
  }
  function missing(days, a, b) {
    const miss = [];
    for (let d = a; d <= b; d = addDays(d, 1)) if (!hasDay(days, d)) miss.push(d);
    return miss;
  }
  function rangeLabel(days) {
    if (!days.length) return '';
    if (days.length <= 8) return days.map(d => `${md2(d)} (${wd(d)})`).join(', ');
    const ranges = [];
    let s = days[0], p = days[0];
    const flush = () => { ranges.push(s === p ? `${md2(s)} (${wd(s)})` : `${md2(s)} ~ ${md2(p)} (${days.filter(d => d >= s && d <= p).length}일)`); };
    for (let i = 1; i < days.length; i++) {
      if (days[i] === addDays(p, 1)) { p = days[i]; continue; }
      flush(); s = p = days[i];
    }
    flush();
    return ranges.join(', ');
  }
  function metaOf(u) {
    const line = (u.lines || []).find(l => l && l.typ === 'meta');
    return line || {};
  }

  async function cover(loc) {
    const t = A.today(), a = windowStart(t);
    const days = await A.loadDays(loc, a, t);
    const ups = (await A.loadUploads(loc)).filter(u => u.status !== 'undone');
    ups.sort((x, y) => String(kst(y.createdAt) || y.createdAt || '').localeCompare(String(kst(x.createdAt) || x.createdAt || '')));
    const last = ups[0] || null;
    if (last) {
      const m = metaOf(last);
      last.d1 = m.d1 || ''; last.d2 = m.d2 || '';
      last.file = last.fileName || m.file || '';
      last.by = last.userName || '';
      last.at = last.createdAt;
      last.dates = m.dates || [];
      if (!last.d1 && last.dates.length) { last.d1 = last.dates[0]; last.d2 = last.dates[last.dates.length - 1]; }
    }
    return { loc, a, b: t, days, miss: missing(days, a, t), up: last, ups };
  }

  function html(cov, locs, opt) {
    opt = opt || {};
    const compact = !!opt.compact, hideCta = !!opt.hideCta, id = opt.id || 'tossStatus';
    const t0 = A.today();
    let ym = ui.ym || t0.slice(0, 7);
    if (ym < cov.a.slice(0, 7)) ym = cov.a.slice(0, 7);
    if (ym > t0.slice(0, 7)) ym = t0.slice(0, 7);
    ui.ym = ym;
    const prevYm = addMonths(ym + '-01', -1).slice(0, 7);
    const nextYm = addMonths(ym + '-01', 1).slice(0, 7);
    const canPrev = prevYm >= cov.a.slice(0, 7);
    const canNext = nextYm <= t0.slice(0, 7);
    const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    const firstDow = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cells = [];
    for (let i = 0; i < firstDow; i++) cells.push('<div class="toss-cell empty"></div>');
    for (let d = 1; d <= dim; d++) {
      const date = ym + '-' + String(d).padStart(2, '0');
      let cls = 'toss-cell', tag = '';
      if (date > t0) { cls += ' future'; }
      else if (hasDay(cov.days, date)) { cls += ' ok'; tag = '있음'; }
      else { cls += ' miss'; tag = '없음'; }
      if (date === t0) { cls += ' today'; if (tag === '없음' || !tag) tag = '오늘'; }
      cells.push(`<div class="${cls}"><span class="d">${d}</span><span class="t">${tag}</span></div>`);
    }
    const up = cov.up;
    const period = up && up.d1 ? `${md2(up.d1)}${up.d1 !== up.d2 ? ' ~ ' + md2(up.d2) : ''} · ${(up.dates && up.dates.length) || 0}일` : '';
    const missLbl = cov.miss.length <= 8
      ? cov.miss.map(d => `<div class="toss-row"><span class="dt">${md2(d)} (${wd(d)})${d === t0 ? ' · 오늘' : ''}</span><span class="pill">데이터 없음</span></div>`).join('')
      : rangeLabel(cov.miss).split(', ').map(s => `<div class="toss-row"><span class="dt">${esc(s)}</span><span class="pill">데이터 없음</span></div>`).join('');
    const chips = locs.length > 1 ? `<div class="toss-chips" style="display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px">${locs.map(l => {
      return `<button type="button" class="btn sec ${l.id === cov.loc ? '' : 'sec'}" data-tossloc="${esc(l.id)}" style="min-height:36px">${esc(l.name)}${l.id === cov.loc && cov.miss.length ? ` · 없음 ${cov.miss.length}일` : ''}</button>`;
    }).join('')}</div>` : '';
    const fileBlock = up
      ? `<dl class="toss-kv">
          <dt>마지막 올림</dt><dd><b>${esc(kst(up.at))}</b></dd>
          <dt>올린 사람</dt><dd>${esc(up.by || '-')}</dd>
          <dt>파일</dt><dd>${esc(up.file || '(파일 이름 없음)')}</dd>
          <dt>매장</dt><dd>${esc(A.locName(cov.loc))}</dd>
          <dt>담은 기간</dt><dd>${esc(period || '-')}</dd>
        </dl>`
      : `<p class="toss-empty">아직 올린 토스 파일이 없습니다. 아래 날짜는 데이터가 없는 날입니다.</p>
        <dl class="toss-kv"><dt>매장</dt><dd>${esc(A.locName(cov.loc))}</dd></dl>`;
    const warn = `<div class="toss-warn">${cov.miss.length ? `데이터 없는 날짜 ${cov.miss.length}일 · 휴무인지는 구분하지 않습니다` : '✔ 오늘까지 비어 있는 날짜가 없습니다'}</div>`;
    const cal = `<div class="toss-cal-top"><h3>${y}년 ${m}월</h3><div class="toss-cal-nav"><button type="button" data-tossnav="-1" ${canPrev ? '' : 'disabled'} aria-label="이전 달">‹</button><button type="button" data-tossnav="1" ${canNext ? '' : 'disabled'} aria-label="다음 달">›</button></div></div>
      <div class="toss-week"><span class="sun">일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span class="sat">토</span></div>
      <div class="toss-grid">${cells.join('')}</div>
      <div class="toss-legend">
        <span><i style="background:#E5F3F0;border:1px solid #C8E4DE"></i>자료 있음</span>
        <span><i style="background:#FFF3E0;border:1px solid #F0D48A"></i>데이터 없음</span>
        <span><i style="background:#fff;outline:2px solid var(--c-brand,#C23634);outline-offset:-1px"></i>오늘</span>
        <span><i style="background:#f5f5f5;border:1px solid #e7e9ee"></i>아직 (오늘 이후)</span>
      </div>`;
    const recs = (cov.ups || []).slice(0, 5).map(u => {
      const done = u.status === 'undone';
      const m = metaOf(u);
      return `<div class="uprow${done ? ' muted' : ''}"><b>${esc(u.fileName || '(파일 이름 없음)')}</b>
        <div class="muted">${esc(kst(u.createdAt))}${u.userName ? ' · ' + esc(u.userName) : ''} · ${m.dates ? m.dates.length + '일' : (u.rows || 0) + '행'}${done ? ' · 취소됨' : ''}</div>
        ${done ? '' : `<div class="row" style="margin-top:8px"><button type="button" class="btn danger" data-toss-undo="${esc(u.id)}">이 파일 등록 취소</button></div>`}</div>`;
    }).join('');
    const fileCard = recs ? `<div class="toss-file"><h3>올린 파일</h3>${recs}</div>` : '';
    const cta = hideCta ? `<p class="toss-hint">막아 두지 않습니다. 파일을 올리면 이 날짜가 채워집니다.</p>`
      : `<div class="toss-cta" style="margin-top:10px"><a class="btn" href="#/pos" id="tossPosBtn">토스포스 파일 올리기</a>
        <p class="toss-hint">막아 두지 않습니다. 버튼을 누르면 파일 넣는 칸 아래에서 달력으로도 확인할 수 있습니다.</p></div>`;
    if (compact) {
      const sumLine = up
        ? `<p class="toss-line">마지막 올림 <b>${esc(kst(up.at))}</b> · ${esc(up.by || '-')} · ${esc(up.file || '(파일 이름 없음)')}</p>
           <p class="toss-line">담은 기간 ${esc(period || '-')}</p>`
        : `<p class="toss-empty">아직 올린 토스 파일이 없습니다.</p>`;
      return `<div class="card toss-card toss-sum" id="${id}">
        <h2>토스 파일 현황</h2>${chips}${sumLine}${warn}${cov.miss.length ? `<div class="toss-list">${missLbl}</div>` : ''}${cta}</div>`;
    }
    return `<div class="card toss-card" id="${id}">
      <h2>토스 파일 현황</h2>${chips}${fileBlock}${warn}${cal}${cov.miss.length ? `<div class="toss-list">${missLbl}</div>` : ''}${fileCard}${cta}</div>`;
  }

  async function cardHtml(locId, opt) {
    if (!A.canSales || !A.canSales()) return '';
    const locs = await A.locs();
    if (!locs.length) return '';
    const loc = locId || ui.loc || (locs[0] && locs[0].id) || '';
    ui.loc = loc;
    const cov = await cover(loc);
    return html(cov, locs, opt);
  }

  function bind(root) {
    const el = root || document;
    el.querySelectorAll('[data-tossloc]').forEach(b => {
      b.onclick = () => { ui.loc = b.getAttribute('data-tossloc'); if (A.render) A.render(); };
    });
    el.querySelectorAll('[data-tossnav]').forEach(b => {
      b.onclick = () => {
        const n = Number(b.getAttribute('data-tossnav') || 0);
        ui.ym = addMonths((ui.ym || A.today().slice(0, 7)) + '-01', n).slice(0, 7);
        if (A.render) A.render();
      };
    });
    el.querySelectorAll('[data-toss-undo]').forEach(b => {
      b.onclick = async () => {
        if (!confirm('이 파일로 넣은 매출 데이터를 되돌릴까요? 막지는 않습니다.')) return;
        try { await A.undoUpload(b.getAttribute('data-toss-undo')); A.toast('이 파일 등록을 취소했습니다.'); if (A.render) A.render(); }
        catch (x) { A.toast('취소 실패: ' + (x.message || x)); }
      };
    });
  }

  /* 매출 저장 직전: 기존 날짜를 찍고, 저장 후 uploadFiles에 한 타임스탬프·기간을 남긴다. */
  async function afterSalesSaved(info) {
    const loc = info.loc, dates = (info.dates || []).slice().sort();
    const files = (info.files || []).join(', ');
    const prev = info.prev || {};
    const lines = [{ typ: 'meta', d1: dates[0] || '', d2: dates[dates.length - 1] || '', dates, file: files, filled: info.filled || 0, replaced: info.replaced || 0 }];
    dates.forEach(d => { lines.push({ typ: 'day', date: d, prev: prev[d] || null }); });
    const U = A.getUser() || {};
    await A.saveUpload({
      fileName: files || '(파일 이름 없음)',
      hash: 'pos-' + Date.now().toString(36) + '-' + (dates[0] || '') + '-' + (dates[dates.length - 1] || ''),
      kind: 'POS', loc, to: '', rows: dates.length, applied: dates.length, failed: 0,
      status: 'applied', uid: U.uid || '', userName: U.name || '',
      lines, createdAt: 'now'
    });
  }

  function noticeLine(filled, replaced) {
    const parts = [];
    if (filled) parts.push(filled + '일 채움');
    if (replaced) parts.push(replaced + '일 교체');
    if (!parts.length) return '같은 내용으로 다시 저장했습니다.';
    return parts.join(' · ') + '. 한 파일은 한 시각으로 기록합니다.';
  }

  function install(adapter) {
    if (adapter) A = Object.assign(A, adapter);
    G.SMGTossStatus = api;
    return api;
  }
  const api = { install, cardHtml, bind, afterSalesSaved, noticeLine, windowStart, addDays, addMonths, hasDay, missing, cover, ui };
  G.SMGTossStatus = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
