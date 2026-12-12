# Commons for Android (APK)

The APK is a small Android app that opens your Commons website in a secure full-screen view, with its own icon and launch screen.
Everything you change on the server (new features, fixes) shows up in the app immediately. You only rebuild the APK to change the app itself (name, icon, permissions).

**The APK cannot contain the server or the database.** Commons must be running on a public HTTPS address first
(for example the Docker image on a server behind HTTPS, with `HTTPS_ONLY=1` and `TRUST_PROXY=1`).

## What you need on your computer
- Node.js 20 or newer
- Android Studio (it includes the Android SDK and Java): https://developer.android.com/studio

## Build steps
1. Open `capacitor.config.json` and set:
   - `appId`: a unique id such as `com.yourcompany.commons` (lowercase, cannot be changed after publishing)
   - `server.url`: your site, for example `https://commons.yourcompany.com`
2. In this `android-app` folder run:
```
npm install
npx cap add android
npm run patch
npm run icons
npx cap sync android
npx cap open android
```
   `npm run patch` adds file downloads (for resumes), camera access for photo and video posts, and turns off Android cloud backup of sign-in data.
3. In Android Studio wait for the Gradle sync to finish, then:
   **Build -> Build Bundle(s) / APK(s) -> Build APK(s)**. Click "locate" when it finishes. The file is `app-debug.apk`.
4. Install on a phone: copy the file to the phone and open it (allow "install unknown apps"), or connect by USB and run `adb install app-debug.apk`.

Command-line build instead of Android Studio: create `android/local.properties` containing
`sdk.dir=C:\\Users\\YOUR_NAME\\AppData\\Local\\Android\\Sdk`, then `cd android` and run `gradlew assembleDebug`.
The APK appears in `android/app/build/outputs/apk/debug/`.

## Try it before you have a public site
- Emulator: set `"url": "http://10.0.2.2:3000"` and `"cleartext": true` in `capacitor.config.json`.
- Real phone on the same Wi-Fi: use `http://YOUR-PC-IP:3000` (run `ipconfig` to find it) and allow port 3000 in Windows Firewall.
- Start the server with `HTTPS_ONLY=0` (Docker: add `-e HTTPS_ONLY=0`; Windows terminal: `set HTTPS_ONLY=0` before `npm start`).
- Run `npx cap sync android` after changing the config, then rebuild.
Switch back to your https address (and `"cleartext": false`) before sharing the app.

## Release version (to share widely or publish)
1. Create a signing key once and keep the file and passwords safe. You cannot recover them, and updates must use the same key:
```
keytool -genkey -v -keystore commons.jks -alias commons -keyalg RSA -keysize 2048 -validity 10000
```
2. In Android Studio: **Build -> Generate Signed Bundle / APK**. Choose **APK** to hand out directly, or **Android App Bundle** to upload to Google Play.
3. Google Play needs a developer account (one-time fee), a privacy policy page, screenshots and a store description.
   Note that Google can reject apps that are only a website in a frame, so add something app-specific if you publish there.
   Sharing the APK directly has no such rule.

## No Android Studio? Install it as an app from Chrome
Open your https site in Chrome on the phone, then menu -> **Install app** (or use the "Install app" button in the sidebar).
It gets its own icon and opens full screen, without an APK.

## Things to know
- Photo, video and PDF uploads use the normal Android picker or camera.
- The "Download codes" button for two-step backup codes saves a temporary file that an app cannot download. Copy the codes from the screen instead.
- Push notifications are not included. The app needs an internet connection.
- If Gradle says "SDK location not found", create `android/local.properties` as shown above.
