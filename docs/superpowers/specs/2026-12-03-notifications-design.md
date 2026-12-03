# KeepTabs Notification System Design Specification

- **Date**: 2026-12-03
- **Branch**: `notifications`
- **Status**: Approved
- **Target Platforms**: Android (background/closed + foreground via Tauri v2), Desktop & Web (foreground via Tauri / Browser)

---

## 1. Goals & Scope

KeepTabs notifies users about tab lifecycle activity with reliable closed-app delivery on Android and immediate foreground alerts across Web, Desktop, and Android:

1. **Android Background / Killed Delivery:** Push notifications via Firebase Cloud Messaging (FCM HTTP v1) triggered by Supabase Database Webhooks on `public.transactions`. Tapping a notification launches or focuses `MainActivity` and navigates directly to `/partner/:partnerId`.
2. **Foreground Delivery (Web, Desktop, Android):** Unified global Supabase Realtime listener in `src/App.tsx` displaying clickable Sonner toasts (with a "View" action to `/partner/:partnerId`) and native OS notifications on Desktop (Tauri plugin) and unfocused Web tabs (Browser `Notification` API).
3. **Events Covered:**
   - **New Tab Request** (`INSERT`, `approval === "false"`): notifies the non-creator party (`otherPartyId`), fixing the previous bug where `"I Owe Them"` requests were ignored.
   - **Tab Approved** (`UPDATE`, `"false"` → `"true"`): notifies `creator_id`.
   - **Tab Declined** (`UPDATE`, `"false"` → `"declined"`): notifies `creator_id`.
4. **In-App Pending Badges:** `Home` queries pending incoming requests (`approval === "false"` and `creator_id !== currentUserId`), refreshes on `transactions` Realtime changes, and renders a pending count badge on `PartnerCard`.

---

## 2. Data Model & Security (`public.device_tokens`)

Migration: `supabase/migrations/20261203000000_create_device_tokens.sql`

- **Table `public.device_tokens`**:
  - `id uuid primary key default gen_random_uuid()`
  - `user_id uuid not null references auth.users(id) on delete cascade`
  - `token text not null unique`
  - `platform text not null default 'android' check (platform in ('android'))`
  - `created_at timestamptz not null default now()`
  - `updated_at timestamptz not null default now()`
  - Index: `device_tokens_user_id_idx` on `(user_id)`
- **RLS**: Enabled. `authenticated` users can `SELECT` and `DELETE` only rows where `auth.uid() = user_id`.
- **RPCs (`SECURITY DEFINER`, `set search_path = public`)**:
  - `public.upsert_device_token(p_token text, p_platform text default 'android')`: validates `auth.uid()`, trims/validates `p_token`, checks `p_platform in ('android')`, and upserts on `(token)` so switching accounts on the same phone safely reassigns ownership without RLS conflict.
  - `public.delete_device_token(p_token text)`: deletes the token row owned by `auth.uid()` on sign-out or account deletion.

---

## 3. Event Rules & Deduplication

Shared pure logic in `src/lib/notification-events.ts` (and mirrored in `supabase/functions/send-tab-notification/event.ts` for self-contained Deno bundling):

- Given `record` (`id`, `payee_id`, `recipient_id`, `creator_id`, `amount`, `explanation`, `approval`):
  - Rejects malformed records missing required IDs, where `payee_id === recipient_id`, or where `creator_id` is neither `payee_id` nor `recipient_id`.
  - `otherPartyId = creator_id === payee_id ? recipient_id : payee_id`.
  - **`INSERT` (`approval === "false"`)**: `targetUserId = otherPartyId`, `actorUserId = creator_id`, `partnerId = creator_id`, `targetOwesActor = (recipient_id === otherPartyId)`.
  - **`UPDATE`**: ignores no-op updates or transitions not starting from `"false"` (when `oldRecord.approval` is provided). Maps `"true"` → `"approved"` and `"declined"` → `"declined"` with `targetUserId = creator_id`, `actorUserId = otherPartyId`, `partnerId = otherPartyId`.
- **Deduplication (`NotificationDeduplicator`)**: TTL cache (`60_000 ms`, max `200` entries) keyed by `${transactionId}:${type}` prevents duplicate alerts if both Realtime and Android foreground FCM deliver the same event.

---

## 4. Backend Push Pipeline

- **Edge Function**: `supabase/functions/send-tab-notification/`
  - `verify_jwt = false` in `supabase/config.toml`; authenticates Database Webhooks via constant-time comparison of `x-webhook-secret` against `WEBHOOK_SECRET`.
  - Resolves event with `resolveTabNotificationEvent`, fetches actor username from `public.profiles` and target tokens from `public.device_tokens` using `SUPABASE_SERVICE_ROLE_KEY`.
  - Signs a Google OAuth2 RS256 JWT using Web Crypto (`FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`) and caches the access token until 5 minutes before expiry.
  - Sends FCM HTTP v1 notifications with both `notification` (`title`, `body`) and `data` (`type`, `transactionId`, `partnerId`, `partnerName`), `android.priority = "high"`, `channel_id = "keeptabs_tab_requests"`, and `tag = dedupeKey` (no `click_action` so Android launches `MainActivity` with `data` extras).
  - Automatically prunes tokens returning `404` or `UNREGISTERED` / `INVALID_ARGUMENT` registration token errors.

---

## 5. Android Native Bridge

Located in `src-tauri/gen/android/`:
- Conditional Google Services Gradle plugin (`if (file("google-services.json").exists())`) plus `firebase-bom:35.2.0` and `firebase-messaging`, keeping local builds green even before Firebase config is added.
- `KeepTabsMessagingService` (`FirebaseMessagingService`):
  - `onNewToken` stores the token in `SharedPreferences` and notifies the WebView via `keeptabs:fcm-token`.
  - `onMessageReceived` forwards foreground messages to the WebView via `keeptabs:foreground-push` without posting a redundant system notification.
- `KeepTabsPushBridge` + `MainActivity`:
  - Creates notification channel `keeptabs_tab_requests` (`IMPORTANCE_HIGH`).
  - Exposes `@JavascriptInterface` object `window.KeepTabsPush` (`isAvailable`, `getToken`, `requestPermission`, `consumePendingNavigation`, `consumePendingForegroundPush`).
  - Captures launch/warm-start intent extras (`partnerId`, `partnerName`, `transactionId`, `type`) in `onCreate` and `onNewIntent` and emits parameterless `CustomEvent`s (`keeptabs:push-open`, `keeptabs:fcm-token`, `keeptabs:push-permission`, `keeptabs:foreground-push`) — never interpolating user data into `evaluateJavascript`.

---

## 6. Frontend Integration & Error Handling

- `src/lib/push-bridge.ts`: typed wrapper around `window.KeepTabsPush` and Supabase RPC registration/cleanup.
- `src/lib/notifications.ts`: dispatches clickable Sonner toasts (`showTabNotificationToast`) and OS alerts (`notify`) routed by runtime (no OS banner on foreground Android, Tauri plugin on Desktop, Browser `Notification` on unfocused Web).
- `src/App.tsx`: single global `global-realtime-transactions` listener + Android bridge lifecycle wiring.
- `src/pages/Home.tsx` & `src/components/PartnerCard.tsx`: removed duplicate transaction toast listener; added live `pendingCounts` badges.
- `src/pages/Partner.tsx` & `src/main.tsx`: supports `/partner/:partnerId` deep-link route, fetches missing partner profile name on cold start, and subscribes to live partner `transactions` and `debts` updates.
- `src/components/layout/AppHeader.tsx`: unregisters device token on sign-out and account deletion.
