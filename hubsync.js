/*!
 * hubsync.js — مزامنة تلقائية لتطبيقات لوحة سعد الخاصة مع المستودع الخاص lab-data
 * مستقل تماماً عن sync.js الخاص بالمختبر (لا يلمس مفاتيحه ولا ملفاته).
 * - الجهاز يُربط مرة واحدة بمفتاح GitHub (يُحفظ على الجهاز نفسه، بلا رقم سري).
 * - البيانات تُحفظ في lab-data/apps/saad-<app>.json وتُسحب عند الفتح وتُرفع بعد كل تعديل.
 * - جهاز غير مربوط = التطبيق يعمل فارغاً ولا يرى أي بيانات.
 * الاستخدام (أول سكربت في <head>):
 *   <script src="hubsync.js?v=1" data-app="saad-finance" data-keys="financeProPlusV9,monthlyArchiveV8"></script>
 *   (في اللوحة بدون data-app: يوفّر window.HubSync للربط وعرض الحالة)
 */
(function () {
  'use strict';
  if (window.HubSync) return;
  var me = document.currentScript, ds = (me && me.dataset) || {};
  var APP = ds.app || '', KEYS = (ds.keys || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  var CFG = 'saadhub.cfg', TKEY = 'saadhub.t.' + APP, REPO = 'lab-data', PATH = 'apps/' + APP + '.json';
  var LS = window.localStorage, origSet = Storage.prototype.setItem, origRemove = Storage.prototype.removeItem;
  var sha = null, ready = false, timer = null, state = 'idle', badge = null;

  function cfg() { try { var c = JSON.parse(LS.getItem(CFG) || 'null'); return c && c.token ? c : null; } catch (e) { return null; } }
  function lget(k) { try { return LS.getItem(k); } catch (e) { return null; } }
  function lset(k, v) { try { origSet.call(LS, k, v); } catch (e) {} }
  function b64e(s) { var b = new TextEncoder().encode(s), o = ''; for (var i = 0; i < b.length; i += 32768) o += String.fromCharCode.apply(null, b.subarray(i, i + 32768)); return btoa(o); }
  function b64d(s) { return new TextDecoder().decode(Uint8Array.from(atob(String(s).replace(/\s/g, '')), function (c) { return c.charCodeAt(0); })); }

  function gh(path, opts) {
    var c = cfg(); opts = opts || {};
    return fetch('https://api.github.com/repos/' + encodeURIComponent(c.owner) + '/' + REPO + '/' + path, {
      method: opts.method || 'GET', cache: 'no-store', body: opts.body,
      headers: { 'Authorization': 'Bearer ' + c.token, 'Accept': 'application/vnd.github+json', 'Content-Type': 'application/json' }
    });
  }

  // ---------- الشارة ----------
  function paint(s, msg) {
    state = s;
    if (!badge) return;
    var t = { idle: '⏳', ok: '☁️ محفوظ', saving: '⏫ جاري الحفظ', pending: '✏️ سيُحفظ', err: '⚠️ لم يُحفظ', off: '' }[s];
    badge.textContent = t; badge.title = msg || '';
    badge.style.display = s === 'off' ? 'none' : '';
    badge.style.background = s === 'err' ? '#fbe9e7' : '#ffffffee';
  }
  function mkBadge() {
    if (!APP || badge) return;
    badge = document.createElement('div');
    badge.style.cssText = 'position:fixed;bottom:10px;left:10px;z-index:99999;font:12px Tahoma,Arial;padding:5px 10px;border-radius:14px;box-shadow:0 2px 8px rgba(0,0,0,.18);direction:rtl;cursor:pointer';
    badge.onclick = function () { if (state === 'err') push(); else alert(badge.title || 'البيانات متزامنة مع المستودع الخاص'); };
    document.body.appendChild(badge); paint(state);
  }

  // ---------- السحب والرفع ----------
  function pull() {
    return gh('contents/' + PATH + '?t=' + Date.now()).then(function (r) {
      if (r.status === 404) return null;
      if (!r.ok) throw { status: r.status };
      return r.json();
    });
  }
  function collect() { var d = {}; KEYS.forEach(function (k) { var v = lget(k); if (v != null) d[k] = v; }); return d; }

  function push() {
    if (!ready || !cfg()) return;
    clearTimeout(timer); paint('saving');
    var t = +lget(TKEY) || Date.now();
    var body = JSON.stringify({ app: APP, t: t, data: collect() });
    return gh('contents/' + PATH, { method: 'PUT', body: JSON.stringify({ message: 'sync ' + APP, content: b64e(body), sha: sha || undefined }) })
      .then(function (r) {
        if (r.status === 409 || r.status === 422) { return pull().then(function (j) { sha = j && j.sha; return push(); }); }
        if (!r.ok) throw { status: r.status };
        return r.json().then(function (j) { sha = j.content && j.content.sha; paint('ok', 'آخر حفظ: ' + new Date().toLocaleTimeString('ar-SA')); });
      })
      .catch(function (e) { paint('err', errMsg(e)); });
  }
  function errMsg(e) {
    return e && e.status === 401 ? 'مفتاح GitHub منتهي أو غير صالح — أعد ربط الجهاز من لوحة سعد' :
      e && e.status === 404 ? 'المستودع lab-data غير مضاف للمفتاح' :
      e && e.status === 403 ? 'المفتاح لا يملك صلاحية الكتابة' : 'لا يوجد اتصال — سيُحفظ عند عودة الاتصال';
  }
  function schedule() { if (!ready) return; lset(TKEY, String(Date.now())); paint('pending'); clearTimeout(timer); timer = setTimeout(push, 1500); }

  // التقاط تعديلات التطبيق
  if (APP && KEYS.length) {
    Storage.prototype.setItem = function (k, v) { origSet.call(this, k, v); if (this === LS && KEYS.indexOf(k) >= 0) schedule(); };
    Storage.prototype.removeItem = function (k) { origRemove.call(this, k); if (this === LS && KEYS.indexOf(k) >= 0) schedule(); };
    window.addEventListener('pagehide', function () { if (state === 'pending') push(); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden' && state === 'pending') push(); });
  }

  function start() {
    mkBadge();
    if (!APP || !KEYS.length) return;
    if (!cfg()) { paint('off'); return; }
    paint('idle');
    pull().then(function (j) {
      sha = j && j.sha;
      var doc = j ? JSON.parse(b64d(j.content)) : null;
      var lt = +lget(TKEY) || 0;
      if (doc && doc.data && (doc.t || 0) > lt) {
        // السحابة أحدث: طبّق وأعد التحميل مرة واحدة
        var changed = false;
        KEYS.forEach(function (k) { var v = doc.data[k]; if (v != null && lget(k) !== v) { lset(k, v); changed = true; } });
        lset(TKEY, String(doc.t || Date.now()));
        var flag = 'saadhub.reloaded.' + APP;
        if (changed && sessionStorage.getItem(flag) !== String(doc.t)) { sessionStorage.setItem(flag, String(doc.t)); location.reload(); return; }
        ready = true; paint('ok', 'محدّث من المستودع');
      } else {
        ready = true;
        if (!doc || lt > (doc.t || 0)) { if (Object.keys(collect()).length) push(); else paint('ok'); }
        else paint('ok', 'متزامن');
      }
    }).catch(function (e) { ready = true; paint('err', errMsg(e)); });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

  // ---------- واجهة اللوحة ----------
  window.HubSync = {
    linked: function () { return !!cfg(); },
    link: function (owner, token) {
      owner = (owner || '').trim(); token = (token || '').trim();
      return fetch('https://api.github.com/repos/' + encodeURIComponent(owner) + '/' + REPO, {
        cache: 'no-store', headers: { 'Authorization': 'Bearer ' + token, 'Accept': 'application/vnd.github+json' }
      }).then(function (r) {
        if (r.status === 401) throw new Error('المفتاح غير صالح — انسخه كاملاً');
        if (r.status === 404) throw new Error('المفتاح لا يشمل مستودع lab-data أو اسم الحساب خطأ');
        if (!r.ok) throw new Error('تعذّر التحقق (' + r.status + ')');
        lset(CFG, JSON.stringify({ owner: owner, token: token }));
        return true;
      });
    },
    check: function () {
      if (!cfg()) return Promise.resolve('off');
      var c = cfg(); return fetch('https://api.github.com/repos/' + encodeURIComponent(c.owner) + '/' + REPO, { cache: 'no-store', headers: { 'Authorization': 'Bearer ' + c.token, 'Accept': 'application/vnd.github+json' } }).then(function (r) { return r.ok ? 'ok' : (r.status === 401 ? 'expired' : 'err'); }).catch(function () { return 'net'; });
    },
    unlink: function () { try { origRemove.call(LS, CFG); } catch (e) {} }
  };
})();
