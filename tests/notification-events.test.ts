import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveTabNotificationEvent,
  formatTabNotification,
  countPendingRequestsByPartner,
  NotificationDeduplicator,
  type TransactionRecord,
} from "../src/lib/notification-events";
import {
  resolveTabNotificationEvent as resolveEdgeEvent,
  formatTabNotification as formatEdgeNotification,
} from "../supabase/functions/send-tab-notification/event";

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const USER_C = "33333333-3333-3333-3333-333333333333";

test("resolveTabNotificationEvent handles 'They Owe Me' INSERT", () => {
  const tx: TransactionRecord = {
    id: "tx-1",
    payee_id: USER_A,
    recipient_id: USER_B,
    creator_id: USER_A,
    amount: "12.5",
    explanation: "Coffee",
    approval: "false",
  };

  const event = resolveTabNotificationEvent("INSERT", tx);
  assert.deepEqual(event, {
    dedupeKey: "tx-1:new_request",
    type: "new_request",
    transactionId: "tx-1",
    targetUserId: USER_B,
    actorUserId: USER_A,
    partnerId: USER_A,
    amount: 12.5,
    formattedAmount: "$12.50",
    explanation: "Coffee",
    targetOwesActor: true,
  });
});

test("resolveTabNotificationEvent handles 'I Owe Them' INSERT", () => {
  const tx: TransactionRecord = {
    id: "tx-2",
    payee_id: USER_B,
    recipient_id: USER_A,
    creator_id: USER_A,
    amount: "25.00",
    explanation: "  Dinner split  ",
    approval: "false",
  };

  const event = resolveTabNotificationEvent("INSERT", tx);
  assert.deepEqual(event, {
    dedupeKey: "tx-2:new_request",
    type: "new_request",
    transactionId: "tx-2",
    targetUserId: USER_B,
    actorUserId: USER_A,
    partnerId: USER_A,
    amount: 25,
    formattedAmount: "$25.00",
    explanation: "Dinner split",
    targetOwesActor: false,
  });
});

test("resolveTabNotificationEvent ignores already-approved INSERT and malformed transactions", () => {
  assert.equal(
    resolveTabNotificationEvent("INSERT", {
      id: "tx-3",
      payee_id: USER_A,
      recipient_id: USER_B,
      creator_id: USER_A,
      amount: "10",
      explanation: "Auto",
      approval: "true",
    }),
    null
  );

  // Self-transaction guard
  assert.equal(
    resolveTabNotificationEvent("INSERT", {
      id: "tx-4",
      payee_id: USER_A,
      recipient_id: USER_A,
      creator_id: USER_A,
      amount: "10",
      explanation: "Self",
      approval: "false",
    }),
    null
  );

  // Creator not one of payee/recipient
  assert.equal(
    resolveTabNotificationEvent("INSERT", {
      id: "tx-5",
      payee_id: USER_A,
      recipient_id: USER_B,
      creator_id: USER_C,
      amount: "10",
      explanation: "Third party",
      approval: "false",
    }),
    null
  );

  // Missing required ID
  assert.equal(
    resolveTabNotificationEvent("INSERT", {
      id: "",
      payee_id: USER_A,
      recipient_id: USER_B,
      creator_id: USER_A,
      amount: "10",
      explanation: "No ID",
      approval: "false",
    }),
    null
  );
});

test("resolveTabNotificationEvent handles approved and declined UPDATE transitions", () => {
  const base: TransactionRecord = {
    id: "tx-6",
    payee_id: USER_A,
    recipient_id: USER_B,
    creator_id: USER_A,
    amount: 19.99,
    explanation: "",
    approval: "true",
  };

  // Transition from pending ("false") -> "true"
  assert.deepEqual(
    resolveTabNotificationEvent("UPDATE", base, { approval: "false" }),
    {
      dedupeKey: "tx-6:approved",
      type: "approved",
      transactionId: "tx-6",
      targetUserId: USER_A,
      actorUserId: USER_B,
      partnerId: USER_B,
      amount: 19.99,
      formattedAmount: "$19.99",
      explanation: "No reason",
    }
  );

  // Transition from pending ("false") -> "declined" when creator is recipient ("I Owe Them")
  const declinedTx: TransactionRecord = {
    id: "tx-7",
    payee_id: USER_B,
    recipient_id: USER_A,
    creator_id: USER_A,
    amount: "42",
    explanation: "Concert ticket",
    approval: "declined",
  };

  assert.deepEqual(
    resolveTabNotificationEvent("UPDATE", declinedTx, { approval: "false" }),
    {
      dedupeKey: "tx-7:declined",
      type: "declined",
      transactionId: "tx-7",
      targetUserId: USER_A,
      actorUserId: USER_B,
      partnerId: USER_B,
      amount: 42,
      formattedAmount: "$42.00",
      explanation: "Concert ticket",
    }
  );

  // Without oldRecord (Supabase Realtime default without FULL replica identity)
  assert.deepEqual(resolveTabNotificationEvent("UPDATE", base), {
    dedupeKey: "tx-6:approved",
    type: "approved",
    transactionId: "tx-6",
    targetUserId: USER_A,
    actorUserId: USER_B,
    partnerId: USER_B,
    amount: 19.99,
    formattedAmount: "$19.99",
    explanation: "No reason",
  });

  // No-op UPDATE or already resolved UPDATE when oldRecord is provided
  assert.equal(
    resolveTabNotificationEvent("UPDATE", base, { approval: "true" }),
    null
  );
  assert.equal(
    resolveTabNotificationEvent("UPDATE", { ...base, approval: "declined" }, { approval: "true" }),
    null
  );
  assert.equal(
    resolveTabNotificationEvent("UPDATE", { ...base, approval: "false" }, { approval: "false" }),
    null
  );
});

test("formatTabNotification formats titles, bodies, fallback actor names, and truncates long explanations", () => {
  const theyOweEvent = resolveTabNotificationEvent("INSERT", {
    id: "tx-fmt-1",
    payee_id: USER_A,
    recipient_id: USER_B,
    creator_id: USER_A,
    amount: "15",
    explanation: "A".repeat(100),
    approval: "false",
  })!;

  const formattedWithActor = formatTabNotification(theyOweEvent, "Alice");
  assert.equal(formattedWithActor.title, "New Tab Request from Alice");
  assert.equal(
    formattedWithActor.body,
    `Alice says you owe $15.00: "${"A".repeat(79)}…"`
  );

  const iOweEvent = resolveTabNotificationEvent("INSERT", {
    id: "tx-fmt-2",
    payee_id: USER_B,
    recipient_id: USER_A,
    creator_id: USER_A,
    amount: "8.5",
    explanation: "Lunch",
    approval: "false",
  })!;

  const formattedFallback = formatTabNotification(iOweEvent, "   ");
  assert.equal(formattedFallback.title, "New Tab Request");
  assert.equal(
    formattedFallback.body,
    'A partner says they owe you $8.50: "Lunch"'
  );

  const approvedEvent = resolveTabNotificationEvent("UPDATE", {
    id: "tx-fmt-3",
    payee_id: USER_A,
    recipient_id: USER_B,
    creator_id: USER_A,
    amount: "30",
    explanation: "Groceries",
    approval: "true",
  })!;
  assert.deepEqual(formatTabNotification(approvedEvent, "Bob"), {
    title: "Tab Approved",
    body: 'Bob approved your $30.00 tab: "Groceries"',
  });

  const declinedEvent = resolveTabNotificationEvent("UPDATE", {
    id: "tx-fmt-4",
    payee_id: USER_A,
    recipient_id: USER_B,
    creator_id: USER_A,
    amount: "30",
    explanation: "Groceries",
    approval: "declined",
  })!;
  assert.deepEqual(formatTabNotification(declinedEvent, "Bob"), {
    title: "Tab Declined",
    body: 'Bob declined your $30.00 tab: "Groceries"',
  });
});

test("countPendingRequestsByPartner counts only pending requests created by partners for current user", () => {
  const counts = countPendingRequestsByPartner(
    [
      // Pending from USER_B (They Owe Me from B -> A)
      { payee_id: USER_B, recipient_id: USER_A, creator_id: USER_B, approval: "false" },
      // Pending from USER_B (I Owe Them from B -> A)
      { payee_id: USER_A, recipient_id: USER_B, creator_id: USER_B, approval: "false" },
      // Pending from USER_C
      { payee_id: USER_C, recipient_id: USER_A, creator_id: USER_C, approval: "false" },
      // Pending created by USER_A (outgoing - should NOT count)
      { payee_id: USER_A, recipient_id: USER_B, creator_id: USER_A, approval: "false" },
      // Already approved / declined - should NOT count
      { payee_id: USER_B, recipient_id: USER_A, creator_id: USER_B, approval: "true" },
      { payee_id: USER_B, recipient_id: USER_A, creator_id: USER_B, approval: "declined" },
      // Unrelated users - should NOT count
      { payee_id: USER_B, recipient_id: USER_C, creator_id: USER_B, approval: "false" },
      // Malformed self row - should NOT count
      { payee_id: USER_A, recipient_id: USER_A, creator_id: USER_B, approval: "false" },
    ],
    USER_A
  );

  assert.deepEqual(counts, {
    [USER_B]: 2,
    [USER_C]: 1,
  });
});

test("NotificationDeduplicator suppresses duplicates within TTL and evicts expired/oldest entries", () => {
  const dedupe = new NotificationDeduplicator(1000, 2);

  assert.equal(dedupe.shouldProcess("tx-1:new_request", 100), true);
  assert.equal(dedupe.shouldProcess("tx-1:new_request", 500), false);
  // Different event type on same transaction is distinct
  assert.equal(dedupe.shouldProcess("tx-1:approved", 500), true);
  // Adding a 3rd distinct entry within TTL evicts the oldest ("tx-1:new_request")
  assert.equal(dedupe.shouldProcess("tx-2:new_request", 600), true);
  assert.equal(dedupe.shouldProcess("tx-1:new_request", 650), true);
  // After TTL expires, same key can be processed again
  assert.equal(dedupe.shouldProcess("tx-1:new_request", 1700), true);
});

test("Edge Function event.ts stays in exact parity with src/lib/notification-events.ts", () => {
  const cases: Array<{
    op: "INSERT" | "UPDATE";
    tx: TransactionRecord;
    oldTx?: Partial<TransactionRecord>;
    actorName?: string | null;
  }> = [
    {
      op: "INSERT",
      tx: {
        id: "p-1",
        payee_id: USER_A,
        recipient_id: USER_B,
        creator_id: USER_A,
        amount: "12.50",
        explanation: "Coffee",
        approval: "false",
      },
      actorName: "Alice",
    },
    {
      op: "INSERT",
      tx: {
        id: "p-2",
        payee_id: USER_B,
        recipient_id: USER_A,
        creator_id: USER_A,
        amount: "33.3",
        explanation: "",
        approval: "false",
      },
      actorName: null,
    },
    {
      op: "UPDATE",
      tx: {
        id: "p-3",
        payee_id: USER_A,
        recipient_id: USER_B,
        creator_id: USER_A,
        amount: "50",
        explanation: "Dinner",
        approval: "true",
      },
      oldTx: { approval: "false" },
      actorName: "Bob",
    },
    {
      op: "UPDATE",
      tx: {
        id: "p-4",
        payee_id: USER_B,
        recipient_id: USER_A,
        creator_id: USER_A,
        amount: "50",
        explanation: "Duplicate",
        approval: "declined",
      },
      oldTx: { approval: "false" },
      actorName: "Bob",
    },
    {
      op: "UPDATE",
      tx: {
        id: "p-5",
        payee_id: USER_A,
        recipient_id: USER_B,
        creator_id: USER_A,
        amount: "50",
        explanation: "No-op",
        approval: "true",
      },
      oldTx: { approval: "true" },
    },
  ];

  for (const c of cases) {
    const appEvent = resolveTabNotificationEvent(c.op, c.tx, c.oldTx);
    const edgeEvent = resolveEdgeEvent(c.op, c.tx, c.oldTx);
    assert.deepEqual(edgeEvent, appEvent);

    if (appEvent && edgeEvent) {
      assert.deepEqual(
        formatEdgeNotification(edgeEvent, c.actorName),
        formatTabNotification(appEvent, c.actorName)
      );
    }
  }
});
