import assert from "node:assert/strict";
import { test } from "node:test";
import { hasUnresolvedDataConflict } from "./syncConflict.js";

test("offline and cloud edits to the same snapshot require an explicit choice", () => {
  const baseline = { lastUpdated: 10, transactions: [{ id: "tx_1", amount: 10 }] };
  const local = { lastUpdated: 20, transactions: [{ id: "tx_1", amount: 20 }] };
  const remote = { lastUpdated: 30, transactions: [{ id: "tx_1", amount: 30 }] };

  assert.equal(hasUnresolvedDataConflict(local, remote, JSON.stringify(baseline)), true);
});

test("a clean device can accept cloud changes without a conflict", () => {
  const baseline = { lastUpdated: 10, transactions: [] };
  const remote = { lastUpdated: 20, transactions: [{ id: "tx_1", amount: 30 }] };

  assert.equal(hasUnresolvedDataConflict(baseline, remote, JSON.stringify(baseline)), false);
});

test("first sync protects a non-empty local copy when it differs from cloud", () => {
  const local = { lastUpdated: 20, transactions: [{ id: "local", amount: 1 }] };
  const remote = { lastUpdated: 10, transactions: [{ id: "cloud", amount: 2 }] };

  assert.equal(hasUnresolvedDataConflict(local, remote, null), true);
  assert.equal(
    hasUnresolvedDataConflict({ ...local, lastUpdated: 0 }, remote, null),
    false,
  );
});
