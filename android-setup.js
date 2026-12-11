// Adds what AdMob and Google Play need to the Android project (safe to run again).
// Run after "npx cap add android": node android-setup.js
const fs = require('fs');
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const man = 'android/app/src/main/AndroidManifest.xml';
if (!fs.existsSync(man)) { console.error('Run "npx cap add android" first.'); process.exit(1); }
// AdMob app ID for Android (Google's sample ID if missing, so the app never crashes)
const appId = pkg.admobAndroidAppId || 'ca-app-pub-3940256099942544~3347511713';
let m = fs.readFileSync(man, 'utf8');
if (m.includes('com.google.android.gms.ads.APPLICATION_ID')) {
  m = m.replace(/(android:name="com\.google\.android\.gms\.ads\.APPLICATION_ID"\s+android:value=")[^"]*"/, `$1${appId}"`);
} else {
  m = m.replace(/<application([^>]*)>/, `<application$1>\n        <meta-data android:name="com.google.android.gms.ads.APPLICATION_ID" android:value="${appId}"/>`);
}
if (!m.includes('com.google.android.gms.permission.AD_ID')) m = m.replace(/<\/manifest>/, '    <uses-permission android:name="com.google.android.gms.permission.AD_ID" />\n</manifest>');
if (!m.includes('com.android.vending.BILLING')) m = m.replace(/<\/manifest>/, '    <uses-permission android:name="com.android.vending.BILLING" />\n</manifest>');
if (pkg.portraitOnly && !m.includes('screenOrientation')) m = m.replace(/<activity\b/, '<activity\n            android:screenOrientation="portrait"');
fs.writeFileSync(man, m);
// Version for Google Play from package.json ("1.3.0" -> versionName 1.3.0, versionCode 10300)
const gradle = 'android/app/build.gradle';
if (fs.existsSync(gradle)) {
  const v = String(pkg.version || '1.0.0'), [a, b, c] = v.split('.').map((n) => parseInt(n, 10) || 0);
  let g = fs.readFileSync(gradle, 'utf8');
  g = g.replace(/versionCode\s+\d+/, `versionCode ${a * 10000 + b * 100 + c}`).replace(/versionName\s+"[^"]*"/, `versionName "${v}"`);
  fs.writeFileSync(gradle, g);
}
console.log('Android ready: AdMob ' + appId + ', version ' + (pkg.version || '1.0.0'));
