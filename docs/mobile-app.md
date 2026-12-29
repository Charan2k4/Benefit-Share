# Android and iOS app

The app shows the same pages as the website, packaged with [Capacitor 8](https://capacitorjs.com/docs/v8). There is one
code base: a change in `frontend/src/` reaches the website, Android and iOS.

| | |
|---|---|
| Name | BenefitShare |
| App ID (Android) and Bundle ID (iOS) | `in.benefitshare.app`. **It can never change after the first release**, so decide before you publish |
| Android project | `frontend/android/`, Android 7 (API 24) and newer, built for API 36 |
| iOS project | `frontend/ios/`, iOS 15 and newer, iPhone, Swift Package Manager |
| Permissions | Internet and camera. The camera is for scanning a Household QR code and for photos of papers, and is asked for when it is used. iOS also explains the access to photos |
| Login on the phone | In the Android Keystore or the iOS Keychain, never in a backup (`src/phone/secureSession.ts`) |

**Status.** Written: both projects, icons, splash screens, permissions, links, back button, safe storage of the login, sharing and
printing (unit tests with stand-ins for the phone). **Not done:** no APK or iOS app was built and nothing ran on a phone or
emulator, because this computer has no Android SDK and iOS needs a Mac. Nothing is published in a store.

The package for the safe storage, `@aparajita/capacitor-secure-storage`, stays on version 8: version 9 needs Capacitor 9.

Windows, step by step, with every setting: [OWNER_MANUAL_COMPLETION_GUIDE.md](OWNER_MANUAL_COMPLETION_GUIDE.md), tasks 8 and 9. The commands below are for a Mac.

## What you need

| For | Tools |
|---|---|
| Both | Node 22.13 or newer, and the backend and website online ([deployment.md](deployment.md)). A phone cannot reach `localhost` on your Mac |
| Android | [Android Studio](https://developer.android.com/studio), Otter 2025.2.1 or newer. It installs the right Java and, in the first start, the Android SDK. Accept its licences there |
| iOS | A Mac with Xcode 26 or newer from the App Store. Open it once and let it install iOS |

## 1. Settings (once)

```bash
cd frontend
npm install
cp -n .env.mobile.example .env.mobile.local
open -e .env.mobile.local        # the https:// addresses of the backend and the website
open -e android/gradle.properties # benefitshareHost=<website without https://>
```

The backend must allow the app: `CORS_ORIGINS` contains `https://localhost` and `capacitor://localhost`.

## 2. Build the pages into both apps

```bash
npm run mobile
```

Repeat this after every change in `src/`. It stops with an explanation if a setting is missing.

## 3. Android

**On a phone:** Settings > About phone > tap *Build number* seven times, then switch on *USB debugging* under Developer
options. Connect it with a cable.

```bash
npx cap open android
```

Wait until Android Studio has finished loading, choose the phone or an emulator (Device Manager > Create) and press **Run**.
Without Android Studio's window:

```bash
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
export ANDROID_HOME="$HOME/Library/Android/sdk"
cd android && ./gradlew assembleDebug
# app/build/outputs/apk/debug/app-debug.apk
```

If it says `permission denied`: `chmod +x gradlew`.

### Release for Google Play

1. **Make the signing key, once.** Keep the file and its passwords in a safe place outside the project:

```bash
"$JAVA_HOME/bin/keytool" -genkeypair -v -keystore ~/benefitshare-release.jks -alias benefitshare \
  -keyalg RSA -keysize 4096 -validity 10000
```

2. Write `frontend/android/keystore.properties` (Git ignores it):

```properties
storeFile=/Users/<you>/benefitshare-release.jks
storePassword=...
keyAlias=benefitshare
keyPassword=...
```

3. For every release, raise `versionCode` by one in `android/app/build.gradle` and set `versionName`. Then:

```bash
npm run mobile
cd android && ./gradlew bundleRelease
# app/build/outputs/bundle/release/app-release.aab
```

4. In the [Play Console](https://play.google.com/console) (a paid, one-time registration): create the app, accept *Play App
   Signing*, upload the `.aab`, fill in store texts, screenshots, privacy policy address, *Data safety* and content rating.
5. Personal developer accounts created after 13 November 2023 first need a closed test with at least
   [12 testers for 14 days in a row](https://support.google.com/googleplay/android-developer/answer/14151465).

New apps must target [API 36](https://support.google.com/googleplay/android-developer/answer/11926878), which this project does.

## 4. iOS (only on a Mac)

```bash
npx cap open ios
```

1. In Xcode: *App* at the top left > target *App* > **Signing & Capabilities** > choose your **Team**. A free Apple ID is
   enough for your own iPhone; the app then works for 7 days.
2. Choose an iPhone or a simulator and press **Run**. On the iPhone, the first time: Settings > Privacy & Security >
   Developer Mode, and Settings > General > VPN & Device Management > trust yourself.

### Release for the App Store

1. Join the [Apple Developer Program](https://developer.apple.com/programs/) (paid, yearly).
2. In [App Store Connect](https://appstoreconnect.apple.com) create the app with the Bundle ID `in.benefitshare.app`.
3. In Xcode, target *App* > General: set *Version* and raise *Build*. Choose *Any iOS Device* > **Product > Archive** >
   *Distribute App*.
4. Try it with TestFlight, then add texts, screenshots, privacy details and the privacy policy, and submit it for review.

Give the reviewers a login: a test phone number with its fixed code for a worker, and an email with a password for a household.

### Both stores: privacy policy and closing an account

Both are built. The privacy policy is at `https://<website>/privacy`; enter this address in both stores after you filled in who runs
BenefitShare ([deployment.md](deployment.md)). An account can be closed inside the app under *Profile > Close my account*, and people
without the app reach the same page on the website. What is deleted and what stays is described in
[authentication.md](authentication.md#closing-an-account); Google asks for this in *Data safety*. The public address for the stores, open
without a login, is `https://<website>/delete-account`.

Apple also wants a *privacy manifest*. It is `ios/App/App/PrivacyInfo.xcprivacy`, with the one reason that `@capacitor/filesystem` needs. Look at it again
when you add a package.

## 5. Links that open the app

Household links (`/connect/…`), shared passports, invitations and login emails should open the app instead of the browser.
The app is prepared. Two small files on the website prove that app and website belong together. Create them in
`frontend/public/.well-known/`, then deploy the website.

`assetlinks.json` (Android). The fingerprint is in the Play Console under *App integrity > App signing key certificate*. For
builds from your Mac, add the one from `./gradlew signingReport`:

```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "in.benefitshare.app",
    "sha256_cert_fingerprints": ["AA:BB:…"]
  }
}]
```

`apple-app-site-association` (iOS, without a file ending). `TEAMID` is in your Apple developer account:

```json
{ "applinks": { "apps": [], "details": [{
  "appID": "TEAMID.in.benefitshare.app",
  "paths": ["/connect/*", "/passport/*", "/register/society*", "/register/office*", "/verify-email", "/reset-password"]
}] } }
```

In Xcode: Signing & Capabilities > **+ Capability** > *Associated Domains* > `applinks:<website without https://>`. This
needs the paid program, so it is not switched on in the project: signing with a free Apple ID would fail.

Without these files everything still works, but links open the website. **Important for email logins inside the app:** a
login link can only be completed where it was requested. Until links open the app, people confirm their email in the browser
and then log in in the app with their password.

## 6. Icons and splash screen

They are drawn from one design in `frontend/scripts/make-icons.mjs`. Change it there and run `npm run icons` (needs Google
Chrome), then `npm run mobile`.

## 7. Test on a real phone

- [ ] Icon, name and splash screen. The clock is readable and nothing is hidden behind it or behind the bottom bar
- [ ] SMS code: the number keyboard opens and the code page is still there after switching to the SMS app and back
- [ ] Close the app completely and open it again: still logged in. Also after a restart of the phone
- [ ] Copies of papers: take a photo of a paper, choose one from the gallery, choose a PDF. Open it again
- [ ] Scan a QR code: allow the camera. Then refuse it (delete and reinstall the app): *Take a photo* and typing the code work
- [ ] Keyboard: the field you type in stays visible, also at the bottom of a long form
- [ ] Android back button: one page back, on the first page it leaves the app. iPhone: every page has a way back
- [ ] WhatsApp, phone numbers and government websites open outside the app
- [ ] Salary statement: *Print or save as PDF*, and *Download as spreadsheet* offers other apps
- [ ] Airplane mode while a page is open: one line at the top, the page stays readable, *Save* says that nothing was saved.
      Switch it off: the line disappears by itself
- [ ] Turn the phone sideways, use the largest text size, use Hindi
- [ ] A household link sent by WhatsApp opens the app (after step 5)

There are no push notifications. Messages are in the app, and by WhatsApp when that is set up.
