# Commons – community platform

Chat (direct and group), Feed (Instagram-style posts), Reels, Status (24-hour stories), Blog (Hashnode-style articles with VS Code-style code blocks) and Jobs (a hiring portal), with email verification and optional two-step verification.

## Run it

1. Install Node.js 18 or newer.
2. `npm install`
3. `copy .env.example .env` (Windows) or `cp .env.example .env`, then run `npm run genkey` and paste the result after `ENCRYPTION_KEY=`.
   Back this key up: without it encrypted data cannot be read.
4. `npm start`, then open http://localhost:3000

### Email (verification codes, password reset)

Fill `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` in `.env` (any SMTP service works: your company mail server, Brevo, Mailgun, Amazon SES...).
If `SMTP_HOST` is empty, emails are **printed in the terminal** instead, so you can copy the 6-digit code while testing on your own computer.

### Two-step verification

Any member can turn it on from the 🔒 Security button (Google Authenticator, Microsoft Authenticator, Authy...). Backup codes are shown once.
Set `REQUIRE_HR_2FA=1` to make it compulsory before recruiters can publish jobs.

## Jobs portal

- Members: search by keyword, category, location, work mode, type, experience, salary; save jobs; apply with a PDF resume; track status.
- Employers: Jobs → "For employers" → set up a recruiter account with a **company email** (Gmail/Yahoo etc. are refused). Verify the email with the 6-digit code. Colleagues with the same email domain join the same company automatically, and the company gets a "Verified" badge.
- A job lists the company email, description, responsibilities, requirements, benefits, salary, experience and a step-by-step **interview process**.
- Recruiters see applicants, download resumes and move candidates through Applied → Shortlisted → Interview → Offer → Hired / Not selected.
- Members can report a job. Reports are stored in the `job_reports` table (there is no moderator screen yet).

## Security built in

bcrypt passwords, HttpOnly SameSite cookies, CSRF checks, rate limits, strict Content-Security-Policy, encrypted private details and messages, codes tied to the exact email they were sent to (5 tries, 15 minutes), single-use backup codes, uploads checked by real file header and served only to people allowed to see them.

## Before going live

Use HTTPS only (Caddy or nginx), set `NODE_ENV=production` and `TRUST_PROXY=1`, configure SMTP, back up `data/`, `uploads/` and your `ENCRYPTION_KEY` together.

## Android app

See android-app/ANDROID.md to build an APK. The site can also be installed from Chrome as an app (it has a manifest and service worker).

## Docker

See DOCKER.md for the Dockerfile commands to build the image and push it to Docker Hub.

## Not included yet

Moderator/admin screens, notifications, virus scanning of uploads, server-side video length checks (needs ffprobe), end-to-end encryption.

-----------------------------------------------------******************\*\*\*\*******************------------------------------------------------

# Commons – Android App

This is the **Android app (APK)** for **Commons**, a community platform with chat, feed, reels, blog and jobs.

The app is a small Android shell that opens the Commons website in a secure full-screen view, with its own icon and launch screen. It is built with **Capacitor**.

> **Important:** this app does **not** contain the server or the database.
> It needs the Commons website to be running somewhere the phone can reach. That code is in the separate repository **commons-web** (add its link here).

---

## Contents

1. [How it works](#1-how-it-works)
2. [Before you start](#2-before-you-start)
3. [Folder structure](#3-folder-structure)
4. [Choose your server address](#4-choose-your-server-address)
5. [Build the app step by step](#5-build-the-app-step-by-step)
6. [Install it on a phone](#6-install-it-on-a-phone)
7. [Testing with a server on your own computer](#7-testing-with-a-server-on-your-own-computer)
8. [Release version (Google Play or sharing)](#8-release-version-google-play-or-sharing)
9. [Updating](#9-updating)
10. [Troubleshooting](#10-troubleshooting)
11. [Planned: AWS cloud backend](#11-planned-aws-cloud-backend)
12. [Known limits](#12-known-limits)
13. [License](#13-license)

---

## 1. How it works

```
 Android phone
 ┌───────────────┐   internet   ┌──────────────────────────┐
 │ Commons app   │ ───────────► │ Commons server + database │
 │ (this repo)   │              │ (commons-web repo)        │
 └───────────────┘              └──────────────────────────┘
```

- The app only **opens your website address**. Everything you change on the website shows up in the app straight away.
- You rebuild the APK only when you change the **app itself** (name, icon, address, permissions).
- Because it opens the real website, sign-in, cookies, uploads, chat and security all work exactly like in a browser.

## 2. Before you start

You need:

1. **The Commons server running** and reachable (see commons-web). For a real release this means a public **https** address.
2. A **Windows PC** (Mac and Linux also work).
3. **Node.js 20 or newer** from https://nodejs.org. Check with `node -v`.
4. **Android Studio** from https://developer.android.com/studio. Install it with the default options, open it once, and let it finish downloading the Android tools (this needs internet and takes a while).
5. A phone (with "install unknown apps" allowed) or the emulator inside Android Studio.

Tip: keep this project in a short folder **without spaces**, for example `C:\commons-android`. It avoids rare build problems.

## 3. Folder structure

```
commons-android/
├── package.json              Tools the project needs, plus shortcut commands
├── capacitor.config.json     ★ THE FILE YOU EDIT: app id and server address
├── README.md                 This file
├── ANDROID.md                Short build notes (optional)
├── .gitignore                Keeps generated files and signing keys out of Git
├── www/
│   └── index.html            Tiny placeholder page (the app opens your server instead)
├── assets/
│   ├── icon-only.png         The app icon (1024 × 1024)
│   ├── splash.png            Launch screen (light)
│   └── splash-dark.png       Launch screen (dark)
└── scripts/
    └── patch-android.js      Adds file downloads, camera access and privacy settings

Created on your computer when you build (NOT in Git):
├── node_modules/             Downloaded tools
└── android/                  The generated Android Studio project
```

## 4. Choose your server address

Open **`capacitor.config.json`**. You will see:

```json
{
  "appId": "com.yourcompany.commons",
  "appName": "Commons",
  "webDir": "www",
  "server": {
    "url": "https://YOUR-DOMAIN.com",
    "cleartext": false
  },
  "android": {
    "allowMixedContent": false
  }
}
```

**`appId`** is the app's unique name, written like a backwards web address, in lowercase with dots, for example `com.hai.commons`. It cannot be changed after you publish to Google Play.

**`url`** is the address of your Commons server **as the phone sees it**. `localhost` will **not** work, because on a phone it means the phone itself. Pick one:

| Where is your server?                             | Set `url` to                                                                               | Set `cleartext` to |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------ |
| On a real website with a domain                   | `https://commons.yourdomain.com`                                                           | `false`            |
| On your PC, phone on the **same Wi-Fi**           | `http://YOUR-PC-IP:3000` (find it with `ipconfig`, the _IPv4 Address_, e.g. `192.168.1.5`) | `true`             |
| On your PC, using the **Android Studio emulator** | `http://10.0.2.2:3000`                                                                     | `true`             |

`cleartext: true` allows plain `http`. Use it **only for testing**. Always use `https` and `false` for a real release.

## 5. Build the app step by step

Open Command Prompt in this folder and run these one at a time:

```
npm install
npx cap add android
npm run patch
npm run icons
npx cap sync android
```

What each does:

- `npm install` downloads the tools.
- `npx cap add android` creates the `android` folder.
- `npm run patch` adds file downloads (applicant resumes), camera access for photo/video posts, and turns off Android cloud backup of sign-in data. It will stop and tell you if the server address is still the placeholder.
- `npm run icons` creates all the icon and launch-screen sizes from the pictures in `assets/`.
- `npx cap sync android` copies your settings into the Android project.

(`npx cap open android` also tries to open Android Studio. If it says it cannot find it, just open the project yourself as below.)

**Open it in Android Studio:**

1. **File → Open**, then choose the **`android`** folder inside this project (not the main folder).
2. Wait for the progress bar at the bottom to finish (Gradle sync). The first time can take 10–20 minutes. Accept any licence or "trust project" questions.

**Create the APK:**

1. Menu **Build → Build Bundle(s) / APK(s) → Build APK(s)**.
2. When the message appears at the bottom right, click **locate**. The file is **`app-debug.apk`**:
   ```
   android\app\build\outputs\apk\debug\app-debug.apk
   ```

**Command-line alternative** (without clicking): create a file `android/local.properties` containing
`sdk.dir=C:/Users/YOUR_NAME/AppData/Local/Android/Sdk`, then:

```
cd android
gradlew assembleDebug
```

## 6. Install it on a phone

- **Copy the file:** send `app-debug.apk` to the phone (cable, Google Drive, email), open it, and allow **Install unknown apps** when asked.
- **Or with a cable:** turn on _USB debugging_ on the phone, then run `adb install app-debug.apk`.
- **Or the emulator:** in Android Studio pick a device (for example _Medium Phone_) and press the green ▶ **Run** button.

## 7. Testing with a server on your own computer

1. Start the Commons server from the **commons-web** folder:
   ```
   set HTTPS_ONLY=0
   npm start
   ```
   (With Docker, add `-e HTTPS_ONLY=0` to the `docker run` command.)
2. Set `url` and `cleartext: true` in `capacitor.config.json` as shown in section 4.
3. Run `npx cap sync android`, then build and install again.
4. For a real phone, make sure it is on the same Wi-Fi and that Windows Firewall allows port **3000**.
5. Verification emails are printed in the **server's terminal** until email (SMTP) is set up.

## 8. Release version (Google Play or sharing)

1. Set the real **https** address in `capacitor.config.json` and `"cleartext": false`. Run `npx cap sync android`.
2. Create a signing key **once**:
   ```
   keytool -genkey -v -keystore commons.jks -alias commons -keyalg RSA -keysize 2048 -validity 10000
   ```
   **Keep `commons.jks` and its passwords safe and never upload them to GitHub.** If you lose them you cannot update the app. (`.gitignore` already blocks `*.jks`.)
3. In Android Studio: **Build → Generate Signed Bundle / APK**. Choose **APK** to hand out directly, or **Android App Bundle** to upload to Google Play.
4. Google Play needs a developer account (one-time fee), a privacy-policy web page, screenshots and a description.
   Note: Google can reject apps that are only a website in a frame, so consider adding something specific to the app before publishing there. Sharing the APK directly has no such rule.

## 9. Updating

- **Website changes** (new features, fixes): deploy them to the server. The app shows them next time it opens. No new APK needed.
- **App changes** (icon, name, address, permissions): edit the files, run `npx cap sync android`, rebuild the APK.
- To refresh the icons after replacing the pictures in `assets/`: `npm run icons`, then `npx cap sync android`.

## 10. Troubleshooting

| Problem                                                       | Fix                                                                                                                   |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `Unable to launch Android Studio`                             | Open Android Studio yourself: **File → Open →** the `android` folder                                                  |
| A line such as `splash.png (60.24 KB)` shows "not recognized" | Harmless. It was pasted by mistake and Windows tried to run it                                                        |
| Gradle sync is slow                                           | Normal the first time (10–20 minutes). Keep internet on                                                               |
| `SDK location not found`                                      | Create `android/local.properties` with `sdk.dir=C:/Users/YOUR_NAME/AppData/Local/Android/Sdk`                         |
| App shows "Webpage not available" or a blank page             | The server is not running, or the address is wrong. Check section 4, and open the same address in the phone's browser |
| `ERR_CLEARTEXT_NOT_PERMITTED`                                 | You are using `http`. Set `"cleartext": true` for testing (or use `https`), then `npx cap sync android` and rebuild   |
| Sign-in does not stay or fails over `http`                    | Start the server with `HTTPS_ONLY=0` (testing only)                                                                   |
| `npm run patch` says to set your address                      | Edit `url` in `capacitor.config.json` first                                                                           |
| Build errors with a path containing spaces                    | Move the project to a short path such as `C:\commons-android` and repeat from `npx cap add android`                   |
| App id error                                                  | Use lowercase letters and dots only, each part starting with a letter                                                 |

## 11. Planned: AWS cloud backend

> **Status: planned, not done yet.** The Commons server and database are intended to run on AWS later.

When that is ready:

1. Deploy the **commons-web** server on AWS with a domain and HTTPS.
2. Put that `https://...` address in `capacitor.config.json` (`"cleartext": false`).
3. Run `npx cap sync android` and build a signed release (section 8).

## 12. Known limits

- The app needs an internet connection and a running server.
- The "Download codes" button for two-step backup codes saves a temporary file that an app cannot download. Copy the codes from the screen instead.
- Push notifications are not included yet.
- Photo, video and PDF uploads use the normal Android picker or camera.

## 13. License

Add a `LICENSE` file that matches how you want others to use this code. If you do not add one, all rights are reserved.
