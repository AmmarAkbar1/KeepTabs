import { useEffect } from "react";
import { Outlet } from "react-router";
import { supabase, isSupabaseConfigured } from "./lib/supabase";
import { notify } from "./lib/notifications";
import { Toaster } from "@/components/ui/sonner";
import { KeyRound } from "lucide-react";

export default function App() {
  useEffect(() => {
    if (!isSupabaseConfigured) return;

    let channel: any;

    async function setupRealtimeListener() {
      if (channel) {
        supabase.removeChannel(channel);
      }

      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) return;

      const currentUserId = session.user.id;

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
            const newTx = payload.new;
            if (newTx.recipient_id === currentUserId && newTx.creator_id !== currentUserId) {
              notify(
                "New Tab Request",
                `A partner requested \$${parseFloat(newTx.amount).toFixed(2)}: "${newTx.explanation || "No reason"}"`
              );
            }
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
            const updatedTx = payload.new;
            if (updatedTx.payee_id === currentUserId && updatedTx.approval === "true") {
              notify(
                "Tab Approved! 🎉",
                `Your tab for \$${parseFloat(updatedTx.amount).toFixed(2)} was approved.`
              );
            }
          }
        )
        .subscribe();
    }

    setupRealtimeListener();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) {
        setupRealtimeListener();
      } else if (channel) {
        supabase.removeChannel(channel);
      }
    });

    return () => {
      if (channel) supabase.removeChannel(channel);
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
              After creating or updating <code className="text-foreground bg-muted px-1 py-0.5 rounded font-mono">.env</code>, restart the Vite dev server and refresh the app.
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
