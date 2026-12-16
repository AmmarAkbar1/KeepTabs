import { useEffect, useRef } from "react";
import { Outlet, useNavigate } from "react-router";
import type { RealtimeChannel, Session } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "./lib/supabase";
import { notify, showTabNotificationToast } from "./lib/notifications";
import {
  NotificationDeduplicator,
  formatTabNotification,
  resolveTabNotificationEvent,
  type TabNotificationType,
  type TransactionRecord,
} from "./lib/notification-events";
import {
  consumePendingForegroundPush,
  consumePendingPushNavigation,
  syncAndroidDeviceToken,
} from "./lib/push-bridge";
import { Toaster } from "@/components/ui/sonner";
import { KeyRound } from "lucide-react";

export default function App() {
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  const deduplicatorRef = useRef(new NotificationDeduplicator());
  const usernameCacheRef = useRef(new Map<string, string>());

  useEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    let isDisposed = false;
    let channel: RealtimeChannel | null = null;
    let activeUserId: string | null = null;

    function openPartnerRoute(partnerId: string, partnerName?: string | null) {
      const targetPath = `/partner/${encodeURIComponent(partnerId)}`;
      navigateRef.current(targetPath, {
        state: partnerName
          ? { partner: partnerName, partnerId }
          : { partnerId },
      });
    }

    async function getActorName(actorUserId: string): Promise<string | null> {
      const cached = usernameCacheRef.current.get(actorUserId);
      if (cached) {
        return cached;
      }

      try {
        const { data } = await supabase
          .from("profiles")
          .select("username")
          .eq("id", actorUserId)
          .maybeSingle();

        const username = data?.username?.trim();
        if (username) {
          usernameCacheRef.current.set(actorUserId, username);
          return username;
        }
      } catch {
        // Best-effort lookup; falls back to generic partner copy
      }

      return null;
    }

    async function handleTransactionChange(
      eventType: "INSERT" | "UPDATE",
      record: TransactionRecord,
      oldRecord: Partial<TransactionRecord> | null,
      currentUserId: string
    ) {
      const event = resolveTabNotificationEvent(eventType, record, oldRecord);
      if (!event || event.targetUserId !== currentUserId) {
        return;
      }

      if (!deduplicatorRef.current.shouldProcess(event.dedupeKey)) {
        return;
      }

      const actorName = await getActorName(event.actorUserId);
      const { title, body } = formatTabNotification(event, actorName);
      const onOpen = () => openPartnerRoute(event.partnerId, actorName);

      showTabNotificationToast(title, body, { type: event.type, onOpen });
      void notify(title, body, { onClick: onOpen });
    }

    function consumeAndNavigateIfReady() {
      if (!activeUserId) {
        return;
      }
      const nav = consumePendingPushNavigation();
      if (nav?.partnerId) {
        openPartnerRoute(nav.partnerId, nav.partnerName || null);
      }
    }

    function teardownChannel() {
      if (channel) {
        supabase.removeChannel(channel);
        channel = null;
      }
    }

    function setupForSession(session: Session | null) {
      if (isDisposed) return;

      if (!session?.user) {
        activeUserId = null;
        teardownChannel();
        return;
      }

      const currentUserId = session.user.id;
      if (activeUserId !== currentUserId || !channel) {
        activeUserId = currentUserId;
        teardownChannel();

        channel = supabase
          .channel("global-realtime-transactions")
          .on(
            "postgres_changes",
            {
              event: "INSERT",
              schema: "public",
              table: "transactions",
            },
            (payload) => {
              void handleTransactionChange(
                "INSERT",
                payload.new as TransactionRecord,
                null,
                currentUserId
              );
            }
          )
          .on(
            "postgres_changes",
            {
              event: "UPDATE",
              schema: "public",
              table: "transactions",
            },
            (payload) => {
              void handleTransactionChange(
                "UPDATE",
                payload.new as TransactionRecord,
                (payload.old as Partial<TransactionRecord> | null) ?? null,
                currentUserId
              );
            }
          )
          .subscribe();
      }

      void syncAndroidDeviceToken();
      consumeAndNavigateIfReady();
    }

    void supabase.auth.getSession().then(({ data: { session } }) => {
      setupForSession(session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((authEvent, session) => {
      if (authEvent === "PASSWORD_RECOVERY") {
        if (window.location.pathname !== "/login") {
          navigateRef.current("/reset-password", { replace: true });
        }
        return;
      }

      if (!session?.user) {
        setupForSession(null);
        return;
      }

      if (authEvent === "SIGNED_IN" || activeUserId !== session.user.id) {
        setupForSession(session);
      }
    });

    const handleTokenOrPermissionUpdate = () => {
      if (activeUserId) {
        void syncAndroidDeviceToken();
      }
    };

    const handlePushOpen = () => {
      consumeAndNavigateIfReady();
    };

    const handleForegroundPush = () => {
      if (!activeUserId) {
        return;
      }
      const payload = consumePendingForegroundPush();
      if (!payload) {
        return;
      }

      const dedupeKey =
        payload.transactionId && payload.type
          ? `${payload.transactionId}:${payload.type}`
          : `fcm:${payload.title}:${payload.body}`;

      if (!deduplicatorRef.current.shouldProcess(dedupeKey)) {
        return;
      }

      const toastType: TabNotificationType | undefined =
        payload.type === "new_request" ||
        payload.type === "approved" ||
        payload.type === "declined"
          ? payload.type
          : undefined;

      const partnerId = payload.partnerId?.trim();
      showTabNotificationToast(payload.title || "KeepTabs", payload.body, {
        type: toastType,
        onOpen: partnerId
          ? () => openPartnerRoute(partnerId, payload.partnerName || null)
          : undefined,
      });
    };

    window.addEventListener("keeptabs:fcm-token", handleTokenOrPermissionUpdate);
    window.addEventListener("keeptabs:push-permission", handleTokenOrPermissionUpdate);
    window.addEventListener("keeptabs:push-open", handlePushOpen);
    window.addEventListener("keeptabs:foreground-push", handleForegroundPush);

    return () => {
      isDisposed = true;
      window.removeEventListener("keeptabs:fcm-token", handleTokenOrPermissionUpdate);
      window.removeEventListener("keeptabs:push-permission", handleTokenOrPermissionUpdate);
      window.removeEventListener("keeptabs:push-open", handlePushOpen);
      window.removeEventListener("keeptabs:foreground-push", handleForegroundPush);
      teardownChannel();
      subscription.unsubscribe();
    };
  }, []);

  if (!isSupabaseConfigured) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
        <div className="w-full max-w-lg p-6 sm:p-8 rounded-2xl border border-primary/30 bg-card/90 shadow-2xl space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
              <KeyRound className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-foreground">
                Supabase Configuration Required
              </h1>
              <p className="text-xs text-muted-foreground">
                KeepTabs needs your Supabase backend to authenticate and store data
              </p>
            </div>
          </div>

          <div className="space-y-3 text-sm text-muted-foreground">
            <p>
              Please create a <code className="text-foreground bg-muted px-1.5 py-0.5 rounded font-mono text-xs">.env</code> file in the project root with your Supabase credentials:
            </p>
            <div className="bg-background/80 border border-border p-4 rounded-xl font-mono text-xs text-primary select-all overflow-x-auto space-y-1">
              <div>VITE_SUPABASE_URL=https://your-project.supabase.co</div>
              <div>VITE_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key</div>
            </div>
            <p className="text-xs">
              After creating or updating <code className="text-foreground bg-muted px-1.5 py-0.5 rounded font-mono">.env</code>, restart the Vite dev server and refresh the app.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <Outlet />
      <Toaster position="top-center" richColors theme="dark" />
    </div>
  );
}
