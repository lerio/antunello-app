import React from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import { PrivacyBlur } from "@/components/ui/privacy-blur";
import {
  getDifferenceColorClass,
  getCategoryNameClass,
  getTotalAmountClass,
  getMonthlyAmountClass,
} from "@/utils/styling-utils";
import { formatCurrency } from "@/utils/currency";
import {
  formatMonthRange,
  type CategoryData,
  type TotalsItem,
} from "@/utils/year-summary";
import type { MonthComparison } from "@/utils/month-comparison";

function formatAmount(amount: number) {
  return formatCurrency(amount, "EUR");
}

function formatDifference(
  difference: number,
  isIncome: boolean = false,
  privacyMode: boolean = false,
) {
  const sign = difference > 0 ? "+" : "-";
  const colorClass = getDifferenceColorClass(difference, isIncome);
  return (
    <span className={`${colorClass} text-sm sm:text-sm`}>
      <PrivacyBlur blur={privacyMode}>
        {sign}
        {formatAmount(Math.abs(difference))}
      </PrivacyBlur>
    </span>
  );
}

function renderComparisonCell(
  item: TotalsItem,
  privacyMode: boolean = false,
): React.ReactNode {
  if (item.isHiddenExpense)
    return <span className="text-muted-foreground text-sm sm:text-sm">-</span>;
  if (item.difference === null)
    return <span className="text-muted-foreground text-sm sm:text-sm">-</span>;
  return formatDifference(
    item.difference,
    !!(item.isIncome || item.isBalance),
    privacyMode,
  );
}

type TotalsTableProps = {
  readonly totalsData: TotalsItem[];
  readonly currentYear?: number;
  readonly previousYear?: number;
  readonly expectedSplitAmountEur?: number;
  readonly totalSplitAmountEur?: number;
  readonly isIncomeExpanded: boolean;
  readonly isExpensesExpanded: boolean;
  readonly onToggleIncome: () => void;
  readonly onToggleExpenses: () => void;
  readonly isDetailsExpanded: boolean;
  readonly onToggleDetails: () => void;
  readonly privacyMode: boolean;
  readonly isCurrentYearView: boolean;
  readonly lastCompleteMonth: number;
  readonly isCurrentMonthView?: boolean;
  readonly periodLabel?: string;
  readonly monthComparison?: MonthComparison | null;
};

export function TotalsTable({
  totalsData,
  currentYear,
  previousYear,
  expectedSplitAmountEur = 0,
  totalSplitAmountEur = 0,
  isIncomeExpanded,
  isExpensesExpanded,
  onToggleIncome,
  onToggleExpenses,
  isDetailsExpanded,
  onToggleDetails,
  privacyMode,
  isCurrentYearView,
  lastCompleteMonth,
  isCurrentMonthView = false,
  periodLabel,
  monthComparison = null,
}: TotalsTableProps) {
  // The monthly summary is the redesigned card; the yearly one is deferred.
  const isMonthly = currentYear === undefined;
  // Find the balance item to determine if it's gains or losses
  const balanceItem = totalsData.find((item) => item.isBalance);
  const balanceTotal = balanceItem?.total || 0;
  const title = periodLabel ?? "Net";
  // The colour carries the sign; the figure itself is always the magnitude.
  const signedBalance = formatAmount(Math.abs(balanceTotal));
  const balanceClass =
    balanceTotal < 0
      ? "text-negative"
      : balanceTotal > 0
        ? "text-positive"
        : "text-muted-foreground";
  // A month in progress always looks like a loss before payday, so say which
  // figure this is rather than letting the header imply a finished month.
  const subtitle = isCurrentYearView && lastCompleteMonth >= 0
    ? formatMonthRange(lastCompleteMonth)
    : isCurrentMonthView && !periodLabel
      ? "so far this month"
      : null;

  // Filter data - when collapsed, show nothing (title shows the balance); when expanded, show all except balance
  const filteredData = isDetailsExpanded
    ? totalsData.filter((item) => !item.isBalance)
    : [];

  return (
    <div className="bg-white dark:bg-gray-800 text-card-foreground rounded-2xl border shadow-sm p-4 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="m-0 truncate text-lg font-semibold">{title}</h3>
          {subtitle && (
            <span className="block text-xs text-muted-foreground">
              {subtitle}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onToggleDetails}
          aria-expanded={isDetailsExpanded}
          aria-label={isDetailsExpanded ? "Hide details" : "Show details"}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors hover:bg-accent hover:text-accent-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {isDetailsExpanded ? (
            <ChevronUp className="h-4 w-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="h-4 w-4 text-muted-foreground" />
          )}
        </button>
      </div>

      <div className="mt-1">
        <span className={`text-3xl font-semibold tabular-nums ${balanceClass}`}>
          <PrivacyBlur blur={privacyMode}>{signedBalance}</PrivacyBlur>
        </span>
      </div>

      {totalSplitAmountEur > 0 && (
        <div className="mt-2 space-y-0.5 text-xs text-muted-foreground">
          <div className="flex items-baseline justify-between gap-3">
            <span>Split transactions Total</span>
            <span className="text-sm font-medium text-foreground">
              <PrivacyBlur blur={privacyMode}>
                {formatAmount(Math.abs(totalSplitAmountEur))}
              </PrivacyBlur>
            </span>
          </div>
          {expectedSplitAmountEur > 0 && (
            <div className="flex items-baseline justify-between gap-3">
              <span>Remaining</span>
              <span className="text-sm font-medium text-foreground">
                <PrivacyBlur blur={privacyMode}>
                  {formatAmount(Math.abs(expectedSplitAmountEur))}
                </PrivacyBlur>
              </span>
            </div>
          )}
        </div>
      )}
      <div className="mt-2 sm:mt-3 overflow-hidden">
        <table className="w-full">
          {currentYear !== undefined && isDetailsExpanded && (
            <thead>
              <tr className="border-b border-border">
                <th className="text-left py-2 sm:py-3 px-1 sm:px-2 font-medium text-muted-foreground text-sm"></th>
                <th className="text-right py-2 sm:py-3 px-1 sm:px-2 font-medium text-muted-foreground text-sm">
                  Total
                </th>
                <th className="text-right py-2 sm:py-3 px-1 sm:px-2 font-medium text-muted-foreground text-sm">
                  Monthly
                </th>
                {previousYear !== undefined && (
                  <th className="text-right py-2 sm:py-3 px-1 sm:px-2 font-medium text-muted-foreground text-sm">
                    vs {previousYear}
                  </th>
                )}
              </tr>
            </thead>
          )}
          <tbody>
            {filteredData.map((item) => {
              const isHiddenExpense = item.isHiddenExpense;
              const isSubCategory = item.isSubCategory;
              const isCollapsible = item.isCollapsible;
              let isExpanded = false;
              if (item.isIncome) {
                isExpanded = isIncomeExpanded;
              } else if (item.isExpense) {
                isExpanded = isExpensesExpanded;
              }

              const handleToggleExpand = () => {
                if (item.isIncome) onToggleIncome();
                else if (item.isExpense) onToggleExpenses();
              };

              const isIncomeRow = !!(item.isIncome || item.type === "income");
              const isExpenseRow = !!(item.isExpense || item.type === "expense");
              const labelClass = isMonthly
                ? isHiddenExpense
                  ? "text-muted-foreground"
                  : isSubCategory
                    ? "font-normal text-foreground"
                    : "font-medium text-foreground"
                : getCategoryNameClass(
                    !!isSubCategory,
                    !!isHiddenExpense,
                    item.isBalance || false,
                    item.isIncome || false,
                    item.total,
                  );
              const amountClass = isMonthly
                ? isIncomeRow
                  ? "text-positive"
                  : isExpenseRow
                    ? "text-negative"
                    : "text-muted-foreground"
                : getTotalAmountClass(
                    !!isSubCategory,
                    item.type || "",
                    !!isHiddenExpense,
                    item.isBalance || false,
                    item.isIncome || false,
                    item.total,
                  );

              return (
                <tr key={`${item.category}`}>
                  <td className="py-2 sm:py-3 px-1 sm:px-2">
                    <div className="flex items-center">
                      {isCollapsible && (
                        <button
                          onClick={handleToggleExpand}
                          aria-label={`${isExpanded ? "Collapse" : "Expand"} ${item.category}`}
                          className="mr-2 flex h-6 w-6 items-center justify-center rounded transition-colors hover:bg-accent hover:text-accent-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {isExpanded ? (
                            <ChevronUp
                              size={16}
                              className="text-muted-foreground"
                            />
                          ) : (
                            <ChevronDown
                              size={16}
                              className="text-muted-foreground"
                            />
                          )}
                        </button>
                      )}
                      {isSubCategory && item.icon && (
                        <span className="mr-2 flex h-6 w-6 items-center justify-center">
                          <item.icon
                            size={16}
                            className="text-muted-foreground"
                          />
                        </span>
                      )}
                      <span className={labelClass}>{item.category}</span>
                    </div>
                  </td>
                  <td className="py-2 sm:py-3 px-1 sm:px-2 text-right">
                    <span className={amountClass}>
                      <PrivacyBlur blur={privacyMode}>
                        {formatAmount(Math.abs(item.total))}
                      </PrivacyBlur>
                    </span>
                  </td>
                  {currentYear !== undefined && (
                    <td className="py-2 sm:py-3 px-1 sm:px-2 text-right">
                      {isHiddenExpense ? (
                        <span className="text-muted-foreground text-sm sm:text-sm">
                          -
                        </span>
                      ) : (
                        <span
                          className={getMonthlyAmountClass(
                            item.isBalance || false,
                            item.monthlyAverage,
                          )}
                        >
                          <PrivacyBlur blur={privacyMode}>
                            {formatAmount(Math.abs(item.monthlyAverage || 0))}
                          </PrivacyBlur>
                        </span>
                      )}
                    </td>
                  )}
                  {currentYear !== undefined && previousYear !== undefined && (
                    <td className="py-2 sm:py-3 px-1 sm:px-2 text-right">
                      {renderComparisonCell(item, privacyMode)}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
        {isMonthly && isDetailsExpanded && monthComparison && (
          <div className="flex items-center justify-between gap-2 px-1 py-2 sm:px-2 sm:py-3">
            <span className="text-xs text-muted-foreground">
              {`Net vs ${monthComparison.window}`}
            </span>
            <span
              className={`text-sm font-medium tabular-nums ${
                monthComparison.delta > 0
                  ? "text-positive"
                  : monthComparison.delta < 0
                    ? "text-negative"
                    : "text-muted-foreground"
              }`}
            >
              <PrivacyBlur blur={privacyMode}>
                {`${
                  monthComparison.delta > 0 ? "▲" : monthComparison.delta < 0 ? "▼" : "–"
                } ${formatAmount(Math.abs(monthComparison.delta))}`}
              </PrivacyBlur>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

type CategoriesTableProps = {
  readonly categoriesData: CategoryData[];
  readonly currentYear?: number;
  readonly previousYear?: number;
  readonly privacyMode: boolean;
};

export function CategoriesTable({
  categoriesData,
  currentYear,
  previousYear,
  privacyMode,
}: CategoriesTableProps) {
  if (currentYear === undefined || categoriesData.length === 0) return null;
  return (
    <div className="bg-white dark:bg-gray-800 text-card-foreground rounded-2xl border shadow-sm p-4 sm:p-6">
      <h3 className="text-lg font-semibold mb-3">
        Category Breakdown (€)
      </h3>
      <div className="overflow-hidden">
        <table className="w-full">
          <thead>
            <tr className="border-b border-border">
              <th className="text-left py-2 sm:py-3 px-1 sm:px-2 font-medium text-muted-foreground text-sm"></th>
              <th className="text-right py-2 sm:py-3 px-1 sm:px-2 font-medium text-muted-foreground text-sm">
                {currentYear ? "Monthly" : "Total"}
              </th>
              {currentYear !== undefined && previousYear !== undefined && (
                <th className="text-right py-2 sm:py-3 px-1 sm:px-2 font-medium text-muted-foreground text-sm">
                  vs {previousYear}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {categoriesData.map((item) => (
              <tr
                key={`${item.type}-${item.category}`}
                className="border-b border-border last:border-b-0"
              >
                <td className="py-2 sm:py-3 px-1 sm:px-2">
                  <div className="flex items-center min-w-0">
                    <item.icon
                      size={14}
                      className="text-muted-foreground mr-1 sm:mr-3 flex-shrink-0 sm:w-5 sm:h-5"
                    />
                    <div
                      className={`relative min-w-0 flex-1 ${
                        currentYear !== undefined && previousYear !== undefined
                          ? "max-w-[140px] sm:max-w-[200px]"
                          : ""
                      }`}
                    >
                      <span
                        className={`font-medium text-sm sm:text-sm block ${
                          currentYear !== undefined &&
                          previousYear !== undefined
                            ? "overflow-hidden whitespace-nowrap"
                            : ""
                        } ${
                          item.type === "income"
                            ? "text-green-600 dark:text-green-400"
                            : "text-red-600 dark:text-red-400"
                        }`}
                        title={item.category}
                        style={
                          currentYear !== undefined &&
                          previousYear !== undefined
                            ? {
                                maskImage:
                                  "linear-gradient(to right, black 0%, black 85%, transparent 100%)",
                                WebkitMaskImage:
                                  "linear-gradient(to right, black 0%, black 85%, transparent 100%)",
                              }
                            : undefined
                        }
                      >
                        {item.category}
                      </span>
                    </div>
                  </div>
                </td>
                <td className="py-2 sm:py-3 px-1 sm:px-2 text-right">
                  <span
                    className={`text-sm sm:text-sm ${
                      item.type === "income" ? "text-green-500" : "text-red-500"
                    }`}
                  >
                    <PrivacyBlur blur={privacyMode}>
                      {formatAmount(
                        Math.abs(
                          currentYear ? item.monthlyAverage : item.total,
                        ),
                      )}
                    </PrivacyBlur>
                  </span>
                </td>
                {currentYear !== undefined && previousYear !== undefined && (
                  <td className="py-2 sm:py-3 px-1 sm:px-2 text-right">
                    {item.difference === null ? (
                      <span className="text-muted-foreground">-</span>
                    ) : (
                      formatDifference(
                        item.difference,
                        item.type === "income",
                        privacyMode,
                      )
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
