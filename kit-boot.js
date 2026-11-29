// SMG 크리에이티브 ↔ 공통 재고 키트(stockkit.js) 연결. 온인터앱 v142 방식 재고관리.
(function (G) {
  var prevBoot = G.SMGC_BOOT;
  G.SMGC_BOOT = function (S) {
    if (prevBoot) prevBoot(S);
    try { install(S); } catch (e) { console.error(e); }
  };
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function install(S) {
    if (!G.SMGKit) return;
    var LN = {};
    var allActive = async function () { var a = await S.locations(true); a.forEach(function (l) { LN[l.id] = l.name; }); return a.filter(function (l) { return l.active !== false; }); };
    var me = function () { var q = S.me() || {}; return { uid: q.uid, name: q.owner ? '관리자' : (q.name || q.email || ''), email: q.email || '', role: q.role, locations: q.locations || [] }; };
    G.SMGKit.install({
      routes: S.routes, render: S.render, download: function (n, rows) { return S.download(n, rows); }, today: S.today, xlsx: S.xlsx,
      canAll: function () { return !!S.canAll(); }, curLoc: function () { try { return S.curLoc(); } catch (e) { return ''; } }, locName: function (id) { return LN[id] || id || ''; },
      fb: { db: S.db, doc: S.doc, getDoc: S.getDoc, getDocs: S.getDocs, setDoc: S.setDoc, deleteDoc: S.deleteDoc, updateDoc: function (r, d) { return S.setDoc(r, d, { merge: true }); },
        collection: S.collection, query: S.query, where: S.where, orderBy: S.orderBy, limit: S.limit, runTransaction: S.runTransaction, serverTimestamp: S.stamp },
      me: me, products: function () { return S.products(); }, stockMap: function (ids) { return S.stockMap(ids); },
      locs: async function () { var m = me(); return (await allActive()).filter(function (l) { return S.canAll() || m.locations.indexOf(l.id) >= 0; }); },
      wlocs: async function () { return (await allActive()).filter(function (l) { return S.canLoc(l.id); }); },
      allLocs: allActive,
      aliases: { '/audit': '/count' }
    });
    var prevAfter = G.SMGC_AFTER;
    G.SMGC_AFTER = function (path, params) {
      if (prevAfter) prevAfter(path, params);
      try { after(S, path, params); } catch (e) { console.error(e); }
    };
  }
  function navLink(label, href, text) {
    var host = null;
    document.querySelectorAll('nav .ncl').forEach(function (g) { var t = g.querySelector('.ncl-t'); if (t && t.textContent.trim() === label) host = g.querySelector('.ncl-i'); });
    if (!host || host.querySelector('a[href="' + href + '"]')) return;
    var a = document.createElement('a'); a.href = href; a.textContent = text;
    if ((location.hash.split('?')[0] || '#/') === href) a.className = 'on';
    host.appendChild(a);
  }
  function note(t, err) { var m = document.getElementById('kitMsg'); if (!m) { m = document.createElement('div'); m.id = 'kitMsg'; var app = document.getElementById('app'); app.insertBefore(m, app.firstChild); } m.className = err ? 'err' : 'msg'; m.textContent = t; }
  function after(S, path, params) {
    navLink('입출고', '#/files', '업로드 기록');
    var K = G.SMGKit;
    if (path === '/products') {
      var pi = document.getElementById('pi'), pib = document.getElementById('pib');
      if (pi) { pi.accept = '.csv,.xlsx,.xls'; var lb = pi.closest('label'); if (lb && lb.firstChild && lb.firstChild.nodeType === 3) lb.firstChild.textContent = '상품 파일 가져오기 (엑셀·CSV · sku, barcode, name, category, price, safety_stock 열 · 있는 상품은 적은 칸만 고치고 원가는 그대로) '; }
      if (pib && !document.getElementById('ptpl')) {
        var tb = document.createElement('button'); tb.type = 'button'; tb.className = 'sec'; tb.id = 'ptpl'; tb.textContent = '상품 양식 받기'; pib.parentNode.insertBefore(tb, pib.nextSibling);
        tb.onclick = function () { K.template('products'); };
        pib.onclick = async function () { var f = pi.files[0]; if (!f) return; pib.disabled = true; var msg;
          try { var r = await K.importProducts(f); msg = ['상품 ' + r.n + '개 반영했어요' + (r.skip ? ' (예시 줄 ' + r.skip + '개 건너뜀)' : ''), 0]; } catch (x) { msg = ['가져오기 실패: ' + (x.code === 'permission-denied' ? '권한 없음' : x.message), 1]; }
          await S.render(); note(msg[0], msg[1]); };
      }
      if (S.canEdit()) document.querySelectorAll('#ptab tbody a[href^="#/product?id="]').forEach(function (a) {
        if (a.parentNode.querySelector('[data-pdel]')) return;
        var id = decodeURIComponent(a.getAttribute('href').split('id=')[1] || '');
        var b = document.createElement('button'); b.type = 'button'; b.className = 'sec kmini'; b.dataset.pdel = id; b.textContent = '삭제'; b.style.marginLeft = '6px';
        b.onclick = async function () { if (!confirm('이 상품을 삭제할까요? 재고·이력 기록은 남아요.')) return; var msg;
          try { await K.deleteProduct(id); msg = ['상품을 삭제했어요', 0]; } catch (x) { msg = ['삭제 실패: ' + (x.code === 'permission-denied' ? '권한 없음' : x.message), 1]; }
          await S.render(); note(msg[0], msg[1]); };
        a.parentNode.appendChild(b);
      });
    }
    if (path === '/product') {
      var id = params && params.get && params.get('id');
      var btns = document.querySelector('#pe .btns');
      if (id && btns && S.canEdit() && !document.getElementById('pdel1')) {
        var d = document.createElement('button'); d.type = 'button'; d.className = 'sec'; d.id = 'pdel1'; d.textContent = '상품 삭제'; btns.appendChild(d);
        d.onclick = async function () { if (!confirm('이 상품을 삭제할까요? 재고·이력 기록은 남아요.')) return; try { await K.deleteProduct(id); location.hash = '#/products'; } catch (x) { note('삭제 실패: ' + x.message, 1); } };
      }
    }
    if (path === '/costimport') {
      var go = document.getElementById('cigo');
      if (go && !document.getElementById('ctpl')) { var c = document.createElement('button'); c.type = 'button'; c.className = 'sec'; c.id = 'ctpl'; c.textContent = '원가 양식 받기'; go.parentNode.insertBefore(c, go.nextSibling); c.onclick = function () { K.template('cost'); }; }
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
