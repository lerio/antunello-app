import type { Transaction } from "@/types/database";
import {
  calculateExpectedSplitAmountEur,
  expandSplitTransactionsForMonth,
} from "@/utils/split-transactions";
import { computeTotals } from "@/utils/year-summary";

export type MonthComparison = {
  /** The previous-month days compared, e.g. `Nov 1–14`. */
  window: string;
  /** Current minus previous net balance over the same window; positive is better. */
  delta: number;
};

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function netBalance(
  visible: ReadonlyArray<Transaction>,
  splitSources: Transaction[],
  year: number,
  month: number,
  cutoffDay: number,
): number {
  const { incomeTotal, expenseTotal } = computeTotals(visible);
  if (splitSources.length === 0) return incomeTotal - expenseTotal;

  const lastDay = new Date(year, month, 0).getDate();
  const monthEnd = new Date(year, month - 1, Math.min(cutoffDay, lastDay), 23, 59, 59, 999);
  const allSplit = expandSplitTransactionsForMonth([], splitSources, year, month, monthEnd);
  return incomeTotal - expenseTotal - calculateExpectedSplitAmountEur(allSplit, visible);
}

/**
 * How the month's net balance compares with the previous month's, over the
 * same days. For the current month both sides stop at today's day-of-month, so
 * a month that is half over is not compared against a whole one. Mirrors the
 * iOS app's `computeComparison`.
 *
 * @returns Null for a future month, which has nothing to compare.
 */
export function computeMonthComparison({
  year,
  month,
  transactions,
  previousMonthTransactions,
  splitSources,
  previousSplitSources,
  now = new Date(),
}: {
  year: number;
  month: number;
  transactions: ReadonlyArray<Transaction>;
  previousMonthTransactions: ReadonlyArray<Transaction>;
  splitSources: Transaction[];
  previousSplitSources: Transaction[];
  now?: Date;
}): MonthComparison | null {
  const currentStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const selectedStart = new Date(year, month - 1, 1).getTime();
  if (selectedStart > currentStart) return null;

  const isCurrentMonth = selectedStart === currentStart;
  const cutoffDay = isCurrentMonth ? now.getDate() : new Date(year, month, 0).getDate();
  const previousCutoffDay = isCurrentMonth ? now.getDate() : null;

  const previous = month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };

  const current = transactions.filter((t) => new Date(t.date).getDate() <= cutoffDay);
  const before =
    previousCutoffDay === null
      ? previousMonthTransactions
      : previousMonthTransactions.filter(
          (t) => new Date(t.date).getDate() <= previousCutoffDay,
        );

  const currentBalance = netBalance(current, splitSources, year, month, cutoffDay);
  const previousBalance = netBalance(
    before,
    previousSplitSources,
    previous.year,
    previous.month,
    cutoffDay,
  );

  const day = Math.min(cutoffDay, new Date(previous.year, previous.month, 0).getDate());
  return {
    window: `${MONTH_NAMES[previous.month - 1]} 1–${day}`,
    delta: currentBalance - previousBalance,
  };
}
