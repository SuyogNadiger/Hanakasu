import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hasUnresolvedDataConflict,
  serializeSyncData,
} from "./syncConflict.js";

test("offline and cloud edits to the same snapshot require an explicit choice", () => {
  const baseline = { lastUpdated: 10, transactions: [{ id: "tx_1", amount: 10 }] };
  const local = { lastUpdated: 20, transactions: [{ id: "tx_1", amount: 20 }] };
  const remote = { lastUpdated: 30, transactions: [{ id: "tx_1", amount: 30 }] };

  assert.equal(
    hasUnresolvedDataConflict(local, remote, serializeSyncData(baseline)),
    true,
  );
});

test("a clean device can accept cloud changes without a conflict", () => {
  const baseline = { lastUpdated: 10, transactions: [] };
  const remote = { lastUpdated: 20, transactions: [{ id: "tx_1", amount: 30 }] };

  assert.equal(
    hasUnresolvedDataConflict(baseline, remote, serializeSyncData(baseline)),
    false,
  );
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

test("sync comparison ignores object key order but preserves array order", () => {
  const local = {
    lastUpdated: 20,
    settings: { theme: "dark", hideBalances: false },
    transactions: [{ id: "tx_1", amount: 10 }],
  };
  const remote = {
    transactions: [{ amount: 10, id: "tx_1" }],
    settings: { hideBalances: false, theme: "dark" },
    lastUpdated: 20,
  };

  assert.equal(serializeSyncData(local), serializeSyncData(remote));
  assert.equal(hasUnresolvedDataConflict(local, remote, null), false);
  assert.notEqual(
    serializeSyncData({ transactions: ["tx_1", "tx_2"] }),
    serializeSyncData({ transactions: ["tx_2", "tx_1"] }),
  );
});
