// Run once after "npx cap add android". Adds file downloads (resumes), camera access for photo/video posts,
// and turns off Android's automatic cloud backup of the app's sign-in data.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
const url = (config.server && config.server.url) || '';
if (!/^https?:\/\/[^ ]+$/.test(url) || /YOUR-DOMAIN/i.test(url)) {
  console.error('\nSet your real site address first: open capacitor.config.json and change "url" (for example "https://commons.yourcompany.com").\n');
  process.exit(1);
}
const javaDir = path.join(root, 'android', 'app', 'src', 'main', 'java', ...config.appId.split('.'));
const manifestPath = path.join(root, 'android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) { console.error('\nThe android folder is missing. Run:  npx cap add android\n'); process.exit(1); }

fs.mkdirSync(javaDir, { recursive: true });
fs.writeFileSync(path.join(javaDir, 'MainActivity.java'), `package ${config.appId};

import android.app.DownloadManager;
import android.content.Context;
import android.net.Uri;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.widget.Toast;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onStart() {
    super.onStart();
    // Lets the app download files such as applicant resumes (the browser does this by itself; a WebView does not)
    this.bridge.getWebView().setDownloadListener((link, userAgent, contentDisposition, mimeType, contentLength) -> {
      String name = URLUtil.guessFileName(link, contentDisposition, mimeType);
      DownloadManager.Request request = new DownloadManager.Request(Uri.parse(link));
      request.addRequestHeader("Cookie", CookieManager.getInstance().getCookie(link));
      request.addRequestHeader("User-Agent", userAgent);
      request.setMimeType(mimeType);
      request.setTitle(name);
      request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
      request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
      ((DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE)).enqueue(request);
      Toast.makeText(this, "Downloading " + name, Toast.LENGTH_SHORT).show();
    });
  }
}
`);

let xml = fs.readFileSync(manifestPath, 'utf8');
const add = (tag) => { if (!xml.includes(tag)) xml = xml.replace('<application', `${tag}\n    <application`); };
add('<uses-permission android:name="android.permission.CAMERA" />');
add('<uses-feature android:name="android.hardware.camera" android:required="false" />');
xml = xml.replace(/android:allowBackup="true"/, 'android:allowBackup="false"');
fs.writeFileSync(manifestPath, xml);
console.log('Android project patched for', config.appId, '->', url);
