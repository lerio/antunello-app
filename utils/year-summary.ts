import type { ComponentType } from "react";
import type { LucideProps } from "lucide-react";
import type { Transaction } from "@/types/database";
import { CATEGORY_ICONS } from "@/utils/categories";
import { getTransactionDisplayEurAmount } from "@/utils/split-transactions";

export type CategoryData = {
  type: "income" | "expense";
  category: string;
  icon: ComponentType<LucideProps>;
  total: number;
  monthlyAverage: number;
  difference: number | null;
};

export type SummaryTotals = {
  expenseTotal: number;
  incomeTotal: number;
  incomeCategoryTotals: Record<string, number>;
  expenseCategoryTotals: Record<string, number>;
  hiddenExpenseTotal: number;
};

export type TotalsItem = {
  category: string;
  total: number;
  monthlyAverage?: number;
  difference: number | null;
  isBalance?: boolean;
  isIncome?: boolean;
  isExpense?: boolean;
  isHiddenExpense?: boolean;
  isCollapsible?: boolean;
  isSubCategory?: boolean;
  type?: "income" | "expense";
  icon?: ComponentType<LucideProps>;
};

function getMonthlyAverage(total: number, numberOfMonths: number = 12) {
  return numberOfMonths > 0 ? total / numberOfMonths : total;
}

function getDifferenceFromPrevYear(
  currentTotal: number,
  prevYearTotal: number,
  numberOfMonths: number = 12,
): number {
  const currentMonthlyAvg = getMonthlyAverage(currentTotal, numberOfMonths);
  const prevYearMonthlyAvg = getMonthlyAverage(prevYearTotal, numberOfMonths);
  return currentMonthlyAvg - prevYearMonthlyAvg;
}

export function formatMonthRange(lastCompleteMonth: number): string {
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  return `Jan–${months[lastCompleteMonth]}`;
}

export function filterTransactionsToLastCompleteMonth(
  transactions: ReadonlyArray<Transaction>,
  lastCompleteMonth: number,
): ReadonlyArray<Transaction> {
  if (lastCompleteMonth >= 11) return transactions; // Full year, no filtering needed
  if (lastCompleteMonth < 0) return []; // No complete months in the year yet
  return transactions.filter(
    (t) => new Date(t.date).getMonth() <= lastCompleteMonth,
  );
}

function inc(map: Record<string, number>, key: string, amount: number) {
  map[key] = (map[key] || 0) + amount;
}

/**
 * Totals of a set of transactions: money transfers and rows without a EUR
 * amount are skipped, hidden-from-totals rows only count towards
 * `hiddenExpenseTotal` (expenses only).
 */
export function computeTotals(
  transactions: ReadonlyArray<Transaction>,
): SummaryTotals {
  let expenseTotal = 0;
  let incomeTotal = 0;
  const incomeCategoryTotals: Record<string, number> = {};
  const expenseCategoryTotals: Record<string, number> = {};
  let hiddenExpenseTotal = 0;

  for (const t of transactions) {
    const eur = getTransactionDisplayEurAmount(t);
    if (eur === null || eur === undefined) continue;
    if (t.is_money_transfer) continue;

    if (t.hide_from_totals) {
      if (t.type === "expense") hiddenExpenseTotal += eur;
      continue;
    }

    if (t.type === "expense") {
      expenseTotal += eur;
      inc(expenseCategoryTotals, t.main_category, eur);
    } else {
      incomeTotal += eur;
      inc(incomeCategoryTotals, t.main_category, eur);
    }
  }

  return {
    expenseTotal,
    incomeTotal,
    incomeCategoryTotals,
    expenseCategoryTotals,
    hiddenExpenseTotal,
  };
}

function getDifferenceIfAvailable(
  current: number,
  previous: number,
  currentYear?: number,
  previousYear?: number,
  numberOfMonths: number = 12,
) {
  return currentYear && previousYear
    ? getDifferenceFromPrevYear(current, previous, numberOfMonths)
    : null;
}

/** Category totals as rows, biggest first. */
function sortedCategoryTotals(totals: Record<string, number>) {
  return Object.entries(totals).sort(([, a], [, b]) => b - a);
}

export function buildCategoriesData(
  incomeCategoryTotals: Record<string, number>,
  expenseCategoryTotals: Record<string, number>,
  prevYearIncomeCategoryTotals: Record<string, number>,
  prevYearExpenseCategoryTotals: Record<string, number>,
  currentYear?: number,
  previousYear?: number,
  numberOfMonths: number = 12,
): CategoryData[] {
  const rowsFor = (
    type: CategoryData["type"],
    totals: Record<string, number>,
    prevYearTotals: Record<string, number>,
  ): CategoryData[] =>
    sortedCategoryTotals(totals).map(([category, amount]) => ({
      type,
      category,
      icon: CATEGORY_ICONS[category],
      total: amount,
      monthlyAverage: getMonthlyAverage(amount, numberOfMonths),
      difference:
        currentYear !== undefined && previousYear !== undefined
          ? getDifferenceFromPrevYear(
              amount,
              prevYearTotals[category] || 0,
              numberOfMonths,
            )
          : null,
    }));

  return [
    ...rowsFor("income", incomeCategoryTotals, prevYearIncomeCategoryTotals),
    ...rowsFor("expense", expenseCategoryTotals, prevYearExpenseCategoryTotals),
  ];
}

type BaseDataContext = {
  readonly balanceTotal: number;
  readonly incomeTotal: number;
  readonly expenseTotal: number;
  readonly hiddenExpenseTotal: number;
  readonly prevYearBalanceTotal: number;
  readonly prevYearIncomeTotal: number;
  readonly prevYearExpenseTotal: number;
  readonly prevYearHiddenExpenseTotal: number;
  readonly currentYear?: number;
  readonly previousYear?: number;
  readonly numberOfMonths: number;
};

export function createBaseData(ctx: BaseDataContext): TotalsItem[] {
  const {
    balanceTotal,
    incomeTotal,
    expenseTotal,
    hiddenExpenseTotal,
    prevYearBalanceTotal,
    prevYearIncomeTotal,
    prevYearExpenseTotal,
    prevYearHiddenExpenseTotal,
    currentYear,
    previousYear,
    numberOfMonths,
  } = ctx;

  const base: TotalsItem[] = [
    {
      category: "Net",
      total: balanceTotal,
      monthlyAverage: getMonthlyAverage(balanceTotal, numberOfMonths),
      difference: getDifferenceIfAvailable(
        balanceTotal,
        prevYearBalanceTotal,
        currentYear,
        previousYear,
        numberOfMonths,
      ),
      isBalance: true,
    },
    {
      category: "Income",
      total: incomeTotal,
      monthlyAverage: getMonthlyAverage(incomeTotal, numberOfMonths),
      difference: getDifferenceIfAvailable(
        incomeTotal,
        prevYearIncomeTotal,
        currentYear,
        previousYear,
        numberOfMonths,
      ),
      isIncome: true,
      isCollapsible: !currentYear,
    },
    {
      category: "Expenses",
      total: expenseTotal,
      monthlyAverage: getMonthlyAverage(expenseTotal, numberOfMonths),
      difference: getDifferenceIfAvailable(
        expenseTotal,
        prevYearExpenseTotal,
        currentYear,
        previousYear,
        numberOfMonths,
      ),
      isExpense: true,
      isCollapsible: !currentYear,
    },
  ];

  if (hiddenExpenseTotal > 0) {
    base.push({
      category: "Hidden",
      total: hiddenExpenseTotal,
      monthlyAverage: getMonthlyAverage(hiddenExpenseTotal, numberOfMonths),
      difference: getDifferenceIfAvailable(
        hiddenExpenseTotal,
        prevYearHiddenExpenseTotal,
        currentYear,
        previousYear,
        numberOfMonths,
      ),
      isHiddenExpense: true,
    });
  }

  return base;
}

export function extendWithCategoryRows(
  baseData: TotalsItem[],
  isIncomeExpanded: boolean,
  isExpensesExpanded: boolean,
  incomeCategoryTotals: Record<string, number>,
  expenseCategoryTotals: Record<string, number>,
  numberOfMonths: number = 12,
): TotalsItem[] {
  const subCategoryRows = (
    type: "income" | "expense",
    totals: Record<string, number>,
  ): TotalsItem[] =>
    sortedCategoryTotals(totals).map(([category, amount]) => ({
      category,
      total: amount,
      monthlyAverage: getMonthlyAverage(amount, numberOfMonths),
      difference: null,
      isSubCategory: true,
      type,
      icon: CATEGORY_ICONS[category],
    }));

  const extended: TotalsItem[] = [];

  for (const item of baseData) {
    extended.push(item);

    if (item.isIncome && isIncomeExpanded) {
      extended.push(...subCategoryRows("income", incomeCategoryTotals));
    }

    if (item.isExpense && isExpensesExpanded) {
      extended.push(...subCategoryRows("expense", expenseCategoryTotals));
    }
  }

  return extended;
}
