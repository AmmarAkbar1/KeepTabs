export interface TransactionRecord {
  id: string;
  payee_id: string;
  recipient_id: string;
  creator_id: string;
  amount: string | number;
  explanation?: string | null;
  approval: string;
}

export type TabNotificationType = "new_request" | "approved" | "declined";

export interface TabNotificationPayload {
  dedupeKey: string;
  type: TabNotificationType;
  transactionId: string;
  targetUserId: string;
  actorUserId: string;
  partnerId: string;
  amount: number;
  formattedAmount: string;
  explanation: string;
  targetOwesActor?: boolean;
}

export interface FormattedNotification {
  title: string;
  body: string;
}

const MAX_EXPLANATION_LENGTH = 80;

function parseAmount(rawAmount: string | number | null | undefined): number {
  const parsed =
    typeof rawAmount === "number" ? rawAmount : parseFloat(String(rawAmount ?? "0"));
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeExplanation(rawExplanation: string | null | undefined): string {
  const trimmed = (rawExplanation ?? "").trim();
  return trimmed || "No reason";
}

function truncateExplanation(explanation: string): string {
  if (explanation.length <= MAX_EXPLANATION_LENGTH) {
    return explanation;
  }
  return `${explanation.slice(0, MAX_EXPLANATION_LENGTH - 1)}…`;
}

/**
 * Resolves a Supabase `transactions` INSERT or UPDATE row into a targeted
 * notification payload, or returns `null` when no notification should fire.
 */
export function resolveTabNotificationEvent(
  eventType: "INSERT" | "UPDATE",
  record: TransactionRecord,
  oldRecord?: Partial<TransactionRecord> | null
): TabNotificationPayload | null {
  if (
    !record ||
    !record.id ||
    !record.payee_id ||
    !record.recipient_id ||
    !record.creator_id
  ) {
    return null;
  }

  if (record.payee_id === record.recipient_id) {
    return null;
  }

  if (
    record.creator_id !== record.payee_id &&
    record.creator_id !== record.recipient_id
  ) {
    return null;
  }

  const otherPartyId =
    record.creator_id === record.payee_id ? record.recipient_id : record.payee_id;
  const amount = parseAmount(record.amount);
  const formattedAmount = `$${amount.toFixed(2)}`;
  const explanation = normalizeExplanation(record.explanation);

  if (eventType === "INSERT") {
    if (record.approval !== "false") {
      return null;
    }

    return {
      dedupeKey: `${record.id}:new_request`,
      type: "new_request",
      transactionId: record.id,
      targetUserId: otherPartyId,
      actorUserId: record.creator_id,
      partnerId: record.creator_id,
      amount,
      formattedAmount,
      explanation,
      targetOwesActor: record.recipient_id === otherPartyId,
    };
  }

  if (eventType === "UPDATE") {
    if (
      oldRecord?.approval !== undefined &&
      (oldRecord.approval === record.approval || oldRecord.approval !== "false")
    ) {
      return null;
    }

    let type: TabNotificationType | null = null;
    if (record.approval === "true") {
      type = "approved";
    } else if (record.approval === "declined") {
      type = "declined";
    }

    if (!type) {
      return null;
    }

    return {
      dedupeKey: `${record.id}:${type}`,
      type,
      transactionId: record.id,
      targetUserId: record.creator_id,
      actorUserId: otherPartyId,
      partnerId: otherPartyId,
      amount,
      formattedAmount,
      explanation,
    };
  }

  return null;
}

/**
 * Formats a resolved tab notification event into user-facing title and body text.
 */
export function formatTabNotification(
  event: TabNotificationPayload,
  actorName?: string | null
): FormattedNotification {
  const trimmedActor = actorName?.trim() || "";
  const name = trimmedActor || "A partner";
  const shortExplanation = truncateExplanation(event.explanation);

  if (event.type === "new_request") {
    const title = trimmedActor
      ? `New Tab Request from ${name}`
      : "New Tab Request";
    const direction = event.targetOwesActor ? "you owe" : "they owe you";
    return {
      title,
      body: `${name} says ${direction} ${event.formattedAmount}: "${shortExplanation}"`,
    };
  }

  if (event.type === "approved") {
    return {
      title: "Tab Approved",
      body: `${name} approved your ${event.formattedAmount} tab: "${shortExplanation}"`,
    };
  }

  return {
    title: "Tab Declined",
    body: `${name} declined your ${event.formattedAmount} tab: "${shortExplanation}"`,
  };
}

/**
 * Counts incoming pending tab requests waiting on `currentUserId`, grouped by partner ID.
 */
export function countPendingRequestsByPartner(
  transactions: Pick<
    TransactionRecord,
    "payee_id" | "recipient_id" | "creator_id" | "approval"
  >[],
  currentUserId: string
): Record<string, number> {
  const counts: Record<string, number> = {};
  if (!currentUserId) {
    return counts;
  }

  for (const tx of transactions) {
    if (
      tx.approval !== "false" ||
      !tx.payee_id ||
      !tx.recipient_id ||
      !tx.creator_id ||
      tx.payee_id === tx.recipient_id ||
      tx.creator_id === currentUserId
    ) {
      continue;
    }

    const involvesCurrentUser =
      tx.payee_id === currentUserId || tx.recipient_id === currentUserId;
    const creatorIsParticipant =
      tx.creator_id === tx.payee_id || tx.creator_id === tx.recipient_id;

    if (!involvesCurrentUser || !creatorIsParticipant) {
      continue;
    }

    counts[tx.creator_id] = (counts[tx.creator_id] || 0) + 1;
  }

  return counts;
}

/**
 * Bounded TTL cache to prevent duplicate notification delivery across transports.
 */
export class NotificationDeduplicator {
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly seen = new Map<string, number>();

  constructor(ttlMs = 60_000, maxEntries = 200) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
  }

  shouldProcess(key: string, now = Date.now()): boolean {
    for (const [existingKey, timestamp] of this.seen) {
      if (now - timestamp >= this.ttlMs) {
        this.seen.delete(existingKey);
      }
    }

    if (this.seen.has(key)) {
      return false;
    }

    while (this.seen.size >= this.maxEntries) {
      const oldestKey = this.seen.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.seen.delete(oldestKey);
    }

    this.seen.set(key, now);
    return true;
  }
}
