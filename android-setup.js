// Prepares the Android project (android/) for Google Play. Safe to run again.
// - AdMob app ID in AndroidManifest.xml (package.json "admobAppIdAndroid")
// - portrait only, full screen
// - version from package.json ("version" -> versionName, "androidVersionCode" -> versionCode)
// - game icon (launcher + round + adaptive) and splash from android-res/
const fs = require('fs');
const path = require('path');
const pkg = require(path.resolve('package.json'));

const manifestPath = 'android/app/src/main/AndroidManifest.xml';
const gradlePath = 'android/app/build.gradle';
const resDir = 'android/app/src/main/res';
if (!fs.existsSync(manifestPath)) { console.error('Run "npx cap add android" first.'); process.exit(1); }

const appId = pkg.admobAppIdAndroid || pkg.admobAndroidAppId;
if (!appId) { console.error('Put the AdMob Android app ID in package.json "admobAppIdAndroid" first.'); process.exit(1); }

// ---------- AndroidManifest.xml ----------
let m = fs.readFileSync(manifestPath, 'utf8');
const meta = '<meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="' + appId + '"/>';
if (/com\.google\.android\.gms\.ads\.APPLICATION_ID/.test(m)) {
  m = m.replace(/<meta-data\s+android:name="com\.google\.android\.gms\.ads\.APPLICATION_ID"[^>]*\/>/, meta);
} else {
  m = m.replace(/(<application[^>]*>)/, '$1\n        ' + meta);
}
// AD_ID permission (needed for ads on Android 13+)
if (!/com\.google\.android\.gms\.permission\.AD_ID/.test(m)) {
  m = m.replace(/(<manifest[^>]*>)/, '$1\n    <uses-permission android:name="com.google.android.gms.permission.AD_ID"/>');
}
// portrait only on the main activity
if (pkg.portraitOnly) {
  m = m.replace(/(<activity\b)([^>]*?)(\s*android:screenOrientation="[^"]*")?([^>]*>)/, function (all, a, b, c, d) {
    if (/screenOrientation/.test(all)) return all.replace(/android:screenOrientation="[^"]*"/, 'android:screenOrientation="portrait"');
    return a + b + '\n            android:screenOrientation="portrait"' + d;
  });
}
if (!/com\.android\.vending\.BILLING/.test(m)) m = m.replace(/(<manifest[^>]*>)/, '$1\n    <uses-permission android:name="com.android.vending.BILLING"/>');
fs.writeFileSync(manifestPath, m);
console.log('AndroidManifest.xml ready. AdMob app ID: ' + appId);

// ---------- version ----------
let g = fs.readFileSync(gradlePath, 'utf8');
const code = parseInt(pkg.androidVersionCode || 1, 10);
g = g.replace(/versionCode\s+\d+/, 'versionCode ' + code).replace(/versionName\s+"[^"]*"/, 'versionName "' + pkg.version + '"');
fs.writeFileSync(gradlePath, g);
console.log('Version ' + pkg.version + ' (' + code + ')');

// ---------- icon + splash ----------
function copyDir(src, dst) {
  if (!fs.existsSync(src)) return;
  for (const f of fs.readdirSync(src)) {
    const s = path.join(src, f), d = path.join(dst, f);
    if (fs.statSync(s).isDirectory()) { fs.mkdirSync(d, { recursive: true }); copyDir(s, d); }
    else fs.copyFileSync(s, d);
  }
}
for (const d of fs.readdirSync('android-res')) if (d.startsWith('mipmap-')) copyDir(path.join('android-res', d), path.join(resDir, d));
// adaptive icon: our art as foreground on a matching background color
const bg = pkg.androidIconBackground || '#1d5fb8';
fs.mkdirSync(path.join(resDir, 'values'), { recursive: true });
fs.writeFileSync(path.join(resDir, 'values', 'ic_launcher_background.xml'),
  '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">' + bg + '</color>\n</resources>\n');
// splash: replace every splash.png Capacitor created
const splash = path.join('android-res', 'splash.png');
if (fs.existsSync(splash)) {
  let n = 0;
  for (const d of fs.readdirSync(resDir)) {
    const f = path.join(resDir, d, 'splash.png');
    if (d.startsWith('drawable') && fs.existsSync(f)) { fs.copyFileSync(splash, f); n++; }
  }
  console.log('Splash replaced in ' + n + ' folders');
}
console.log('Icon copied. Android project ready.');
