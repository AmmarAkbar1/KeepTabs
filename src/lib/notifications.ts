import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import { toast } from "sonner";
import { isAndroidPushEnvironment } from "@/lib/push-bridge";
import type { TabNotificationType } from "@/lib/notification-events";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Displays a platform-appropriate OS notification when the app is in foreground/unfocused.
 * On Android, foreground alerts are shown as clickable Sonner toasts while background/closed
 * alerts arrive via FCM.
 */
export async function notify(
  title: string,
  body: string,
  options?: { onClick?: () => void }
): Promise<void> {
  if (isAndroidPushEnvironment()) {
    return;
  }

  if (isTauriRuntime()) {
    try {
      let permissionGranted = await isPermissionGranted();
      if (!permissionGranted) {
        const permission = await requestPermission();
        permissionGranted = permission === "granted";
      }

      if (permissionGranted) {
        sendNotification({ title, body });
      }
    } catch (err) {
      console.error("Tauri notification error:", err);
    }
    return;
  }

  if (typeof window === "undefined" || !("Notification" in window)) {
    return;
  }

  // In a focused web tab, the Sonner toast is already visible
  const isUnfocused = document.visibilityState === "hidden" || !document.hasFocus();
  if (!isUnfocused) {
    return;
  }

  try {
    let permission = Notification.permission;
    if (permission === "default") {
      permission = await Notification.requestPermission();
    }

    if (permission === "granted") {
      const browserNotification = new Notification(title, { body });
      browserNotification.onclick = () => {
        window.focus();
        options?.onClick?.();
        browserNotification.close();
      };
    }
  } catch (err) {
    console.error("Browser notification error:", err);
  }
}

export function showTabNotificationToast(
  title: string,
  body: string,
  options?: { type?: TabNotificationType; onOpen?: () => void }
): void {
  const toastOptions = {
    description: body,
    duration: 6000,
    action: options?.onOpen
      ? {
          label: "View",
          onClick: () => options.onOpen?.(),
        }
      : undefined,
  };

  if (options?.type === "approved") {
    toast.success(title, toastOptions);
  } else if (options?.type === "declined") {
    toast.info(title, toastOptions);
  } else {
    toast(title, toastOptions);
  }
}
