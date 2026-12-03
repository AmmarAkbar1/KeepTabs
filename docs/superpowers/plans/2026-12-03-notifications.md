# KeepTabs Notification System Implementation Plan

> **Goal:** Deliver closed-app Android push notifications (FCM + Supabase Edge Function) and unified foreground notifications + pending badges across Web, Desktop, and Android.
> **Spec:** [2026-12-03-notifications-design.md](../specs/2026-12-03-notifications-design.md)

## Task Checklist

- [x] **Task 1: Design spec & plan docs**
  - `docs/superpowers/specs/2026-12-03-notifications-design.md`
  - `docs/superpowers/plans/2026-12-03-notifications.md`
- [x] **Task 2: Supabase database migration & function config**
  - Create `supabase/config.toml` (`verify_jwt = false` for `send-tab-notification`)
  - Create `supabase/migrations/20261203000000_create_device_tokens.sql` (`device_tokens` table, RLS policies, `upsert_device_token`, `delete_device_token`)
- [x] **Task 3: Pure shared notification event logic & unit tests (TDD)**
  - Create `src/lib/notification-events.ts` (`resolveTabNotificationEvent`, `formatTabNotification`, `countPendingRequestsByPartner`, `NotificationDeduplicator`)
  - Create `tests/notification-events.test.ts` and verify via `tsc` + `node --test`
- [x] **Task 4: Supabase Edge Function (`send-tab-notification`)**
  - Create `supabase/functions/send-tab-notification/event.ts` (parity-tested with `src/lib/notification-events.ts`)
  - Create `supabase/functions/send-tab-notification/fcm.ts` (Web Crypto RS256 OAuth2 + FCM HTTP v1 sender)
  - Create `supabase/functions/send-tab-notification/index.ts` (webhook verification, profile/token lookup, send & prune stale tokens)
- [x] **Task 5: Android native FCM bridge**
  - Update `src-tauri/gen/android/build.gradle.kts`, `src-tauri/gen/android/app/build.gradle.kts`, `src-tauri/gen/android/.gitignore`, `src-tauri/gen/android/app/src/main/AndroidManifest.xml`
  - Create `KeepTabsPushBridge.kt`, `KeepTabsMessagingService.kt`, and update `MainActivity.kt`
- [x] **Task 6: Frontend push bridge, unified notifications, deep-link routing & pending badges**
  - Create `src/lib/push-bridge.ts`
  - Update `src/lib/notifications.ts`, `src/main.tsx`, `src/App.tsx`, `src/components/layout/AppHeader.tsx`, `src/pages/Home.tsx`, `src/components/PartnerCard.tsx`, `src/pages/Partner.tsx`
- [x] **Task 7: Firebase & Supabase setup documentation**
  - Create `docs/NOTIFICATIONS_SETUP.md` and link from `README.md`
- [x] **Task 8: Verification & commit**
  - Run `./node_modules/.bin/tsc --noEmit`
  - Run unit tests (including Edge Function `event.ts` parity tests)
  - Commit on `notifications` branch
