// 입고 일정: SMG 크리에이티브 연결. 온인터앱 v145 방식. 알림 없음.
(function (G) {
  var prevBoot = G.SMGC_BOOT;
  G.SMGC_BOOT = function (S) {
    if (prevBoot) prevBoot(S);
    try { boot(S); } catch (e) { console.error(e); }
  };
  var prevAfter = null;
  function boot(S) {
    if (!G.SMGIbsched) return;
    G.SMGIbsched.install({
      routes: S.routes,
      render: function () { return S.render(); },
      toast: function (m) {
        var el = document.getElementById('kitMsg');
        if (!el) {
          el = document.createElement('div');
          el.id = 'kitMsg';
          var app = document.getElementById('app');
          if (app) app.insertBefore(el, app.firstChild);
        }
        el.className = 'msg';
        el.textContent = m;
      },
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
        var s = await S.getDoc(S.doc(S.db, 'inboundSchedules', id));
        return s.exists() ? s.data() : null;
      },
      saveDoc: async function (d) {
        await S.setDoc(S.doc(S.db, 'inboundSchedules', d.store), JSON.parse(JSON.stringify(d)));
      },
      deleteDoc: async function (id) {
        await S.deleteDoc(S.doc(S.db, 'inboundSchedules', id));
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
