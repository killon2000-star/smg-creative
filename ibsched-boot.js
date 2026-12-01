// 입고 일정: SMG 크리에이티브 연결. 온인터앱 v148·v149 방식. 알림 없음.
(function (G) {
  var prevBoot = G.SMGC_BOOT;
  G.SMGC_BOOT = function (S) {
    if (prevBoot) prevBoot(S);
    try { boot(S); } catch (e) { console.error(e); }
  };
  var prevAfter = null;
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
  async function getFromServer(S, ref) {
    try {
      if (S.docId && S.getDocs && S.query && S.where) {
        var qs = await S.getDocs(S.query(S.collection(S.db, ref.path ? ref.path.split('/')[0] : 'inboundSchedules'), S.where(S.docId(), '==', ref.id)));
        if (qs && !qs.empty) return qs.docs[0];
      }
    } catch (e) {}
    return S.getDoc(ref);
  }
  function boot(S) {
    if (!G.SMGIbsched) return;
    G.SMGIbsched.install({
      routes: S.routes,
      render: function () { return S.render(); },
      toast: toast,
      getStore: function () { try { return S.curLoc() || ''; } catch (e) { return ''; } },
      locName: function (id) { try { return (S.locName && S.locName(id)) || id || ''; } catch (e) { return id || ''; } },
      getUser: function () {
        var q = S.me() || {};
        return { uid: q.uid, name: q.owner ? '관리자' : (q.name || q.email || ''), email: q.email || '' };
      },
      today: function () { return S.today ? S.today() : new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); },
      xlsx: function () { return S.xlsx ? S.xlsx() : Promise.resolve(typeof XLSX !== 'undefined' ? XLSX : null); },
      loadDoc: async function (id) {
        if (!id) return null;
        var ref = S.doc(S.db, 'inboundSchedules', id);
        var s = await S.getDoc(ref);
        if (s.exists()) return s.data();
        if (s.metadata && s.metadata.fromCache) {
          try { s = await getFromServer(S, ref); return s.exists() ? s.data() : null; } catch (e) { return null; }
        }
        return null;
      },
      refreshDoc: async function (id) {
        var ref = S.doc(S.db, 'inboundSchedules', id);
        var s;
        try { s = await getFromServer(S, ref); } catch (e) { s = await S.getDoc(ref); }
        return { exists: s.exists(), data: s.exists() ? s.data() : null };
      },
      saveDoc: async function (d, opt) {
        var payload = JSON.parse(JSON.stringify(d || {}));
        var id = payload.store;
        if (!id) throw new Error('매장이 없어 일정을 저장하지 않았습니다.');
        var ref = S.doc(S.db, 'inboundSchedules', id);
        var prev = null;
        try {
          var cur = await getFromServer(S, ref);
          if (cur && cur.exists()) prev = cur.data();
        } catch (e) {
          try { var cur2 = await S.getDoc(ref); if (cur2.exists()) prev = cur2.data(); } catch (e2) {}
        }
        var prevN = ((prev && prev.rows) || []).length;
        var nextN = (payload.rows || []).length;
        if (prevN > 0 && nextN === 0 && !(opt && opt.allowEmpty)) {
          throw new Error('빈 일정으로 덮어쓰지 않았습니다. 지금 일정은 그대로입니다.');
        }
        if (prevN > 0 && (nextN === 0 || (opt && opt.recordHistory))) {
          var me = S.me() || {};
          var hist = Array.isArray(payload.history) ? payload.history.slice() : (Array.isArray(prev.history) ? prev.history.slice() : []);
          hist.unshift({ at: new Date().toISOString(), by: me.name || me.email || '', why: (opt && opt.why) || (nextN === 0 ? '비우기' : '저장'), file: (prev && prev.file) || '', rows: prevN, snapshot: { rows: prev.rows, title: prev.title, dock: prev.dock, notice: prev.notice, file: prev.file, batches: prev.batches } });
          payload.history = hist.slice(0, 8);
        }
        await S.setDoc(ref, payload);
      },
      deleteDoc: async function (id) {
        var ref = S.doc(S.db, 'inboundSchedules', id);
        var prev = null;
        try { var cur = await getFromServer(S, ref); if (cur && cur.exists()) prev = cur.data(); } catch (e) {}
        var prevN = ((prev && prev.rows) || []).length;
        if (prevN > 0) throw new Error('등록된 입고 일정을 통째로 지우지 않습니다. ‘이 파일 등록 취소’로 되돌리거나, 필요하면 기록을 남긴 뒤 비울 수 있습니다.');
        await S.deleteDoc(ref);
      },
      saveInboundPlan: async function (ib) {
        var loc = ib.store || (S.curLoc && S.curLoc()) || '';
        if (!loc) throw new Error('매장이 없습니다');
        var ref = S.doc(S.db, 'inboundPlans', 'open_' + loc);
        var cur = await S.getDoc(ref);
        var prev = cur.exists() ? cur.data() : { items: [], planFile: '', actFile: '' };
        var items = (prev.items || []).map(function (x) { return Object.assign({}, x); });
        (ib.items || []).forEach(function (it) {
          var t = items.find(function (x) { return (x.bc && it.bc && String(x.bc) === String(it.bc)) || (x.name && it.name && x.name === it.name); });
          if (t) { t.plan = it.plan; t.goods = 'collab'; if (!t.name && it.name) t.name = it.name; if (!t.bc && it.bc) t.bc = it.bc; }
          else items.push({ bc: it.bc || '', name: it.name || '', plan: it.plan, actual: null, goods: 'collab' });
        });
        var me = S.me() || {};
        await S.setDoc(ref, { items: items, planFile: ib.src || prev.planFile || '', actFile: prev.actFile || '', loc: loc, status: 'open', updatedBy: me.name || me.email || '', uid: me.uid, updatedAt: S.stamp(), createdAt: prev.createdAt || S.stamp() });
      }
    });
    if (!prevAfter) {
      prevAfter = G.SMGC_AFTER;
      G.SMGC_AFTER = function (path, params) {
        if (prevAfter) prevAfter(path, params);
        try { after(path); } catch (e) { console.error(e); }
      };
    }
  }
  function navSched() {
    var host = null;
    document.querySelectorAll('nav .ncl').forEach(function (g) {
      var t = g.querySelector('.ncl-t');
      if (t && t.textContent.trim() === '입출고') host = g.querySelector('.ncl-i');
    });
    if (!host || host.querySelector('a[href="#/ibsched"]')) return;
    var a = document.createElement('a');
    a.href = '#/ibsched';
    a.textContent = '입고 일정';
    if ((location.hash.split('?')[0] || '#/') === '#/ibsched') a.className = 'on';
    var ib = host.querySelector('a[href="#/inbound"]');
    if (ib && ib.nextSibling) host.insertBefore(a, ib.nextSibling);
    else host.appendChild(a);
  }
  function after(path) {
    navSched();
    if (G.SMGIbsched && G.SMGIbsched.afterRender) G.SMGIbsched.afterRender();
  }
})(typeof window !== 'undefined' ? window : globalThis);
