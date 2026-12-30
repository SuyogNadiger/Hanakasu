function roundAmount(value) {
  return Number((Number(value) || 0).toFixed(2));
}

function contributionAmount(transaction, type, linkKey, entityId) {
  return transaction?.type === type && transaction[linkKey] === entityId
    ? Number(transaction.amount) || 0
    : 0;
}

export function hasManualCurrentValue(investment) {
  if (typeof investment.currentValueManuallyUpdated === "boolean") {
    return investment.currentValueManuallyUpdated;
  }
  const currentValue = Number(investment.currentValue);
  return (
    currentValue > 0 &&
    currentValue !== Number(investment.investedAmount)
  );
}

export function linkLegacyContributionTransactions(data) {
  const goals = data.goals || [];
  const investments = data.investments || [];
  const autopayRules = data.autopayRules || [];
  let changed = false;
  const transactions = (data.transactions || []).map((transaction) => {
    if (transaction.type === "goal_contrib" && !transaction.goalId) {
      const goalName = /^Goal:\s*(.+)$/i.exec(transaction.description || "")?.[1]?.trim();
      const matchingGoals = goals.filter((goal) => goal.name === goalName);
      if (matchingGoals.length === 1) {
        changed = true;
        return { ...transaction, goalId: matchingGoals[0].id };
      }
    }

    if (
      transaction.type === "investment_contrib" &&
      !transaction.linkedInvestmentId
    ) {
      const title = String(transaction.description || "")
        .replace(/^(?:Auto-Debit|Scheduled ledger entry):\s*/i, "")
        .trim();
      const linkedIds = new Set(
        autopayRules
          .filter(
            (rule) =>
              rule.category === "SIP" &&
              rule.title === title &&
              rule.linkedInvestmentId,
          )
          .map((rule) => rule.linkedInvestmentId),
      );
      if (
        linkedIds.size === 1 &&
        investments.some((investment) => investment.id === [...linkedIds][0])
      ) {
        changed = true;
        return { ...transaction, linkedInvestmentId: [...linkedIds][0] };
      }
    }

    return transaction;
  });

  return changed ? { ...data, transactions } : data;
}

export function applyLinkedContributionChange(data, previousTransaction, nextTransaction) {
  const goalIds = new Set(
    [previousTransaction, nextTransaction]
      .filter((transaction) => transaction?.goalId)
      .map((transaction) => transaction.goalId),
  );
  const investmentIds = new Set(
    [previousTransaction, nextTransaction]
      .filter((transaction) => transaction?.linkedInvestmentId)
      .map((transaction) => transaction.linkedInvestmentId),
  );

  if (goalIds.size === 0 && investmentIds.size === 0) return data;

  return {
    ...data,
    goals: (data.goals || []).map((goal) => {
      if (!goalIds.has(goal.id)) return goal;
      const previousAmount = contributionAmount(
        previousTransaction,
        "goal_contrib",
        "goalId",
        goal.id,
      );
      const nextAmount = contributionAmount(
        nextTransaction,
        "goal_contrib",
        "goalId",
        goal.id,
      );
      if (previousAmount === nextAmount) return goal;
      return {
        ...goal,
        savedAmount: Math.max(
          0,
          roundAmount(Number(goal.savedAmount) + nextAmount - previousAmount),
        ),
      };
    }),
    investments: (data.investments || []).map((investment) => {
      if (!investmentIds.has(investment.id)) return investment;
      const previousAmount = contributionAmount(
        previousTransaction,
        "investment_contrib",
        "linkedInvestmentId",
        investment.id,
      );
      const nextAmount = contributionAmount(
        nextTransaction,
        "investment_contrib",
        "linkedInvestmentId",
        investment.id,
      );
      const delta = nextAmount - previousAmount;
      if (delta === 0) return investment;
      const investedAmount = Math.max(
        0,
        roundAmount(Number(investment.investedAmount) + delta),
      );
      const currentValueManuallyUpdated = hasManualCurrentValue(investment);
      const updatedInvestment = {
        ...investment,
        investedAmount,
        currentValueManuallyUpdated,
        currentValue: currentValueManuallyUpdated
          ? Math.max(
              0,
              roundAmount(Number(investment.currentValue) + delta),
            )
          : investedAmount,
      };
      return updatedInvestment;
    }),
  };
}
