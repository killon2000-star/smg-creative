// 토스포스 올린 날짜·빠진 날짜 현황. 매출 분석·POS 매출 반영 화면에 붙임.
(function (G) {
  var prevBoot = G.SMGC_BOOT;
  G.SMGC_BOOT = function (S) {
    if (prevBoot) prevBoot(S);
    try { boot(S); } catch (e) { console.error(e); }
  };
  var LN = {};
  function addDays(ymd, n) {
    var p = ymd.split('-').map(Number);
    var dt = new Date(Date.UTC(p[0], p[1] - 1, p[2] + n));
    return dt.toISOString().slice(0, 10);
  }
  function toast(m) {
    var el = document.getElementById('kitMsg');
    if (!el) {
      el = document.createElement('div');
      el.id = 'kitMsg';
      var app = document.getElementById('app');
      if (app) app.insertBefore(el, app.firstChild);
    }
    el.className = 'msg';
    el.textContent = m;
  }
  async function locsOf(S) {
    var list = [];
    try { list = await S.locations(true); } catch (e) { try { list = await S.locations(); } catch (e2) { list = []; } }
    list = (list || []).filter(function (l) { return l.active !== false; });
    list.forEach(function (l) { LN[l.id] = l.name; });
    var me = S.me() || {};
    if (!S.canAll || !S.canAll()) list = list.filter(function (l) { return (me.locations || []).indexOf(l.id) >= 0; });
    return list.map(function (l) { return { id: l.id, name: l.name }; });
  }
  function boot(S) {
    if (!G.SMGTossStatus) return;
    G.SMGTossStatus.install({
      render: function () { return S.render(); },
      toast: toast,
      today: function () { return S.today ? S.today() : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); },
      locs: function () { return locsOf(S); },
      locName: function (id) { return LN[id] || id || ''; },
      getUser: function () {
        var q = S.me() || {};
        return { uid: q.uid, name: q.owner ? '관리자' : (q.name || q.email || ''), email: q.email || '' };
      },
      canSales: function () { return !!(S.me && S.me()); },
      loadDays: async function (loc, from, to) {
        var docs = [];
        try { docs = await S.salesRange(from, to, loc); } catch (e) { docs = []; }
        return (docs || []).map(function (d) { return { date: d.date, items: d.items, qty: d.qty, amount: d.amount, updatedAt: d.updatedAt, uid: d.uid, locationId: d.locationId }; });
      },
      loadUploads: async function (loc) {
        try {
          var q = await S.getDocs(S.query(S.collection(S.db, 'uploadFiles'), S.orderBy('createdAt', 'desc'), S.limit(200)));
          return q.docs.map(function (d) { return Object.assign({ id: d.id }, d.data()); }).filter(function (x) { return x.kind === 'POS' && x.loc === loc; });
        } catch (e) { return []; }
      },
      saveUpload: async function (rec) {
        var me = S.me() || {};
        var id = 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        await S.setDoc(S.doc(S.db, 'uploadFiles', id), {
          fileName: rec.fileName || '(파일 이름 없음)', hash: rec.hash || '', kind: 'POS', loc: rec.loc || '', to: rec.to || null,
          rows: rec.rows || 0, applied: rec.applied || 0, failed: rec.failed || 0, status: rec.status || 'applied',
          uid: me.uid, userName: me.name || me.email || '', createdAt: S.stamp(), lines: rec.lines || []
        });
      },
      undoUpload: async function (id) {
        var me = S.me() || {};
        var ref = S.doc(S.db, 'uploadFiles', id);
        var s = await S.getDoc(ref);
        if (!s.exists()) throw new Error('기록이 없습니다');
        var u = s.data();
        if (u.status === 'undone') throw new Error('이미 취소된 파일입니다');
        if (u.kind !== 'POS') throw new Error('토스 파일이 아닙니다');
        var loc = u.loc;
        for (var i = 0; i < (u.lines || []).length; i++) {
          var l = u.lines[i];
          if (l.typ !== 'day' || !l.date) continue;
          var r2 = S.doc(S.db, 'salesDaily', loc + '_' + l.date);
          var prev = l.prev;
          var has = prev && ((prev.items && prev.items.length) || prev.qty || prev.amount);
          var payload = has
            ? { locationId: loc, date: l.date, month: l.date.slice(0, 7), items: prev.items, qty: prev.qty || 0, amount: prev.amount || 0, uid: me.uid, updatedAt: S.stamp() }
            : { locationId: loc, date: l.date, month: l.date.slice(0, 7), items: [], qty: 0, amount: 0, uid: me.uid, updatedAt: S.stamp() };
          if (has && prev.hours) payload.hours = prev.hours;
          await S.setDoc(r2, payload);
        }
        await S.setDoc(ref, { status: 'undone', undoneAt: S.stamp(), undoneBy: me.name || me.email || '' }, { merge: true });
      }
    });
    var prevAfter = G.SMGC_AFTER;
    G.SMGC_AFTER = function (path, params) {
      if (prevAfter) prevAfter(path, params);
      try { after(S, path); } catch (e) { console.error(e); }
    };
  }
  async function injectCard(S, path) {
    if (path !== '/pos' && path !== '/sales') return;
    if (document.getElementById('tossStatus') || document.getElementById('tossPosStatus')) return;
    var app = document.getElementById('app');
    if (!app || !G.SMGTossStatus) return;
    var L = await locsOf(S);
    var loc = '';
    try { loc = (document.getElementById('ploc') && document.getElementById('ploc').value) || (S.curLoc && S.curLoc()) || (L[0] && L[0].id) || ''; } catch (e) { loc = (L[0] && L[0].id) || ''; }
    var html = await G.SMGTossStatus.cardHtml(loc, { compact: path === '/pos', hideCta: path === '/pos', id: path === '/pos' ? 'tossPosStatus' : 'tossStatus' });
    if (!html) return;
    if (path === '/pos') {
      var card = app.querySelector('.card');
      if (card) card.insertAdjacentHTML('afterend', html);
      else app.insertAdjacentHTML('afterbegin', html);
    } else {
      app.insertAdjacentHTML('afterbegin', html);
    }
    G.SMGTossStatus.bind(app);
  }
  function wrapPsales(S) {
    var btn = document.getElementById('psales');
    if (!btn || btn.dataset.tossBound || !G.SMGTossStatus) return;
    btn.dataset.tossBound = '1';
    var orig = btn.onclick;
    btn.onclick = async function (ev) {
      var loc = (document.getElementById('ploc') && document.getElementById('ploc').value) || '';
      var files = [].slice.call((document.getElementById('posf') && document.getElementById('posf').files) || []).map(function (f) { return f.name; });
      var txt = (document.getElementById('pres') || document.body).innerText || '';
      var m = txt.match(/기간\s+(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})/);
      var d1 = m ? m[1] : '', d2 = m ? m[2] : '';
      var prev = {};
      if (d1 && d2 && loc) {
        for (var d = d1; d <= d2; d = addDays(d, 1)) {
          try {
            var snap = await S.getDoc(S.doc(S.db, 'salesDaily', loc + '_' + d));
            if (snap.exists()) prev[d] = snap.data();
          } catch (e) {}
        }
      }
      try { if (orig) await orig.call(this, ev); } catch (e) { throw e; }
      var start = Date.now();
      while (Date.now() - start < 180000) {
        var t = btn.textContent || '';
        if (t.indexOf('완료') >= 0 || t.indexOf('다시 시도') >= 0) break;
        await new Promise(function (r) { setTimeout(r, 300); });
      }
      if ((btn.textContent || '').indexOf('다시 시도') >= 0) return;
      var dates = [], filled = 0, replaced = 0, prevMap = {};
      if (d1 && d2 && loc) {
        for (var d2d = d1; d2d <= d2; d2d = addDays(d2d, 1)) {
          try {
            var nows = await S.getDoc(S.doc(S.db, 'salesDaily', loc + '_' + d2d));
            if (!nows.exists()) continue;
            var now = nows.data();
            var before = prev[d2d];
            var at = now.updatedAt && now.updatedAt.toMillis ? now.updatedAt.toMillis() : 0;
            var bat = before && before.updatedAt && before.updatedAt.toMillis ? before.updatedAt.toMillis() : 0;
            var changed = !before || at > bat;
            if (!changed) continue;
            dates.push(d2d);
            var has = before && ((before.items && before.items.length) || before.qty || before.amount);
            if (has) { replaced++; prevMap[d2d] = { items: before.items, qty: before.qty, amount: before.amount, hours: before.hours }; }
            else filled++;
          } catch (e) {}
        }
      }
      if (dates.length) {
        try { await G.SMGTossStatus.afterSalesSaved({ loc: loc, dates: dates, files: files, prev: prevMap, filled: filled, replaced: replaced }); } catch (e) { console.warn(e); }
        var pres = document.getElementById('pres');
        if (pres) pres.insertAdjacentHTML('afterbegin', '<div class="msg toss-notice">' + G.SMGTossStatus.noticeLine(filled, replaced) + '</div>');
      }
    };
  }
  async function after(S, path) {
    await injectCard(S, path);
    if (path === '/pos') wrapPsales(S);
  }
})(typeof window !== 'undefined' ? window : globalThis);
