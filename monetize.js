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
 */
(function () {
  'use strict';
  var C = window.MONETIZE_CONFIG || {};
  var TEST = { interstitial: 'ca-app-pub-3940256099942544/4411468910', rewarded: 'ca-app-pub-3940256099942544/1712485313' };
  var useTest = C.testing !== false;
  // with testing:false, an empty ad unit ID simply switches that kind of ad off
  var IDS = useTest ? TEST : { interstitial: C.interstitial || '', rewarded: C.rewarded || '' };
  var KEY = (C.key || 'game') + '_noads';
  var cap = window.Capacitor;
  var native = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  var AdMob = native && cap.Plugins && cap.Plugins.AdMob;

  var noAds = false;
  try { noAds = localStorage.getItem(KEY) === '1'; } catch (e) {}
  var interReady = false, rewardReady = false, adsOn = false;
  var levelEnds = 0, lastAdAt = Date.now();
  var price = null, listeners = [];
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
    AdMob.prepareInterstitial({ adId: IDS.interstitial, isTesting: useTest })
      .then(function () { interReady = true; })
      .catch(function () { setTimeout(loadInter, 45000); });
  }
  function loadReward() {
    if (!adsOn || rewardReady || !IDS.rewarded) return;
    AdMob.prepareRewardVideoAd({ adId: IDS.rewarded, isTesting: useTest })
      .then(function () { rewardReady = true; emit(); })
      .catch(function () { setTimeout(loadReward, 45000); });
  }
  function finishInter() { var f = pendingInter; pendingInter = null; interReady = false; lastAdAt = Date.now(); loadInter(); if (f) f(); }
  function finishReward() { var f = pendingReward; pendingReward = null; rewardReady = false; var ok = gotReward; gotReward = false; loadReward(); emit(); if (f) f(ok); }

  async function setupAds() {
    if (!AdMob) return;
    // EU/UK consent form (Google UMP), then Apple's tracking question
    try {
      var ci = await AdMob.requestConsentInfo();
      if (ci && ci.isConsentFormAvailable && ci.status === 'REQUIRED') await AdMob.showConsentForm();
    } catch (e) {}
    try {
      var t = await AdMob.trackingAuthorizationStatus();
      if (t && t.status === 'notDetermined') await AdMob.requestTrackingAuthorization();
    } catch (e) {}
    try { await AdMob.initialize({ initializeForTesting: useTest }); } catch (e) { return; }
    adsOn = true;
    AdMob.addListener('interstitialAdDismissed', finishInter);
    AdMob.addListener('interstitialAdFailedToShow', finishInter);
    AdMob.addListener('onRewardedVideoAdReward', function () { gotReward = true; });
    AdMob.addListener('onRewardedVideoAdDismissed', finishReward);
    AdMob.addListener('onRewardedVideoAdFailedToShow', finishReward);
    loadInter(); loadReward();
  }

  // ---------- Remove Ads purchase ----------
  function setupIAP() {
    var CP = window.CdvPurchase;
    if (!native || !CP || !C.removeAdsId) return;
    var store = CP.store;
    store.register([{ id: C.removeAdsId, type: CP.ProductType.NON_CONSUMABLE, platform: CP.Platform.APPLE_APPSTORE }]);
    function check() {
      var p = store.get(C.removeAdsId, CP.Platform.APPLE_APPSTORE);
      if (p) {
        var o = p.getOffer && p.getOffer();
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
    store.initialize([CP.Platform.APPLE_APPSTORE]).then(check, function () {});
  }

  var M = {
    native: native,
    noAds: function () { return noAds; },
    price: function () { return price; },
    canBuy: function () { return native && !!window.CdvPurchase && !!C.removeAdsId && !noAds; },
    onChange: function (f) { listeners.push(f); },
    rewardReady: function () { return adsOn && rewardReady; },

    // Rewarded video. Resolves true only if the player watched to the end.
    showRewarded: function () {
      return new Promise(function (res) {
        if (!adsOn || !rewardReady) return res(false);
        pendingReward = res; gotReward = false;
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
        if (!adsOn || noAds || !interReady || level < first || levelEnds < every || Date.now() - lastAdAt < gap) return res();
        levelEnds = 0; pendingInter = res;
        AdMob.showInterstitial().catch(function () { finishInter(); });
        setTimeout(function () { if (pendingInter === res) finishInter(); }, 60000);
      });
    },

    buyRemoveAds: function () {
      var CP = window.CdvPurchase; if (!M.canBuy()) return;
      var p = CP.store.get(C.removeAdsId, CP.Platform.APPLE_APPSTORE);
      var o = p && p.getOffer && p.getOffer();
      if (o) o.order();
    },
    restore: function () {
      var CP = window.CdvPurchase; if (!native || !CP) return Promise.resolve();
      return CP.store.restorePurchases();
    }
  };
  window.Monetize = M;

  function start() { setupIAP(); setupAds(); }
  if (document.readyState === 'complete') setTimeout(start, 600);
  else window.addEventListener('load', function () { setTimeout(start, 600); });
})();
