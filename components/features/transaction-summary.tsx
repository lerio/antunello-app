import { useState, useMemo, useCallback } from "react";
import { Transaction } from "@/types/database";
import { useCustomCategories } from "@/hooks/useCategories";
import { useYearTransactions } from "@/hooks/useYearTransactions";
import { SummarySkeleton } from "@/components/ui/skeletons";
import { usePrivacyMode } from "@/hooks/usePrivacyMode";
import {
  buildCategoriesData,
  computeTotals,
  createBaseData,
  extendWithCategoryRows,
  filterTransactionsToLastCompleteMonth,
} from "@/utils/year-summary";
import type { MonthComparison } from "@/utils/month-comparison";
import { CategoriesTable, TotalsTable } from "./summary-tables";

type TransactionSummaryProps = {
  readonly transactions: Transaction[];
  readonly isLoading?: boolean;
  readonly currentYear?: number;
  readonly selectedMonth?: number;
  readonly selectedYear?: number;
  readonly expectedSplitAmountEur?: number;
  readonly totalSplitAmountEur?: number;
  readonly monthComparison?: MonthComparison | null;
};

export default function TransactionSummary({
  transactions,
  isLoading = false,
  currentYear,
  selectedMonth,
  selectedYear,
  expectedSplitAmountEur = 0,
  totalSplitAmountEur = 0,
  monthComparison = null,
}: TransactionSummaryProps) {
  useCustomCategories(); // re-render when custom category icons arrive
  // State for collapsible categories in monthly view
  const [isIncomeExpanded, setIsIncomeExpanded] = useState(false);
  const [isExpensesExpanded, setIsExpensesExpanded] = useState(false);
  const [isDetailsExpanded, setIsDetailsExpanded] = useState(false);

  // Privacy mode
  const { privacyMode } = usePrivacyMode();

  // Fetch previous year data for comparison if currentYear is provided
  const previousYear = currentYear ? currentYear - 1 : undefined;
  const { transactions: previousYearTransactions } =
    useYearTransactions(previousYear);
  const comparisonYear = selectedYear ?? currentYear;
  const comparisonMonth = selectedMonth;

  // Determine if viewing the current year — cap at last complete month
  const isCurrentYearView = useMemo(
    () => currentYear !== undefined && currentYear === new Date().getFullYear(),
    [currentYear],
  );
  const lastCompleteMonth = useMemo(
    () =>
      isCurrentYearView ? new Date().getMonth() - 1 : 11, // 0-indexed
    [isCurrentYearView],
  );
  const numberOfMonths = lastCompleteMonth + 1;

  // Filter transactions to last complete month when viewing current year
  const effectiveTransactions = useMemo(
    () => filterTransactionsToLastCompleteMonth(transactions, lastCompleteMonth),
    [transactions, lastCompleteMonth],
  );

  const effectivePrevYearTransactions = useMemo(
    () =>
      filterTransactionsToLastCompleteMonth(
        previousYearTransactions || [],
        lastCompleteMonth,
      ),
    [previousYearTransactions, lastCompleteMonth],
  );

  // Memoize current year totals computation
  const {
    expenseTotal,
    incomeTotal,
    incomeCategoryTotals,
    expenseCategoryTotals,
    hiddenExpenseTotal,
  } = useMemo(
    () => computeTotals(effectiveTransactions),
    [effectiveTransactions],
  );

  // Memoize previous year totals computation
  const {
    expenseTotal: prevYearExpenseTotal,
    incomeTotal: prevYearIncomeTotal,
    incomeCategoryTotals: prevYearIncomeCategoryTotals,
    expenseCategoryTotals: prevYearExpenseCategoryTotals,
    hiddenExpenseTotal: prevYearHiddenExpenseTotal,
  } = useMemo(
    () => computeTotals(effectivePrevYearTransactions),
    [effectivePrevYearTransactions],
  );

  // Memoize balance calculations
  const { balanceTotal, prevYearBalanceTotal } = useMemo(
    () => ({
      balanceTotal: incomeTotal - expenseTotal,
      prevYearBalanceTotal: prevYearIncomeTotal - prevYearExpenseTotal,
    }),
    [incomeTotal, expenseTotal, prevYearIncomeTotal, prevYearExpenseTotal],
  );

  // Memoized toggle handlers
  const handleToggleIncome = useCallback(
    () => setIsIncomeExpanded((prev) => !prev),
    [],
  );
  const handleToggleExpenses = useCallback(
    () => setIsExpensesExpanded((prev) => !prev),
    [],
  );
  const handleToggleDetails = useCallback(
    () => setIsDetailsExpanded((prev) => !prev),
    [],
  );

  // Memoize base data creation (must be before conditional returns)
  const baseData = useMemo(
    () =>
      createBaseData({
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
      }),
    [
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
    ],
  );

  // Memoize totals data with category rows
  const totalsData = useMemo(
    () =>
      currentYear
        ? baseData
        : extendWithCategoryRows(
            baseData,
            isIncomeExpanded,
            isExpensesExpanded,
            incomeCategoryTotals,
            expenseCategoryTotals,
            numberOfMonths,
          ),
    [
      currentYear,
      baseData,
      isIncomeExpanded,
      isExpensesExpanded,
      incomeCategoryTotals,
      expenseCategoryTotals,
      numberOfMonths,
    ],
  );

  // Memoize categories data
  const categoriesData = useMemo(
    () =>
      buildCategoriesData(
        incomeCategoryTotals,
        expenseCategoryTotals,
        prevYearIncomeCategoryTotals,
        prevYearExpenseCategoryTotals,
        currentYear,
        previousYear,
        numberOfMonths,
      ),
    [
      incomeCategoryTotals,
      expenseCategoryTotals,
      prevYearIncomeCategoryTotals,
      prevYearExpenseCategoryTotals,
      currentYear,
      previousYear,
      numberOfMonths,
    ],
  );

  // Memoize hasData check
  const hasData = useMemo(
    () =>
      Object.keys(incomeCategoryTotals).length > 0 ||
      Object.keys(expenseCategoryTotals).length > 0,
    [incomeCategoryTotals, expenseCategoryTotals],
  );

  // Loading state (after all hooks)
  if (isLoading) {
    // Year view shows both totals and category breakdown
    if (currentYear !== undefined) {
      return <SummarySkeleton yearView={true} />;
    }
    // Monthly view shows collapsed summary
    return <SummarySkeleton collapsed={true} />;
  }

  const shouldShowTotals = currentYear === undefined || hasData;

  const monthViewNow = new Date();
  const isCurrentMonthView =
    currentYear === undefined &&
    comparisonYear === monthViewNow.getFullYear() &&
    comparisonMonth === monthViewNow.getMonth() + 1;
  const periodLabel =
    currentYear === undefined
      ? isCurrentMonthView
        ? "Net · This month"
        : `Net · ${new Date(
            comparisonYear ?? monthViewNow.getFullYear(),
            (comparisonMonth ?? monthViewNow.getMonth() + 1) - 1,
            1,
          ).toLocaleDateString("en-GB", { month: "long" })}`
      : undefined;

  return (
    <div className="space-y-4 sm:space-y-6">
      {shouldShowTotals && (
        <TotalsTable
          totalsData={totalsData}
          currentYear={currentYear}
          previousYear={previousYear}
          expectedSplitAmountEur={expectedSplitAmountEur}
          totalSplitAmountEur={totalSplitAmountEur}
          isIncomeExpanded={isIncomeExpanded}
          isExpensesExpanded={isExpensesExpanded}
          onToggleIncome={handleToggleIncome}
          onToggleExpenses={handleToggleExpenses}
          isDetailsExpanded={isDetailsExpanded}
          onToggleDetails={handleToggleDetails}
          privacyMode={privacyMode}
          isCurrentYearView={isCurrentYearView}
          lastCompleteMonth={lastCompleteMonth}
          isCurrentMonthView={isCurrentMonthView}
          periodLabel={periodLabel}
          monthComparison={monthComparison}
        />
      )}

      <CategoriesTable
        categoriesData={categoriesData}
        currentYear={currentYear}
        previousYear={previousYear}
        privacyMode={privacyMode}
      />

      {!hasData && currentYear !== undefined && (
        <div className="bg-white dark:bg-gray-800 text-card-foreground rounded-2xl border shadow-sm p-4 sm:p-6">
          <div className="text-center py-8 text-muted-foreground">
            No transactions this year
          </div>
        </div>
      )}
    </div>
  );
}
