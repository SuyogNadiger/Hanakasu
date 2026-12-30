import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyLinkedContributionChange,
  linkLegacyContributionTransactions,
} from "./linkedContributions.js";

test("editing a linked goal contribution adjusts the goal total by the difference", () => {
  const data = {
    goals: [{ id: "goal_trip", savedAmount: 500 }],
    investments: [],
  };
  const updated = applyLinkedContributionChange(
    data,
    { type: "goal_contrib", goalId: "goal_trip", amount: 100 },
    { type: "goal_contrib", goalId: "goal_trip", amount: 60 },
  );

  assert.equal(updated.goals[0].savedAmount, 460);
});

test("deleting and restoring a linked investment contribution reverses and reapplies totals", () => {
  const data = {
    goals: [],
    investments: [{
      id: "inv_index",
      investedAmount: 300,
      currentValue: 350,
    }],
  };
  const transaction = {
    type: "investment_contrib",
    linkedInvestmentId: "inv_index",
    amount: 75,
  };
  const afterDelete = applyLinkedContributionChange(data, transaction, null);
  const afterUndo = applyLinkedContributionChange(afterDelete, null, transaction);

  assert.equal(afterDelete.investments[0].investedAmount, 225);
  assert.equal(afterDelete.investments[0].currentValue, 275);
  assert.equal(afterUndo.investments[0].investedAmount, 300);
  assert.equal(afterUndo.investments[0].currentValue, 350);
});

test("linked contributions keep current value equal to invested amount until manually changed", () => {
  const data = {
    goals: [],
    investments: [{
      id: "inv_index",
      investedAmount: 500,
      currentValue: 0,
    }],
  };
  const transaction = {
    type: "investment_contrib",
    linkedInvestmentId: "inv_index",
    amount: 75,
  };
  const updated = applyLinkedContributionChange(data, null, transaction);

  assert.equal(updated.investments[0].investedAmount, 575);
  assert.equal(updated.investments[0].currentValue, 575);
  assert.equal(updated.investments[0].currentValueManuallyUpdated, false);
});

test("legacy unlinked contributions leave stored aggregate values unchanged", () => {
  const data = {
    goals: [{ id: "goal_trip", savedAmount: 500 }],
    investments: [],
  };
  const updated = applyLinkedContributionChange(
    data,
    { type: "goal_contrib", amount: 100 },
    null,
  );

  assert.equal(updated, data);
});

test("legacy contributions are linked only when their entity is unambiguous", () => {
  const data = {
    goals: [{ id: "goal_trip", name: "Trip", savedAmount: 125 }],
    investments: [{ id: "inv_index", name: "Index fund" }],
    autopayRules: [{
      id: "auto_index",
      title: "Index monthly SIP",
      category: "SIP",
      linkedInvestmentId: "inv_index",
    }],
    transactions: [
      {
        id: "old_goal",
        type: "goal_contrib",
        description: "Goal: Trip",
        amount: 25,
      },
      {
        id: "old_sip",
        type: "investment_contrib",
        description: "Auto-Debit: Index monthly SIP",
        amount: 50,
      },
    ],
  };
  const migrated = linkLegacyContributionTransactions(data);

  assert.equal(migrated.transactions[0].goalId, "goal_trip");
  assert.equal(migrated.transactions[1].linkedInvestmentId, "inv_index");
  assert.equal(data.transactions[0].goalId, undefined);
});
