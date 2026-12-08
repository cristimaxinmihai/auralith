// Adds what AdMob and the App Store need to ios/App/App/Info.plist.
// Safe to run again: it only adds what is missing and updates the AdMob app ID.
const fs = require('fs');
const path = 'ios/App/App/Info.plist';
let pkg = {};
try { pkg = require(require('path').resolve('package.json')); } catch (e) {}
// AdMob app ID: from the command line (node ios-setup.js ca-app-pub-...~...), or package.json "admobAppId", or Google's test ID
const appId = process.argv[2] || pkg.admobAppId || 'ca-app-pub-4794391552742181~7019883964';
if (!fs.existsSync(path)) { console.error('Run "npx cap add ios" first.'); process.exit(1); }
let s = fs.readFileSync(path, 'utf8');

function setKey(key, valueXml) {
  const re = new RegExp('\\s*<key>' + key + '</key>\\s*(<string>[^<]*</string>|<true/>|<false/>|<array>[\\s\\S]*?</array>)');
  if (re.test(s)) s = s.replace(re, '\n\t<key>' + key + '</key>\n\t' + valueXml);
  else s = s.replace(/<\/dict>\s*<\/plist>\s*$/, '\t<key>' + key + '</key>\n\t' + valueXml + '\n</dict>\n</plist>\n');
}
// Google's own SKAdNetwork ID plus the ad networks Google recommends listing
const skan = ['cstr6suwn9', '4fzdc2evr5', '2fnua5tdw4', 'ydx93a7ass', 'p78axxw29g', 'v72qych5uu', 'ludvb6z3bs',
  'cp8zw746q7', '3sh42y64q3', 'c6k4g5qg8m', 's39g8k73mm', '3qy4746246', 'hs6bdukanm', 'mlmmfzh3r3', 'v4nxqhlyqp',
  'wzmmz9fp6w', 'su67r6k2v3', 'yclnxrl5pm', '7ug5zh24hu', 'gta9lk7p23', 'vutu7akeur', 'y5ghdn5j9k', 'v9wttpbfk9',
  'n38lu8286q', '47vhws6wlr', 'kbd757ywx3', '9t245vhmpl', 'a2p9lx4jpn', '22mmun2rn5', '44jx6755aq', 'k674qkevps',
  '4468km3ulz', '2u9pt9hc89', '8s468mfl3y', 'klf5c3l5u5', 'ppxm28t8ap', 'kbmxgpxpgc', 'uw77j35x4d', '578prtvx9j',
  '4dzt52r2t5', 'tl55sbb4fm', 'c3frkrj4fj', 'e5fvkxwrpn', '8c4e2ghe7u', '3rd42ekr43', '97r2b46745', '3qcr597p9d'];
setKey('GADApplicationIdentifier', '<string>' + appId + '</string>');
setKey('SKAdNetworkItems', '<array>\n' + skan.map(id => '\t\t<dict>\n\t\t\t<key>SKAdNetworkIdentifier</key>\n\t\t\t<string>' + id + '.skadnetwork</string>\n\t\t</dict>').join('\n') + '\n\t</array>');
setKey('NSUserTrackingUsageDescription', '<string>Your data will be used to show you more relevant ads and keep the game free.</string>');
setKey('ITSAppUsesNonExemptEncryption', '<false/>');
if (pkg.portraitOnly) {
  setKey('UISupportedInterfaceOrientations', '<array>\n\t\t<string>UIInterfaceOrientationPortrait</string>\n\t</array>');
  setKey('UIRequiresFullScreen', '<true/>');
}
fs.writeFileSync(path, s);
console.log('Info.plist ready. AdMob app ID: ' + appId);

// Game Center: entitlement file + build setting (the leaderboard needs it)
if (require('./package.json').gameCenter) {
  const ent = 'ios/App/App/App.entitlements';
  fs.writeFileSync(ent, '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n\t<key>com.apple.developer.game-center</key>\n\t<true/>\n</dict>\n</plist>\n');
  const pbx = 'ios/App/App.xcodeproj/project.pbxproj';
  let p = fs.readFileSync(pbx, 'utf8');
  if (!p.includes('CODE_SIGN_ENTITLEMENTS')) {
    p = p.replace(/(\t+)INFOPLIST_FILE = App\/Info\.plist;/g, '$1CODE_SIGN_ENTITLEMENTS = App/App.entitlements;\n$1INFOPLIST_FILE = App/Info.plist;');
    fs.writeFileSync(pbx, p);
  }
  console.log('Game Center entitlement ready.');
}
