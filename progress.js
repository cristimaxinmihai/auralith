/* Progress: Game Center leaderboard + daily gift, shared by Cristian's games.
 *
 * - Signs the player in to Game Center (Apple's own banner, no account of ours).
 * - Sends the highest level reached to the game's leaderboard.
 * - Shows "Leaderboard" buttons and a rank line: your place, who is just ahead, who is just behind.
 * - Daily gift with a streak: every day you open the game you get a "Skip level" token (3 on day 7).
 *
 * Kit games are detected automatically. Other games call:
 *   Progress.init({ board, level: () => highestLevelReached, skip: () => {...}, titlePanel, menuPanel, losePanel, btnClass })
 *   Progress.submit()   after a level is won
 */
(function () {
  'use strict';
  var P = {};
  window.Progress = P;
  var cfg = null, GC = null, signedIn = false, rankInfo = null;
  var STORE = 'progress_v1';
  var st = { day: '', streak: 0, skips: 0, sent: 0 };

  function $(id) { return document.getElementById(id); }
  function today() { var d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function dayDiff(a, b) {
    if (!a) return 99;
    var pa = a.split('-'), pb = b.split('-');
    var da = new Date(+pa[0], +pa[1] - 1, +pa[2]), db = new Date(+pb[0], +pb[1] - 1, +pb[2]);
    return Math.round((db - da) / 86400000);
  }
  function load() { try { var o = JSON.parse(localStorage.getItem(STORE + '_' + cfg.key) || 'null'); if (o) for (var k in o) st[k] = o[k]; } catch (e) {} }
  function save() { try { localStorage.setItem(STORE + '_' + cfg.key, JSON.stringify(st)); } catch (e) {} }
  function native() { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); }

  // ---------- styles ----------
  function css() {
    var s = document.createElement('style');
    s.textContent =
      '.pgRank{font:600 14px/1.35 system-ui,-apple-system,sans-serif;opacity:.85;margin:8px 0 2px;text-align:center}' +
      '.pgRank b{font-weight:800}' +
      '.pgGift{position:fixed;inset:0;z-index:900000;display:flex;align-items:center;justify-content:center;background:rgba(10,12,30,.55);opacity:0;pointer-events:none;transition:opacity .25s}' +
      '.pgGift.on{opacity:1;pointer-events:auto}' +
      '.pgCard{width:min(320px,86vw);background:#fff;color:#1d2340;border-radius:24px;padding:22px 20px 18px;text-align:center;box-shadow:0 20px 60px rgba(0,0,0,.35);font-family:system-ui,-apple-system,sans-serif;transform:scale(.9);transition:transform .25s}' +
      '.pgGift.on .pgCard{transform:scale(1)}' +
      '.pgCard h3{margin:0 0 4px;font-size:24px}' +
      '.pgCard p{margin:6px 0 12px;font-size:15px;opacity:.8}' +
      '.pgDays{display:flex;gap:6px;justify-content:center;margin:12px 0}' +
      '.pgDays span{width:34px;height:42px;border-radius:10px;background:#eef1fb;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:11px;font-weight:700;color:#7a82a8}' +
      '.pgDays span i{font-style:normal;font-size:16px}' +
      '.pgDays span.done{background:#ffd34d;color:#5a3d00}' +
      '.pgDays span.now{background:#34c77b;color:#fff;transform:scale(1.12)}' +
      '.pgOk{border:0;border-radius:16px;background:#2f8cff;color:#fff;font:800 18px system-ui,-apple-system,sans-serif;padding:13px 0;width:100%}';
    document.head.appendChild(s);
  }

  // ---------- Game Center ----------
  // iPhone only: on Android there is no Game Center, so the leaderboard buttons are not shown
  function android() { return !!(window.Capacitor && window.Capacitor.getPlatform && window.Capacitor.getPlatform() === 'android'); }
  function plugin() { return window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.GameCenterLite; }
  function signIn() {
    if (!GC) return Promise.resolve(false);
    return GC.signIn().then(function (r) { signedIn = !!(r && r.authenticated); return signedIn; }, function () { return false; });
  }
  // ---------- App Store rating prompt (Apple's own pop-up) ----------
  // Only at a happy moment (a new level / new best), only for players who came back on 2+ different days,
  // at most once every 60 days and 3 times in total. Apple itself also caps it at 3 times a year.
  var startT = Date.now();
  function maybeReview(lvl) {
    var pl = plugin();
    if (!native() || !pl || !pl.requestReview) return;
    if (Date.now() - startT < 60000) return;
    if (lvl < (cfg.reviewAt || 10) || (st.playDays || 0) < 2 || (st.rv || 0) >= 3) return;
    var t = today();
    if (st.rvDay && dayDiff(st.rvDay, t) < 60) return;
    st.rv = (st.rv || 0) + 1; st.rvDay = t; save();
    setTimeout(function () { try { pl.requestReview().catch(function () {}); } catch (e) {} }, 1800);
  }
  P.submit = function () {
    var lvl = Math.floor(cfg.level() || 0);
    if (lvl > (st.best || 0)) { st.best = lvl; save(); maybeReview(lvl); }
    if (!GC || !signedIn || lvl <= 0) return;
    if (lvl <= st.sent) { refreshRank(); return; }
    GC.submitScore({ leaderboardId: cfg.board, score: lvl }).then(function (r) {
      if (r && r.ok) { st.sent = lvl; save(); }
      refreshRank();
    }, function () {});
  };
  P.show = function () {
    if (android()) return;
    if (!GC) { tip('Leaderboards work in the App Store version'); return; }
    (signedIn ? Promise.resolve(true) : signIn()).then(function (ok) {
      if (!ok) { tip('Sign in to Game Center in iPhone Settings to see the leaderboard'); return; }
      P.submit();
      GC.showLeaderboard({ leaderboardId: cfg.board });
    });
  };
  function refreshRank() {
    if (!GC || !signedIn) return;
    GC.getRank({ leaderboardId: cfg.board }).then(function (r) { if (r && r.ok && r.rank > 0) { rankInfo = r; paintRank(); } }, function () {});
  }
  function rankText() {
    if (!rankInfo) return '';
    var r = rankInfo, t = '🏆 You are <b>#' + r.rank.toLocaleString() + '</b>' + (r.total ? ' of ' + r.total.toLocaleString() : '');
    if (r.above && r.above.name) {
      var gap = Math.max(1, r.above.score - r.score);
      t += '<br>' + gap + ' ' + (cfg.unit || 'level') + (gap === 1 ? '' : 's') + ' behind <b>' + esc(r.above.name) + '</b>';
    } else if (r.rank === 1) t += '<br>You are the champion! 👑';
    return t;
  }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function paintRank() { var els = document.querySelectorAll('.pgRank'); for (var i = 0; i < els.length; i++) { els[i].innerHTML = rankText(); els[i].style.display = rankInfo ? 'block' : 'none'; } }

  // ---------- skip tokens ----------
  function paintSkips() {
    var els = document.querySelectorAll('.pgSkip');
    for (var i = 0; i < els.length; i++) { els[i].textContent = '⏭ Skip level (' + st.skips + ')'; els[i].style.display = (st.skips > 0 && cfg.skip) ? 'block' : 'none'; }
  }
  function useSkip() {
    if (st.skips <= 0 || !cfg.skip) return;
    st.skips--; save(); paintSkips();
    cfg.skip();
  }

  // ---------- daily gift ----------
  function daily() {
    if (cfg.noGift) return;
    var t = today(), d = dayDiff(st.day, t);
    if (d === 0) return;
    st.streak = d === 1 ? (st.streak % 7) + 1 : 1;
    st.day = t;
    var gift = st.streak === 7 ? 3 : 1;
    if (cfg.gift) cfg.gift(gift); else st.skips = Math.min(st.skips + gift, 20);
    save(); paintSkips();
    setTimeout(function () { showGift(gift); }, 900);
  }
  function showGift(gift) {
    var days = '';
    for (var i = 1; i <= 7; i++) days += '<span class="' + (i < st.streak ? 'done' : i === st.streak ? 'now' : '') + '"><i>' + (i === 7 ? '🎁' : (cfg.giftIcon || '⏭')) + '</i>D' + i + '</span>';
    var w = document.createElement('div'); w.className = 'pgGift';
    w.innerHTML = '<div class="pgCard"><h3>Daily gift! 🎉</h3><p>Day ' + st.streak + ' in a row' + (st.streak > 1 ? ' 🔥' : '') + '</p><div class="pgDays">' + days + '</div>' +
      (cfg.giftText ? '<p>' + cfg.giftText(gift) + '</p>' : '<p><b>+' + gift + ' Skip level</b> token' + (gift > 1 ? 's' : '') + '.<br>Stuck? Use it from the ' + (cfg.skipWhere || 'pause menu') + '.</p>') + '<button class="pgOk">Collect</button></div>';
    document.body.appendChild(w);
    requestAnimationFrame(function () { w.classList.add('on'); });
    w.querySelector('.pgOk').onclick = function () { w.classList.remove('on'); setTimeout(function () { w.remove(); }, 300); };
  }

  // ---------- UI ----------
  function tip(s) { if (window.Kit && Kit.tip) Kit.tip(s, 2600); else if (typeof window.tip === 'function') window.tip(s, 2600); else if (window.toast) window.toast(s); }
  function addButtons(panel, before, withSkip) {
    if (!panel) return;
    var rank = document.createElement('div'); rank.className = 'pgRank'; rank.style.display = 'none';
    var b = document.createElement('button'); b.className = cfg.btnClass; b.textContent = '🏆 Leaderboard'; b.onclick = P.show;
    if (android()) b.style.display = 'none';
    var ref = before ? panel.querySelector(before) : null;
    if (withSkip) {
      var s = document.createElement('button'); s.className = cfg.btnClass + ' pgSkip'; s.style.display = 'none'; s.onclick = useSkip;
      if (ref) panel.insertBefore(s, ref); else panel.appendChild(s);
    }
    if (ref) { panel.insertBefore(rank, ref); panel.insertBefore(b, ref); } else { panel.appendChild(rank); panel.appendChild(b); }
  }
  function addSkipOnly(panel, before) {
    if (!panel) return;
    var s = document.createElement('button'); s.className = cfg.btnClass + ' pgSkip'; s.style.display = 'none'; s.onclick = useSkip;
    var ref = before ? panel.querySelector(before) : null;
    if (ref) panel.insertBefore(s, ref); else panel.appendChild(s);
  }

  P.skips = function () { return st.skips; };
  P.useSkip = useSkip;
  P.hasBoard = function () { return !android(); };

  P.init = function (c) {
    if (cfg) return;
    cfg = c; cfg.btnClass = cfg.btnClass || '';
    load(); css();
    if (st.lastPlay !== today()) { st.lastPlay = today(); st.playDays = (st.playDays || 0) + 1; save(); }
    addButtons(cfg.titlePanel, cfg.titleBefore, false);
    addButtons(cfg.menuPanel, cfg.menuBefore, true);
    if (cfg.losePanel) addSkipOnly(cfg.losePanel, cfg.loseBefore);
    paintSkips();
    daily();
    if (native()) {
      GC = plugin() || null;
      if (GC) setTimeout(function () { signIn().then(function (ok) { if (ok) P.submit(); }); }, 1500);
    }
  };

  // ---------- automatic hook-up for Kit games ----------
  function kitHook() {
    var K = window.Kit;
    if (!K || !K.cfg || !$('kTitle')) return false;
    var board = (window.PROGRESS && window.PROGRESS.board) || (K.cfg.key + '_highest_level');
    P.init({
      key: K.cfg.key, board: board,
      level: function () { return (K.S.level || 1) - 1; },
      skip: function () {
        K.hide('kMenu'); K.hide('kLose'); K.paused = false;
        K.S.level = Math.max(K.S.level, K.level + 1); K.save();
        K.play(K.level + 1); P.submit();
      },
      btnClass: 'kBig ghost sm',
      titlePanel: $('kTitle').querySelector('.kPanel'), titleBefore: null,
      menuPanel: $('kMenu').querySelector('.kPanel'), menuBefore: '#kHowB',
      losePanel: $('kLose').querySelector('.kPanel'), loseBefore: '#kAgain'
    });
    var win = K.win;
    K.win = function () { var r = win.apply(K, arguments); setTimeout(P.submit, 600); return r; };
    return true;
  }
  if (!window.PROGRESS_MANUAL) {
    var tries = 0;
    (function wait() { if (kitHook() || ++tries > 80) return; setTimeout(wait, 100); })();
  }
})();
