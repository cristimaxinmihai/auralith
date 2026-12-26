/* Monetize: AdMob ads (rewarded + interstitial) and a one-time "Remove Ads" purchase.
 * Shared by Cristian's Capacitor games. Works only inside the iPhone app; in a browser it stays silent.
 *
 * Each game sets window.MONETIZE_CONFIG before this file loads:
 *   testing:      true  -> Google's test ads (safe while developing). Set false for the App Store build.
 *   interstitial: your AdMob interstitial ad unit ID   (ca-app-pub-XXXX/YYYY)
 *   rewarded:     your AdMob rewarded ad unit ID       (ca-app-pub-XXXX/ZZZZ)
 *   removeAdsId:  the In-App Purchase product ID from App Store Connect
 *   key:          short name used for saving on the phone
 *   firstLevel:   no full-screen ads before this level
 *   every:        show a full-screen ad every N level ends
 *   minGapSec:    and never more often than this many seconds
 *
 * Developer test mode: in the "More games" panel tap the title 7 times -> this phone shows only Google test ads
 * (safe to tap). Tap 7 times again to go back to real ads. Stored per phone, survives restarts.
 *
 * Sound after ads: a full-screen ad takes over the iPhone's audio and used to leave the game silent until
 * it was restarted. This file now pauses the game's sound while an ad is up and switches it back on when
 * the ad closes (and on the next tap, with a 1 s check as a safety net). Works for any game that uses
 * Web Audio or <audio>, no change needed in the game itself.
 *
 * Cross-promotion: now and then, when no paid ad is shown at a level end, a card advertises one of
 * Cristian's other games (never the game itself, never to players who bought Remove Ads).
 * The list lives in one file (PROMO_URL) so new games appear in every game without an app update.
 *
 * Kids (COPPA): on the first start the game asks once, neutrally, "What year were you born?". Players under 13
 * get only non-personalized, family-safe ads (AdMob child-directed tag), never see Apple's tracking question or
 * the cross-promo cards, and links to other games open only after a grown-up answers a sum.
 */
(function () {
  'use strict';
  // ---------- sound back after ads ----------
  var ctxs = [], toWake = [], media = [], mediaWake = [], adUp = false, wakeUntil = 0;
  function reg(c) { if (c && ctxs.indexOf(c) < 0) ctxs.push(c); }
  [window.BaseAudioContext, window.AudioContext, window.webkitAudioContext].forEach(function (K) {
    var P = K && K.prototype; if (!P || P.__mzHook) return;
    try { Object.defineProperty(P, '__mzHook', { value: true }); } catch (e) { return; }
    ['createGain', 'createOscillator', 'createBufferSource', 'createBiquadFilter', 'createBuffer', 'createDynamicsCompressor', 'resume'].forEach(function (m) {
      var o = P[m]; if (typeof o !== 'function') return;
      P[m] = function () { reg(this); return o.apply(this, arguments); };
    });
  });
  if (window.HTMLMediaElement) {
    var mp = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { if (media.indexOf(this) < 0) media.push(this); return mp.apply(this, arguments); };
  }
  function soundWake() {
    if (adUp || document.hidden) return;
    var late = Date.now() < wakeUntil;
    ctxs.forEach(function (c) {
      if (c.state === 'interrupted' || (late && toWake.indexOf(c) >= 0 && c.state !== 'running' && c.state !== 'closed')) {
        try { var p = c.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) {}
      }
    });
    if (late) mediaWake.forEach(function (a) { if (a.paused) { try { var p = a.play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} } });
    if (!late) { toWake = []; mediaWake = []; }
  }
  function soundPause() {
    adUp = true; toWake = []; mediaWake = [];
    ctxs.forEach(function (c) { if (c.state === 'running') { toWake.push(c); try { c.suspend(); } catch (e) {} } });
    media.forEach(function (a) { if (!a.paused) { mediaWake.push(a); try { a.pause(); } catch (e) {} } });
  }
  function soundBack() {
    adUp = false; wakeUntil = Date.now() + 15000;
    soundWake(); [250, 800, 2000, 4000].forEach(function (t) { setTimeout(soundWake, t); });
  }
  ['pointerdown', 'touchend', 'keydown'].forEach(function (ev) { document.addEventListener(ev, soundWake, true); });
  document.addEventListener('visibilitychange', soundWake);
  setInterval(soundWake, 1000);

  var C = window.MONETIZE_CONFIG || {};
  // Android (Google Play) has its own AdMob ad units: MONETIZE_CONFIG.android
  var ANDROID = !!(window.Capacitor && window.Capacitor.getPlatform && window.Capacitor.getPlatform() === 'android');
  if (ANDROID) C = Object.assign({}, C, C.android || {});
  var TEST = ANDROID ? { interstitial: 'ca-app-pub-3940256099942544/1033173712', rewarded: 'ca-app-pub-3940256099942544/5224354917' }
    : { interstitial: 'ca-app-pub-3940256099942544/4411468910', rewarded: 'ca-app-pub-3940256099942544/1712485313' };
  // Secret per-phone test mode (for the developer's own iPhone): tap the "MORE GAMES FROM US" title 7 times.
  var devTest = false;
  try { devTest = localStorage.getItem('ads_test_device') === '1'; } catch (e) {}
  var useTest = C.testing !== false || devTest;
  // with testing:false, an empty ad unit ID simply switches that kind of ad off
  var IDS = useTest ? TEST : { interstitial: C.interstitial || '', rewarded: C.rewarded || '' };
  var KEY = (C.key || 'game') + '_noads';
  var cap = window.Capacitor;
  var native = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  var AdMob = native && cap.Plugins && cap.Plugins.AdMob;

  // ---------- age (asked once, on the first start) ----------
  var AGEKEY = 'mz_birth_year', birth = 0;
  try { birth = parseInt(localStorage.getItem(AGEKEY), 10) || 0; } catch (e) {}
  var kid = !!birth && new Date().getFullYear() - birth < 13;
  function askAge(cb) {
    if (birth || !native) return cb();
    css();
    var bg = document.createElement('div'); bg.className = 'xp-bg';
    var card = document.createElement('div'); card.className = 'xp-card'; bg.appendChild(card);
    var y = new Date().getFullYear(), opts = '<option value="">Choose the year</option>';
    for (var i = y; i >= y - 100; i--) opts += '<option value="' + i + '">' + i + '</option>';
    card.innerHTML = '<div class="xp-k">Before you play</div><div class="xp-n">What year were you born?</div>' +
      '<select class="xp-sel">' + opts + '</select><button class="xp-go" disabled>Continue</button>';
    var sel = card.querySelector('select'), go = card.querySelector('button');
    sel.onchange = function () { go.disabled = !sel.value; };
    go.onclick = function () {
      birth = parseInt(sel.value, 10) || 0; if (!birth) return;
      kid = y - birth < 13;
      try { localStorage.setItem(AGEKEY, String(birth)); } catch (e) {}
      bg.parentNode.removeChild(bg); cb();
    };
    document.body.appendChild(bg);
  }
  // a grown-up answers a sum before a child can leave the game for the store
  function parentGate(ok) {
    var a = 6 + Math.floor(Math.random() * 4), b = 6 + Math.floor(Math.random() * 4);
    overlay(function (card, close) {
      card.innerHTML = '<div class="xp-k">Ask a grown-up</div><div class="xp-n">What is ' + a + ' × ' + b + '?</div>' +
        '<input class="xp-sel" inputmode="numeric" maxlength="3" autocomplete="off"><button class="xp-go">OK</button><button class="xp-no">Cancel</button>';
      var inp = card.querySelector('input'), bt = card.querySelectorAll('button');
      bt[0].onclick = function () { var right = parseInt(inp.value, 10) === a * b; close(); if (right) ok(); };
      bt[1].onclick = close;
    });
  }

  var noAds = false;
  try { noAds = localStorage.getItem(KEY) === '1'; } catch (e) {}
  var interReady = false, rewardReady = false, adsOn = false;
  var levelEnds = 0, lastAdAt = Date.now();
  var price = null, iapOk = false, listeners = [];
  var pendingInter = null, pendingReward = null, gotReward = false;

  function emit() { listeners.forEach(function (f) { try { f(); } catch (e) {} }); }
  function setNoAds() {
    if (noAds) return;
    noAds = true;
    try { localStorage.setItem(KEY, '1'); } catch (e) {}
    emit();
  }

  // ---------- ads ----------
  function loadInter() {
    if (!adsOn || noAds || interReady || !IDS.interstitial) return;
    AdMob.prepareInterstitial({ adId: IDS.interstitial, isTesting: useTest, npa: kid })
      .then(function () { interReady = true; })
      .catch(function () { setTimeout(loadInter, 45000); });
  }
  function loadReward() {
    if (!adsOn || rewardReady || !IDS.rewarded) return;
    AdMob.prepareRewardVideoAd({ adId: IDS.rewarded, isTesting: useTest, npa: kid })
      .then(function () { rewardReady = true; emit(); })
      .catch(function () { setTimeout(loadReward, 45000); });
  }
  // tell the game when a full-screen ad opens and closes
  function adEvent(n) { if (n === 'adstart') soundPause(); else soundBack(); try { document.dispatchEvent(new Event('monetize:' + n)); } catch (e) {} }
  function finishInter() { if (adUp) adEvent('adend'); var f = pendingInter; pendingInter = null; interReady = false; lastAdAt = Date.now(); loadInter(); if (f) f(); }
  function finishReward() { if (adUp) adEvent('adend'); var f = pendingReward; pendingReward = null; rewardReady = false; var ok = gotReward; gotReward = false; loadReward(); emit(); if (f) f(ok); }

  async function setupAds() {
    if (!AdMob) return;
    // EU/UK consent form (Google UMP), then Apple's tracking question
    try {
      var ci = await AdMob.requestConsentInfo({ tagForUnderAgeOfConsent: kid });
      if (ci && ci.isConsentFormAvailable && ci.status === 'REQUIRED') await AdMob.showConsentForm();
    } catch (e) {}
    try {
      var t = kid ? null : await AdMob.trackingAuthorizationStatus();
      if (t && t.status === 'notDetermined') await AdMob.requestTrackingAuthorization();
    } catch (e) {}
    var init = { initializeForTesting: useTest };
    if (kid) { init.tagForChildDirectedTreatment = true; init.tagForUnderAgeOfConsent = true; init.maxAdContentRating = 'General'; }
    try { await AdMob.initialize(init); } catch (e) { return; }
    adsOn = true;
    AdMob.addListener('interstitialAdDismissed', finishInter);
    AdMob.addListener('interstitialAdFailedToShow', finishInter);
    AdMob.addListener('onRewardedVideoAdReward', function () { gotReward = true; });
    AdMob.addListener('onRewardedVideoAdDismissed', finishReward);
    AdMob.addListener('onRewardedVideoAdFailedToShow', finishReward);
    loadInter(); loadReward();
  }


  // ---------- cross-promotion of Cristian's other games ----------
  var PROMO_URL = 'https://raw.githubusercontent.com/cristimaxinmihai/auralith/main/games.json';
  var IMG = 'https://is1-ssl.mzstatic.com/image/thumb/';
  var PROMO = { enabled: true, firstLevel: 3, every: 5, gapSec: 150, games: [
    { key: 'pixelparade', id: '6839054283', name: 'Pixel Parade', tag: 'Sort the belt, paint the picture', color: '#ff7aa8', icon: IMG + 'Purple221/v4/af/dc/9c/afdc9cb8-e9ec-d8c0-bb67-fe4ebd85bb41/AppIcon-0-0-1x_U007ephone-0-1-85-220.png/256x256bb.jpg' },
    { key: 'knotto', id: '6841783574', name: 'Knotto', tag: 'Untangle every arrow', color: '#ffc94d', icon: IMG + 'Purple221/v4/c3/5a/98/c35a981a-79ca-df0b-c408-6e80edebf122/AppIcon-0-0-1x_U007ephone-0-1-85-220.png/256x256bb.jpg' },
    { key: 'bigtilemahjong', id: '6837876779', name: 'Big Tile Mahjong', tag: 'Relaxing mahjong around the world', color: '#2bb673', icon: IMG + 'Purple221/v4/2b/0b/4a/2b0b4aab-a49a-b839-b03d-a21661a0273d/AppIcon-0-0-1x_U007ephone-0-1-85-220.png/256x256bb.jpg' },
    { key: 'ironline', id: '6841723646', name: 'Ironline Factory', tag: 'Build your own 3D factory', color: '#ff8a3d', icon: IMG + 'Purple211/v4/41/80/e0/4180e025-f392-144b-8ded-f51f37672b4b/AppIcon-0-0-1x_U007ephone-0-1-85-220.png/256x256bb.jpg' },
    { key: 'redlinegarage', id: '6835727429', name: 'Redline Garage', tag: 'Build, tune and race your cars', color: '#e8333b', icon: IMG + 'Purple211/v4/bc/06/1b/bc061bf6-5097-7240-178e-a73ddf774c34/AppIcon-0-0-1x_U007ephone-0-1-85-220.png/256x256bb.jpg' },
    { key: 'biblewordsearch', id: '6841104865', name: 'Bible Word Search', tag: 'A daily verse in every puzzle', color: '#4a7bd0', icon: IMG + 'Purple211/v4/7b/16/1b/7b161bb2-1254-84ee-c13d-dcf491d41bcd/AppIcon-0-0-1x_U007ephone-0-1-85-220.png/256x256bb.jpg' }
  ] };
  var PKEY = 'xpromo_v1';
  var pst = { seen: {}, tapped: {}, last: 0, list: null, at: 0 };
  try { var ps0 = JSON.parse(localStorage.getItem(PKEY)); if (ps0) pst = Object.assign(pst, ps0); } catch (e) {}
  function psave() { try { localStorage.setItem(PKEY, JSON.stringify(pst)); } catch (e) {} }
  if (pst.list && pst.list.games) PROMO = Object.assign({}, PROMO, pst.list);
  function promoFetch() {
    if (Date.now() - pst.at < 6 * 3600 * 1000 && pst.list) return;
    if (!window.fetch) return;
    var ctl = window.AbortController ? new AbortController() : null;
    if (ctl) setTimeout(function () { ctl.abort(); }, 6000);
    fetch(PROMO_URL + '?d=' + new Date().toISOString().slice(0, 13), ctl ? { signal: ctl.signal } : {})
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) { if (j && Array.isArray(j.games)) { pst.list = j; pst.at = Date.now(); psave(); PROMO = Object.assign({}, PROMO, j); } })
      .catch(function () {});
  }
  var promoEnds = 0;
  function promoGames() {
    var self = (C.key || '').toLowerCase();
    return (PROMO.games || []).filter(function (g) { return g && (ANDROID ? g.pkg : g.id) && g.key !== self && g.live !== false; });
  }
  function promoPick() {
    var now = Date.now(), list = promoGames().filter(function (g) { return !(pst.tapped[g.key] && now - pst.tapped[g.key] < 30 * 86400000); });
    if (!list.length) return null;
    list.sort(function (a, b) { return (pst.seen[a.key] || 0) - (pst.seen[b.key] || 0) || Math.random() - .5; });
    return list[0];
  }
  function openStore(g) {
    if (kid) return parentGate(function () { goStore(g); });
    goStore(g);
  }
  function openArcade() {
    if (kid) return parentGate(goArcade);
    goArcade();
  }
  function goArcade() {
    var u = 'https://www.gigglearcade.com/?utm_source=' + (ANDROID ? 'android' : 'ios') + '_app&utm_medium=more_games&utm_campaign=' + encodeURIComponent(C.key || 'game');
    if (ANDROID) window.open(u, '_system'); else if (native) window.location.href = u; else window.open(u, '_blank');
  }
  function goStore(g) {
    pst.tapped[g.key] = Date.now(); psave();
    if (ANDROID) { window.open('https://play.google.com/store/apps/details?id=' + g.pkg, '_system'); return; }
    if (native) window.location.href = 'itms-apps://apps.apple.com/app/id' + g.id;
    else window.open('https://apps.apple.com/app/id' + g.id, '_blank');
  }
  var promoCss = false;
  function css() {
    if (promoCss) return; promoCss = true;
    var st = document.createElement('style');
    st.textContent = '.xp-bg{position:fixed;inset:0;z-index:2147483000;background:rgba(10,8,20,.72);display:flex;align-items:center;justify-content:center;padding:max(20px,env(safe-area-inset-top)) 20px max(20px,env(safe-area-inset-bottom));font-family:ui-rounded,"SF Pro Rounded",-apple-system,system-ui,sans-serif;animation:xpf .25s}' +
      '@keyframes xpf{from{opacity:0}}@keyframes xpu{from{transform:translateY(24px) scale(.96);opacity:0}}' +
      '.xp-card{width:min(100%,340px);max-height:100%;overflow:auto;background:#fff;color:#1d1b26;border-radius:26px;padding:22px 20px 16px;text-align:center;box-shadow:0 24px 60px rgba(0,0,0,.45);animation:xpu .3s}' +
      '.xp-k{font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#8a8597;margin-bottom:14px}' +
      '.xp-ic{width:112px;height:112px;border-radius:26px;margin:0 auto 12px;display:grid;place-items:center;color:#fff;font-size:52px;font-weight:900;box-shadow:0 8px 20px rgba(0,0,0,.2);background-size:cover;background-position:center}' +
      '.xp-n{font-size:24px;font-weight:900;margin:0 0 4px}.xp-t{font-size:15px;color:#5b5668;margin:0 0 16px}' +
      '.xp-go{display:block;width:100%;border:0;border-radius:16px;padding:15px;font-weight:800;font-size:18px;font-family:inherit;color:#fff;background:#2f8cff;box-shadow:0 4px 0 #1b62bf;cursor:pointer}' +
      '.xp-sel{display:block;width:100%;margin:14px 0;padding:13px;border:2px solid #e3e0ea;border-radius:14px;font:inherit;font-size:18px;font-weight:700;color:#1d1b26;background:#fff;text-align:center}.xp-go:disabled{opacity:.45}' +
      '.xp-no{display:block;width:100%;border:0;background:none;margin-top:8px;padding:10px;font-weight:700;font-size:15px;font-family:inherit;color:#8a8597;cursor:pointer}' +
      '.xp-row{display:flex;align-items:center;gap:12px;text-align:left;padding:10px 4px;border-top:1px solid #eee;cursor:pointer}.xp-row:first-of-type{border-top:0}' +
      '.xp-row .xp-ic{width:58px;height:58px;border-radius:14px;margin:0;font-size:26px;flex:none}.xp-row b{display:block;font-size:17px}.xp-row span{font-size:13px;color:#5b5668}.xp-row i{margin-left:auto;font-style:normal;font-weight:800;color:#2f8cff;background:#eaf3ff;border-radius:12px;padding:6px 12px;font-size:14px}';
    document.head.appendChild(st);
  }
  function icon(g) {
    var d = document.createElement('div'); d.className = 'xp-ic'; d.style.background = g.color || '#7a5cff'; d.textContent = (g.name || '?').charAt(0);
    if (g.icon) { var im = new Image(); im.onload = function () { d.textContent = ''; d.style.backgroundImage = 'url("' + g.icon + '")'; }; im.src = g.icon; }
    return d;
  }
  function overlay(build, done) {
    css(); var bg = document.createElement('div'); bg.className = 'xp-bg';
    var card = document.createElement('div'); card.className = 'xp-card'; bg.appendChild(card);
    function close() { if (!bg.parentNode) return; bg.parentNode.removeChild(bg); if (done) done(); }
    build(card, close); bg.addEventListener('click', function (e) { if (e.target === bg) close(); });
    document.body.appendChild(bg); return close;
  }
  function showPromo(g, done) {
    pst.seen[g.key] = (pst.seen[g.key] || 0) + 1; pst.last = Date.now(); psave();
    overlay(function (card, close) {
      card.innerHTML = '<div class="xp-k">Try another game from us</div>';
      card.appendChild(icon(g));
      var n = document.createElement('div'); n.className = 'xp-n'; n.textContent = g.name; card.appendChild(n);
      var t = document.createElement('div'); t.className = 'xp-t'; t.textContent = g.tag || (ANDROID ? 'Free on Google Play' : 'Free on the App Store'); card.appendChild(t);
      var go = document.createElement('button'); go.className = 'xp-go'; go.textContent = 'Play free'; go.onclick = function () { openStore(g); close(); }; card.appendChild(go);
      var no = document.createElement('button'); no.className = 'xp-no'; no.textContent = 'Not now'; no.onclick = close; card.appendChild(no);
    }, done);
  }
  function maybePromo(level) {
    if (!native || noAds || kid || PROMO.enabled === false) return null;
    promoEnds++;
    var gap = (PROMO.gapSec || 150) * 1000, now = Date.now();
    if (level < (PROMO.firstLevel || 3) || promoEnds < (PROMO.every || 5) || now - pst.last < gap || now - lastAdAt < 45000) return null;
    var g = promoPick(); if (!g) return null;
    promoEnds = 0; return g;
  }

  // ---------- Remove Ads purchase ----------
  function setupIAP() {
    var CP = window.CdvPurchase;
    if (!native || !CP || !C.removeAdsId) return;
    var store = CP.store;
    store.register([{ id: C.removeAdsId, type: CP.ProductType.NON_CONSUMABLE, platform: (ANDROID ? CP.Platform.GOOGLE_PLAY : CP.Platform.APPLE_APPSTORE) }]);
    function check() {
      var p = store.get(C.removeAdsId, (ANDROID ? CP.Platform.GOOGLE_PLAY : CP.Platform.APPLE_APPSTORE));
      if (p) {
        var o = p.getOffer && p.getOffer();
        if (o) iapOk = true;
        var ph = o && o.pricingPhases && o.pricingPhases[0];
        if (ph && ph.price) price = ph.price;
        if (store.owned(p)) setNoAds();
      }
      emit();
    }
    store.when()
      .productUpdated(check)
      .receiptUpdated(check)
      .approved(function (t) { return t.verify(); })
      .verified(function (r) { return r.finish(); })
      .finished(check);
    store.initialize([(ANDROID ? CP.Platform.GOOGLE_PLAY : CP.Platform.APPLE_APPSTORE)]).then(check, function () {});
  }

  var M = {
    native: native,
    noAds: function () { return noAds; },
    price: function () { return price; },
    // Shown only when the product really exists in App Store Connect (and the Paid Apps Agreement is active)
    canBuy: function () { return native && iapOk && !!window.CdvPurchase && !!C.removeAdsId && !noAds; },
    onChange: function (f) { listeners.push(f); },
    rewardReady: function () { return adsOn && rewardReady; },

    // Rewarded video. Resolves true only if the player watched to the end.
    showRewarded: function () {
      return new Promise(function (res) {
        if (!adsOn || !rewardReady) return res(false);
        pendingReward = res; gotReward = false; adEvent('adstart');
        AdMob.showRewardVideoAd().then(function (item) { if (item && item.amount != null) gotReward = true; })
          .catch(function () { finishReward(); });
        setTimeout(function () { if (pendingReward === res) finishReward(); }, 120000);
      });
    },

    // Call after every level end (win or lose); shows a full-screen ad only now and then.
    levelEnd: function (level) {
      return new Promise(function (res) {
        levelEnds++;
        var every = C.every || 3, gap = (C.minGapSec || 75) * 1000, first = C.firstLevel || 5;
        if (!adsOn || noAds || !interReady || level < first || levelEnds < every || Date.now() - lastAdAt < gap) {
          var g = maybePromo(level);
          return g ? showPromo(g, res) : res();
        }
        levelEnds = 0; pendingInter = res; adEvent('adstart');
        AdMob.showInterstitial().catch(function () { finishInter(); });
        setTimeout(function () { if (pendingInter === res) finishInter(); }, 60000);
      });
    },

    // "More games" list: call from a button in the game's menu.
    moreGames: function () {
      var list = promoGames();
      overlay(function (card, close) {
        card.innerHTML = '<div class="xp-k">More games from us</div>';
        var taps = 0, tapT = 0, k = card.firstChild;
        if (devTest) k.textContent = 'More games from us · test ads';
        k.addEventListener('click', function () {
          var now = Date.now(); taps = now - tapT < 1500 ? taps + 1 : 1; tapT = now;
          if (taps < 7) return;
          taps = 0; devTest = !devTest;
          try { localStorage.setItem('ads_test_device', devTest ? '1' : '0'); } catch (e) {}
          k.textContent = devTest ? 'Test ads ON on this phone - restarting…' : 'Real ads back ON - restarting…';
          setTimeout(function () { location.reload(); }, 1200);
        });
        (function () {
          var r = document.createElement('div'); r.className = 'xp-row';
          var ic = document.createElement('div'); ic.style.cssText = 'width:56px;height:56px;flex:0 0 56px;border-radius:14px;display:grid;place-items:center;font-size:30px;background:linear-gradient(135deg,#ff5d8f,#7b5cff)'; ic.textContent = '\ud83c\udfae'; r.appendChild(ic);
          var tx = document.createElement('div'); tx.innerHTML = '<b></b><span></span>'; tx.firstChild.textContent = 'Giggle Arcade'; tx.lastChild.textContent = '250 free games to play online'; r.appendChild(tx);
          var b = document.createElement('i'); b.textContent = 'Play'; r.appendChild(b);
          r.onclick = function () { openArcade(); close(); }; card.appendChild(r);
        })();
        list.forEach(function (g) {
          var r = document.createElement('div'); r.className = 'xp-row'; r.appendChild(icon(g));
          var tx = document.createElement('div'); tx.innerHTML = '<b></b><span></span>'; tx.firstChild.textContent = g.name; tx.lastChild.textContent = g.tag || ''; r.appendChild(tx);
          var b = document.createElement('i'); b.textContent = 'Get'; r.appendChild(b);
          r.onclick = function () { openStore(g); close(); }; card.appendChild(r);
        });
        var no = document.createElement('button'); no.className = 'xp-no'; no.textContent = 'Close'; no.onclick = close; card.appendChild(no);
      });
    },
    hasMoreGames: function () { return true; },

    buyRemoveAds: function () {
      var CP = window.CdvPurchase; if (!M.canBuy()) return;
      var p = CP.store.get(C.removeAdsId, (ANDROID ? CP.Platform.GOOGLE_PLAY : CP.Platform.APPLE_APPSTORE));
      var o = p && p.getOffer && p.getOffer();
      if (o) o.order();
    },
    restore: function () {
      var CP = window.CdvPurchase; if (!native || !CP) return Promise.resolve();
      return CP.store.restorePurchases();
    }
  };
  window.Monetize = M;

  function start() { setupIAP(); promoFetch(); askAge(setupAds); }
  if (document.readyState === 'complete') setTimeout(start, 600);
  else window.addEventListener('load', function () { setTimeout(start, 600); });
})();
