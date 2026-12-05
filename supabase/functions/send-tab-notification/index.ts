import { createClient } from "npm:@supabase/supabase-js@2";
import {
  resolveTabNotificationEvent,
  formatTabNotification,
  type TransactionRecord,
} from "./event.ts";
import { sendFcmMessage } from "./fcm.ts";

interface WebhookPayload {
  type?: string;
  table?: string;
  record?: TransactionRecord | null;
  old_record?: Partial<TransactionRecord> | null;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function constantTimeEquals(a: string, b: string): boolean {
  const encoder = new TextEncoder();
  const bytesA = encoder.encode(a);
  const bytesB = encoder.encode(b);

  if (bytesA.length !== bytesB.length) {
    return false;
  }

  let diff = 0;
  for (let i = 0; i < bytesA.length; i++) {
    diff |= bytesA[i] ^ bytesB[i];
  }
  return diff === 0;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const expectedSecret = Deno.env.get("WEBHOOK_SECRET");
  if (!expectedSecret) {
    console.error("WEBHOOK_SECRET is not configured");
    return jsonResponse({ error: "Server webhook secret not configured" }, 500);
  }

  const providedSecret = req.headers.get("x-webhook-secret") ?? "";
  if (!providedSecret || !constantTimeEquals(providedSecret, expectedSecret)) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  let payload: WebhookPayload;
  try {
    payload = (await req.json()) as WebhookPayload;
  } catch {
    return jsonResponse({ error: "Invalid JSON payload" }, 400);
  }

  if (
    payload.table !== "transactions" ||
    (payload.type !== "INSERT" && payload.type !== "UPDATE") ||
    !payload.record
  ) {
    return jsonResponse({ skipped: true });
  }

  const event = resolveTabNotificationEvent(
    payload.type,
    payload.record,
    payload.old_record
  );
  if (!event) {
    return jsonResponse({ skipped: true });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const projectId = Deno.env.get("FIREBASE_PROJECT_ID");
  const clientEmail = Deno.env.get("FIREBASE_CLIENT_EMAIL");
  const privateKey = Deno.env.get("FIREBASE_PRIVATE_KEY");

  if (!supabaseUrl || !serviceRoleKey) {
    console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
    return jsonResponse({ error: "Supabase environment not configured" }, 500);
  }

  if (!projectId || !clientEmail || !privateKey) {
    console.error("Missing Firebase credentials in Edge Function secrets");
    return jsonResponse({ error: "Firebase credentials not configured" }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const [profileRes, tokensRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("username")
      .eq("id", event.actorUserId)
      .maybeSingle(),
    supabase
      .from("device_tokens")
      .select("id, token")
      .eq("user_id", event.targetUserId)
      .eq("platform", "android"),
  ]);

  if (tokensRes.error) {
    console.error("Error fetching device_tokens:", tokensRes.error);
    return jsonResponse({ error: "Failed to query device tokens" }, 500);
  }

  const tokens = tokensRes.data ?? [];
  if (tokens.length === 0) {
    return jsonResponse({ sent: 0, reason: "no_device_tokens" });
  }

  const actorName = profileRes.data?.username ?? null;
  const formatted = formatTabNotification(event, actorName);
  const creds = { projectId, clientEmail, privateKey };

  const results = await Promise.allSettled(
    tokens.map(async (row) => {
      const result = await sendFcmMessage(creds, {
        token: row.token,
        title: formatted.title,
        body: formatted.body,
        tag: event.dedupeKey,
        data: {
          type: String(event.type),
          transactionId: String(event.transactionId),
          partnerId: String(event.partnerId),
          partnerName: String(actorName ?? ""),
        },
      });
      return { id: row.id as string, result };
    })
  );

  let sent = 0;
  let failed = 0;
  const invalidTokenIds: string[] = [];

  for (const settled of results) {
    if (settled.status === "rejected") {
      failed++;
      console.error("FCM request threw:", settled.reason);
      continue;
    }

    const { id, result } = settled.value;
    if (result.ok) {
      sent++;
    } else {
      failed++;
      console.error(`FCM error (${result.status}):`, result.error);
      if (result.invalidToken) {
        invalidTokenIds.push(id);
      }
    }
  }

  let pruned = 0;
  if (invalidTokenIds.length > 0) {
    const { error: deleteError } = await supabase
      .from("device_tokens")
      .delete()
      .in("id", invalidTokenIds);

    if (deleteError) {
      console.error("Failed to prune stale device tokens:", deleteError);
    } else {
      pruned = invalidTokenIds.length;
    }
  }

  return jsonResponse({ sent, failed, pruned });
});
