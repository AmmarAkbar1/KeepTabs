import { supabase } from "@/lib/supabase";

export interface KeepTabsPushNativeBridge {
  isAvailable(): boolean;
  getToken(): string;
  requestPermission(): boolean;
  consumePendingNavigation(): string;
  consumePendingForegroundPush(): string;
}

export interface PendingPushNavigation {
  partnerId: string;
  partnerName?: string;
  transactionId?: string;
  type?: string;
}

export interface ForegroundPushPayload {
  title: string;
  body: string;
  type?: string;
  transactionId?: string;
  partnerId?: string;
  partnerName?: string;
}

declare global {
  interface Window {
    KeepTabsPush?: KeepTabsPushNativeBridge;
  }
}

export function isAndroidPushEnvironment(): boolean {
  return typeof window !== "undefined" && Boolean(window.KeepTabsPush);
}

export function isAndroidPushAvailable(): boolean {
  if (typeof window === "undefined" || !window.KeepTabsPush) {
    return false;
  }
  try {
    return Boolean(window.KeepTabsPush.isAvailable());
  } catch {
    return false;
  }
}

/**
 * Requests Android notification permission (when needed) and registers the
 * current device's FCM token against the authenticated Supabase user.
 */
export async function syncAndroidDeviceToken(): Promise<void> {
  if (typeof window === "undefined" || !window.KeepTabsPush) {
    return;
  }

  if (!isAndroidPushAvailable()) {
    return;
  }

  try {
    window.KeepTabsPush.requestPermission();
    const token = window.KeepTabsPush.getToken().trim();
    if (!token) {
      return;
    }

    const { error } = await supabase.rpc("upsert_device_token", {
      p_token: token,
      p_platform: "android",
    });

    if (error) {
      console.warn("Failed to sync Android device token:", error.message);
    }
  } catch (err) {
    console.warn("Android push token sync failed:", err);
  }
}

/**
 * Best-effort removal of the current device's FCM token on sign-out or account deletion.
 */
export async function unregisterAndroidDeviceToken(): Promise<void> {
  if (typeof window === "undefined" || !window.KeepTabsPush) {
    return;
  }

  try {
    const token = window.KeepTabsPush.getToken().trim();
    if (!token) {
      return;
    }

    const { error } = await supabase.rpc("delete_device_token", {
      p_token: token,
    });

    if (error) {
      console.warn("Failed to delete Android device token:", error.message);
    }
  } catch (err) {
    console.warn("Android push token cleanup failed:", err);
  }
}

export function consumePendingPushNavigation(): PendingPushNavigation | null {
  if (typeof window === "undefined" || !window.KeepTabsPush) {
    return null;
  }

  try {
    const raw = window.KeepTabsPush.consumePendingNavigation();
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<PendingPushNavigation>;
    const partnerId = typeof parsed.partnerId === "string" ? parsed.partnerId.trim() : "";
    if (!partnerId) {
      return null;
    }
    return {
      partnerId,
      partnerName: typeof parsed.partnerName === "string" ? parsed.partnerName : undefined,
      transactionId:
        typeof parsed.transactionId === "string" ? parsed.transactionId : undefined,
      type: typeof parsed.type === "string" ? parsed.type : undefined,
    };
  } catch {
    return null;
  }
}

export function consumePendingForegroundPush(): ForegroundPushPayload | null {
  if (typeof window === "undefined" || !window.KeepTabsPush) {
    return null;
  }

  try {
    const raw = window.KeepTabsPush.consumePendingForegroundPush();
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<ForegroundPushPayload>;
    const title = typeof parsed.title === "string" ? parsed.title : "";
    const body = typeof parsed.body === "string" ? parsed.body : "";
    if (!title && !body) {
      return null;
    }
    return {
      title,
      body,
      type: typeof parsed.type === "string" ? parsed.type : undefined,
      transactionId:
        typeof parsed.transactionId === "string" ? parsed.transactionId : undefined,
      partnerId: typeof parsed.partnerId === "string" ? parsed.partnerId : undefined,
      partnerName: typeof parsed.partnerName === "string" ? parsed.partnerName : undefined,
    };
  } catch {
    return null;
  }
}
