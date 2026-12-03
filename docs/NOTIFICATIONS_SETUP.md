# Push & Realtime Notifications Setup Guide

KeepTabs uses two notification paths:
- **Android (background / app closed):** Supabase Database Webhook on `public.transactions` → Supabase Edge Function `send-tab-notification` → Firebase Cloud Messaging (FCM HTTP v1) → Android system notification (tapping opens directly to that partner's tab screen).
- **Web, Desktop & Foreground Android:** A single global Supabase Realtime listener displaying clickable in-app toasts (plus desktop/unfocused-browser OS notifications) and live pending-request badges on partner cards.

Follow these steps once to enable Android background push notifications for your Firebase and Supabase projects.

---

## 1. Prerequisites

- A [Firebase](https://console.firebase.google.com/) account (free Spark plan is sufficient — FCM has no usage charge).
- A [Supabase](https://supabase.com/) project already linked to KeepTabs.
- [Supabase CLI](https://supabase.com/docs/guides/cli) installed and authenticated (`supabase login`).
- A **physical Android device** with **Google Play Services** installed (Android Emulators without Google Play Services cannot receive FCM tokens or background pushes).
- **Node.js `>=20.12.0`**, **Rust**, and the **Android SDK / NDK** installed to build the Android app.

---

## 2. Firebase Setup (FCM)

### 2.1 Create a Firebase project & register the Android app
1. Open the [Firebase Console](https://console.firebase.google.com/) and create a new project (or select an existing one). Google Analytics is optional.
2. Click **Add app → Android**.
3. Enter the exact Android package name from `src-tauri/gen/android/app/build.gradle.kts`:
   ```text
   com.ammar.keeptabs
   ```
4. *(Optional)* Enter an app nickname such as `KeepTabs`. You can leave the SHA-1 field blank for FCM.
5. Click **Register app**, then download **`google-services.json`**.

### 2.2 Place `google-services.json` in the Android project
Move the downloaded file to:
```text
src-tauri/gen/android/app/google-services.json
```
> **Note:** `src-tauri/gen/android/.gitignore` ignores `app/google-services.json` so your Firebase project config is not accidentally committed. When `google-services.json` is present, Gradle automatically applies the `com.google.gms.google-services` plugin during Android builds.

### 2.3 Generate a Firebase Service Account key
The Supabase Edge Function authenticates to FCM HTTP v1 using a Firebase Service Account:
1. In the Firebase Console, open **Project settings** (gear icon) → **Service accounts**.
2. Click **Generate new private key** and confirm **Generate key**.
3. Open the downloaded `.json` key file and note these three values (keep this file private and never commit it):
   - `project_id` → used for `FIREBASE_PROJECT_ID`
   - `client_email` → used for `FIREBASE_CLIENT_EMAIL`
   - `private_key` → used for `FIREBASE_PRIVATE_KEY`

---

## 3. Supabase Database Setup

### 3.1 Apply the `device_tokens` migration
Apply `supabase/migrations/20261203000000_create_device_tokens.sql`, which creates the `public.device_tokens` table, row-level security policies, and the `upsert_device_token` / `delete_device_token` RPC functions.

**Option A — Supabase CLI:**
```bash
supabase link --project-ref <YOUR_PROJECT_REF>
supabase db push
```

**Option B — Supabase Dashboard SQL Editor:**
Copy the contents of `supabase/migrations/20261203000000_create_device_tokens.sql` and run it in **SQL Editor → New query**.

### 3.2 Enable Realtime replication
Ensure foreground Realtime notifications and live balance/badge updates are enabled:
1. Open **Database → Publications** in the Supabase Dashboard.
2. Select **`supabase_realtime`**.
3. Verify both **`public.transactions`** and **`public.debts`** are toggled ON.

---

## 4. Supabase Edge Function Setup (`send-tab-notification`)

### 4.1 Generate a shared webhook secret
Create a strong random secret so only your Supabase Database Webhook can invoke the Edge Function:
```bash
openssl rand -hex 32
```
Save the output — you will paste the exact same value into both `WEBHOOK_SECRET` and the Database Webhook header.

### 4.2 Set Edge Function secrets
Run `supabase secrets set` with your Firebase Service Account values and `WEBHOOK_SECRET`:

```bash
supabase secrets set \
  FIREBASE_PROJECT_ID="your-firebase-project-id" \
  FIREBASE_CLIENT_EMAIL="firebase-adminsdk-xxxx@your-firebase-project-id.iam.gserviceaccount.com" \
  FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nYOUR_KEY_LINES_WITH_ESCAPED_NEWLINES\n-----END PRIVATE KEY-----\n" \
  WEBHOOK_SECRET="your-generated-hex-secret"
```

> **Tip for `FIREBASE_PRIVATE_KEY`:**
> - Copy the `private_key` string **directly from the JSON file** (which already uses literal `\n` characters inside quotes) — `supabase/functions/send-tab-notification/fcm.ts` automatically converts `\n` into real newlines before importing the PKCS#8 key.
> - Alternatively, put all secrets into a local `.env.functions` file (outside git) and run `supabase secrets set --env-file .env.functions`.
> - Note that `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically by Supabase Edge Functions.

### 4.3 Deploy the Edge Function
Deploy with `--no-verify-jwt` because Supabase Database Webhooks authenticate using your `x-webhook-secret` header rather than a user JWT (`supabase/config.toml` also configures `verify_jwt = false`):

```bash
supabase functions deploy send-tab-notification --no-verify-jwt
```

---

## 5. Supabase Database Webhook Setup

1. In the Supabase Dashboard, go to **Database → Webhooks** (under **Integrations** / **Database**).
2. Click **Create a new hook** and configure:
   - **Name:** `send-tab-notification`
   - **Table:** `public.transactions`
   - **Events:** Check **`Insert`** and **`Update`**
   - **Type:** `Supabase Edge Functions`
   - **Edge Function:** `send-tab-notification`
   - **HTTP Method:** `POST`
3. Under **HTTP Headers**, add:
   - `Content-Type`: `application/json`
   - `x-webhook-secret`: `<exact WEBHOOK_SECRET from step 4.1>`
4. Click **Create webhook**.

---

## 6. Verification & Troubleshooting

### 6.1 Verify Web & Desktop foreground notifications
1. Start the app (`npm run dev` for web or `npm run tauri dev` for desktop) and sign in with two accounts in separate sessions/windows.
2. Create a **"They Owe Me"** or **"I Owe Them"** tab request from Account A → Account B.
3. Verify Account B receives a clickable toast (with a **View** button opening that partner's tab page), an updated pending badge on `Home`, and a desktop/browser OS notification when the window is unfocused.
4. Approve or decline the tab from Account B → verify Account A receives the `Tab Approved` / `Tab Declined` notification.

### 6.2 Verify Android closed-app push & tap-to-open
1. Build and run on a physical Android device (`npm run tauri android dev` or build/install an APK).
2. Sign in and accept Android's notification permission prompt (Android 13+).
3. Confirm your device token was saved in Supabase (`Table Editor → device_tokens` should show a row for your `user_id` with `platform = 'android'`).
4. Swipe KeepTabs completely closed from Android's recent apps switcher.
5. From another device or the web app, send a tab request to that user (or approve/decline one of their pending tabs).
6. Within a few seconds, the Android system notification should arrive on channel **Tab Requests & Updates** (`keeptabs_tab_requests`).
7. Tap the notification → KeepTabs launches directly to that partner's `/partner/:partnerId` screen.

### 6.3 Inspecting Android logs
Connect your Android device over USB and watch native push bridge and Firebase logs:
```bash
adb logcat -s KeepTabsPush FirebaseMessaging
```

### 6.4 Common Issues
| Symptom | Likely Cause & Fix |
|---|---|
| Gradle warns `google-services.json not found` and `device_tokens` stays empty | Confirm the file is at `src-tauri/gen/android/app/google-services.json` and matches package name `com.ammar.keeptabs`, then rebuild. |
| `getToken()` fails or never arrives on Android emulator | Standard AOSP emulators lack Google Play Services. Test on a physical Android device or a Play Store system image. |
| Webhook logs `401 Invalid JWT` | Re-deploy with `supabase functions deploy send-tab-notification --no-verify-jwt` and check `supabase/config.toml`. |
| Webhook logs `401 Unauthorized` | Ensure the Database Webhook header `x-webhook-secret` matches `WEBHOOK_SECRET` set via `supabase secrets set`. |
| Edge Function fails signing JWT (`DOMException` / key import error) | Verify `FIREBASE_PRIVATE_KEY` is the full PKCS#8 private key (`-----BEGIN PRIVATE KEY-----` ... `-----END PRIVATE KEY-----`) with `\n` intact. |
| No Android notification shown even though `sent: 1` | Check Android **App info → Notifications** for KeepTabs (ensure **Tab Requests & Updates** channel is allowed and Do Not Disturb isn't blocking it). |
| Foreground alerts or pending badges don't update live | Confirm `public.transactions` and `public.debts` are enabled in **Database → Publications → `supabase_realtime`**. |
