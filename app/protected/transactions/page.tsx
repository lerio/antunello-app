"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, ArrowUp, Search, RefreshCw } from "lucide-react";
import { useTransactionsOptimized } from "@/hooks/useTransactionsOptimized";
import { useTransactionMutations } from "@/hooks/useTransactionMutations";
import { useAvailableMonths } from "@/hooks/useAvailableMonths";
import { useModalState } from "@/hooks/useModalState";
import { useBackgroundSync } from "@/hooks/useBackgroundSync";
import { usePullToRefresh } from "@/hooks/usePullToRefresh";
import { useFundCategories } from "@/hooks/useFundCategories";
import { usePendingTransactionModal } from "@/hooks/usePendingTransactionModal";
import { useSplitSourcesForYear } from "@/hooks/useSplitSourcesForYear";
import { usePrefetch } from "@/hooks/usePrefetch";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { HorizontalMonthSelector } from "@/components/ui/horizontal-month-selector";
import { FloatingButton } from "@/components/ui/floating-button";
import { TransactionViewTabs } from "@/components/ui/transaction-view-tabs";
import { PullToRefreshIndicator } from "@/components/ui/pull-to-refresh-indicator";
import { Transaction } from "@/types/database";
import { computeMonthComparison } from "@/utils/month-comparison";
import { createClient } from "@/utils/supabase/client";
import { transactionCache } from "@/utils/simple-cache";
import toast from "react-hot-toast";
import { mutate as globalMutate } from "swr";

import TransactionsTable from "@/components/features/transactions-table-optimized";
import TransactionSummary from "@/components/features/transaction-summary";
import { Skeleton } from "@/components/ui/skeleton";
import { Card } from "@/components/ui/card";
import {
  PageContainer,
  PageStack,
  stickyBarClass,
  toolbarIconButtonClass,
} from "@/components/layout/page-container";
import {
  calculateExpectedSplitAmountEur,
  expandSplitTransactionsForMonth,
  getTransactionDisplayAmount,
  getTransactionDisplayEurAmount,
} from "@/utils/split-transactions";
import { createMonthKey } from "@/utils/transaction-fetcher";
import { buildTrBonusRows } from "@/utils/tr-bonuses";
import { isReadOnlyTransaction } from "@/utils/transaction-utils";

import TransactionFormModal from "@/components/features/transaction-form-modal";
import { usePendingTransactions } from "@/hooks/usePendingTransactions";
import { PendingTransactionsButton } from "@/components/features/pending-transactions-button";
import { cn } from "@/lib/utils";
import { useScrollToTop } from "@/hooks/useScrollToTop";
import { useViewOriginalTransaction } from "@/hooks/useViewOriginalTransaction";
import { useBulkFetchTransactions } from "@/hooks/useBulkFetchTransactions";
import { errorMessage } from "@/utils/bank-integrations";

export default function ProtectedPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = createClient();

  const initialDate = useMemo(() => {
    const yearParam = searchParams.get("year");
    const monthParam = searchParams.get("month");

    if (yearParam && monthParam) {
      const year = Number.parseInt(yearParam, 10);
      const month = Number.parseInt(monthParam, 10);
      const date = new Date(year, month - 1);
      return Number.isNaN(date.getTime()) ? new Date() : date;
    }

    return new Date();
  }, [searchParams]);

  const [currentDate, setCurrentDate] = useState(initialDate);

  useEffect(() => {
    setCurrentDate(initialDate);
  }, [initialDate]);

  const { showScrollTop, scrollToTop } = useScrollToTop();

  const {
    showAddModal,
    editingTransaction,
    openAddModal,
    closeAddModal,
    openEditModal,
    closeEditModal,
    hasOpenModal,
    isEditModalOpen,
  } = useModalState();

  const { editModalKey, handleViewOriginal } = useViewOriginalTransaction({
    isEditModalOpen,
    openEditModal,
    closeEditModal,
  });

  // Pending transaction modal state
  const {
    isOpen: isPendingModalOpen,
    currentTransaction,
    nextTransaction,
    closeModal: closePendingModal,
    openModal,
  } = usePendingTransactionModal();

  // Fetch pending transactions
  const { data: pendingTransactions, mutate: mutatePending } =
    usePendingTransactions();
  const fetchTransactions = useBulkFetchTransactions(mutatePending);

  const { transactions, isLoading, error, mutate } = useTransactionsOptimized(
    currentDate.getFullYear(),
    currentDate.getMonth() + 1,
  );
  const selectedYear = currentDate.getFullYear();
  const selectedMonth = currentDate.getMonth() + 1;

  const { prefetchAdjacentMonths } = usePrefetch();

  // Prefetch adjacent months for instant navigation. Lives here (not in
  // useTransactionsOptimized) so other pages sharing that hook — e.g. the
  // budgets page — don't pay the prefetch cost on load.
  useEffect(() => {
    if (!isLoading && !error) {
      prefetchAdjacentMonths(selectedYear, selectedMonth);
    }
  }, [selectedYear, selectedMonth, isLoading, error, prefetchAdjacentMonths]);

  const { data: splitSources = [], mutate: mutateSplitSources } =
    useSplitSourcesForYear(selectedYear);

  const { expectedSplitAmountEur, totalSplitAmountEur } = useMemo(() => {
    if (!splitSources.length) {
      return { expectedSplitAmountEur: 0, totalSplitAmountEur: 0 };
    }

    const monthEnd = new Date(selectedYear, selectedMonth, 0, 23, 59, 59, 999);
    const allSplitForMonth = expandSplitTransactionsForMonth(
      [],
      splitSources,
      selectedYear,
      selectedMonth,
      monthEnd,
    );
    const totalSplitAmountEur = allSplitForMonth.reduce((total, tx) => {
      const eurAmount =
        getTransactionDisplayEurAmount(tx) ??
        (tx.currency === "EUR" ? getTransactionDisplayAmount(tx) : 0);
      return total + Math.abs(eurAmount);
    }, 0);

    return {
      expectedSplitAmountEur: calculateExpectedSplitAmountEur(
        allSplitForMonth,
        transactions,
      ),
      totalSplitAmountEur,
    };
  }, [splitSources, selectedYear, selectedMonth, transactions]);

  const previousMonth =
    selectedMonth === 1
      ? { year: selectedYear - 1, month: 12 }
      : { year: selectedYear, month: selectedMonth - 1 };
  const { transactions: previousMonthTransactions } = useTransactionsOptimized(
    previousMonth.year,
    previousMonth.month,
  );
  const { data: previousSplitSources = [] } = useSplitSourcesForYear(
    previousMonth.year,
  );
  const monthComparison = useMemo(
    () =>
      computeMonthComparison({
        year: selectedYear,
        month: selectedMonth,
        transactions,
        previousMonthTransactions,
        splitSources,
        previousSplitSources,
      }),
    [
      selectedYear,
      selectedMonth,
      transactions,
      previousMonthTransactions,
      splitSources,
      previousSplitSources,
    ],
  );

  const { availableMonths, isLoading: monthsLoading } = useAvailableMonths();

  // Prefetch fund categories to avoid lag when opening the add modal
  // The modal uses this data, and it's heavy to calculate (balances).
  // Also used to name the TR round-up money transfer bonus rows.
  const { fundCategories } = useFundCategories();

  const { addTransaction, addBonusTransactions, updateTransaction, deleteTransaction } =
    useTransactionMutations();

  // Background sync for detecting updates (provider is mounted in the
  // /protected layout; the update banner is rendered there)
  const { recordLocalMutation } = useBackgroundSync();

  // Pull-to-refresh functionality
  const { pullDistance, isRefreshing } = usePullToRefresh({
    onRefresh: async () => {
      // Clear cache before refreshing
      transactionCache.clearRelated(
        currentDate.getFullYear(),
        currentDate.getMonth() + 1,
      );
      // The month fetcher and the summary read split sources from their own
      // cache. Without clearing them, a new split slice reached Home's SQL
      // figures but not the activity list or its split badge.
      transactionCache.deleteByPrefix("split-sources-");
      await Promise.all([mutate(), mutateSplitSources()]);
    },
    disabled: hasOpenModal, // Disable when modals are open
  });

  const handleSearchClick = useCallback(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth() + 1;

    router.push(
      `/protected/search?from_year=${year}&from_month=${month
        .toString()
        .padStart(2, "0")}`,
    );
  }, [router, currentDate]);

  const handleCategoryClick = useCallback(
    (category: string) => {
      router.push(`/protected/category/${encodeURIComponent(category)}`);
    },
    [router],
  );

  const handleSubCategoryClick = useCallback(
    (category: string, subCategory: string) => {
      router.push(
        `/protected/category/${encodeURIComponent(category)}/${encodeURIComponent(subCategory)}`,
      );
    },
    [router],
  );

  const handleAddTransaction = useCallback(() => {
    openAddModal();
  }, [openAddModal]);

  const handleEditTransaction = useCallback(
    (transaction: Transaction) => {
      openEditModal(transaction);
    },
    [openEditModal],
  );

  const handleAddSubmit = useCallback(
    async (data: Omit<Transaction, "id" | "created_at" | "updated_at">) => {
      const toastPromise = addTransaction(data).then(async (result) => {
        await recordLocalMutation();
        return result;
      });

      toast.promise(toastPromise, {
        loading: "Adding transaction...",
        success: () => {
          closeAddModal();
          return "Transaction added successfully!";
        },
        error: (err) => {
          return `Failed to add transaction: ${err.message}`;
        },
      });
    },
    [addTransaction, closeAddModal, recordLocalMutation],
  );

  // Handle pending transaction submit
  const handlePendingSubmit = useCallback(
    async (data: Omit<Transaction, "id" | "created_at" | "updated_at">) => {
      const currentPending = currentTransaction();
      if (!currentPending) return;

      try {
        // Add the transaction
        const persistedCard = await addTransaction(data);

        // Create linked TR bonus transactions (saveback income / round-up
        // money transfer) when the timeline carried the amounts for this
        // card transaction. Applied to new imports only — the pending data
        // is enriched by the Render sync.
        const { rows: bonusRows, warnings } = buildTrBonusRows(
          currentPending,
          persistedCard.id,
          fundCategories,
        );
        for (const warning of warnings) toast(warning);

        if (bonusRows.length > 0) {
          try {
            await addBonusTransactions(bonusRows);
          } catch (bonusError) {
            // Compensate: remove the just-created card row so re-accepting
            // the still-pending transaction does not duplicate it.
            await deleteTransaction(persistedCard).catch((compensationError) =>
              console.error("Bonus compensation failed:", compensationError),
            );
            throw new Error(
              `Transaction added but bonus creation failed: ${errorMessage(bonusError)} — please delete the card transaction and re-accept.`,
            );
          }
        }

        await recordLocalMutation();

        // Mark as processed
        await supabase
          .from("pending_transactions")
          .update({ status: "added" })
          .eq("id", currentPending.id);

        // Refresh pending list
        await mutatePending();

        // Move to next or close
        toast.success("Transaction added!");
        nextTransaction();
      } catch (error) {
        toast.error(`Failed to add transaction: ${errorMessage(error)}`);
      }
    },
    [
      addTransaction,
      addBonusTransactions,
      deleteTransaction,
      fundCategories,
      currentTransaction,
      nextTransaction,
      recordLocalMutation,
      supabase,
      mutatePending,
    ],
  );

  // Handle skip (cancel) pending transaction
  const handleSkipPending = useCallback(async () => {
    const currentPending = currentTransaction();
    if (!currentPending) return;

    try {
      // Mark as processed (skipped)
      await supabase
        .from("pending_transactions")
        .update({ status: "dismissed" })
        .eq("id", currentPending.id);

      await mutatePending();
      toast("Skipped");
      nextTransaction();
    } catch (error) {
      toast.error(`Failed to skip: ${errorMessage(error)}`);
    }
  }, [currentTransaction, nextTransaction, supabase, mutatePending]);

  const handleEditSubmit = useCallback(
    async (data: Omit<Transaction, "id" | "created_at" | "updated_at">) => {
      if (!editingTransaction) return;

      const toastPromise = updateTransaction(
        editingTransaction.id,
        data,
        editingTransaction.date,
      ).then(async (result) => {
        await recordLocalMutation();
        // Clear the simple LRU cache so transactionFetcher hits Supabase
        // instead of returning stale data with old split children.
        const monthKey = createMonthKey(selectedYear, selectedMonth);
        transactionCache.delete(monthKey);
        // Also invalidate the split-sources SWR cache.
        globalMutate(`split-sources-${selectedYear}`, undefined, true);
        // Trigger SWR to re-fetch the month data.
        await mutate();
        return result;
      });

      toast.promise(toastPromise, {
        loading: "Updating transaction...",
        success: () => {
          closeEditModal();
          return "Transaction updated successfully!";
        },
        error: (err) => {
          return `Failed to update transaction: ${err.message}`;
        },
      });
    },
    [
      updateTransaction,
      editingTransaction,
      closeEditModal,
      recordLocalMutation,
      mutate,
      selectedYear,
      selectedMonth,
    ],
  );

  const handleDeleteTransaction = useCallback(
    async (transaction: Transaction) => {
      const toastPromise = deleteTransaction(transaction).then(
        async (result) => {
          await recordLocalMutation();
          return result;
        },
      );

      toast.promise(toastPromise, {
        loading: "Deleting transaction...",
        success: () => {
          closeEditModal();
          return "Transaction deleted successfully!";
        },
        error: (err) => {
          return `Failed to delete transaction: ${err.message}`;
        },
      });
    },
    [deleteTransaction, closeEditModal, recordLocalMutation],
  );

  /* REMOVED: history.pushState manual handling */
  const handleMonthSelect = useCallback(
    (year: number, month: number) => {
      // Optimistic update
      const newDate = new Date(year, month - 1, 1);
      setCurrentDate(newDate);

      const now = new Date();
      // Check if selected month/year is the current month/year
      const isCurrentMonth =
        month === now.getMonth() + 1 && year === now.getFullYear();

      if (isCurrentMonth) {
        router.push("/protected/transactions");
      } else {
        router.push(
          `/protected/transactions?month=${month
            .toString()
            .padStart(2, "0")}&year=${year}`,
        );
      }
    },
    [router],
  );

  return (
    <div>
      <PullToRefreshIndicator
        pullDistance={pullDistance}
        isRefreshing={isRefreshing}
      />

      <PageContainer>
        {/* View Tabs and Actions Row */}
        <div className="flex items-center justify-between">
          <TransactionViewTabs currentView="month" />

          <div className="flex items-center gap-2">
            <button
              className={toolbarIconButtonClass}
              onClick={fetchTransactions}
              aria-label="Fetch transactions"
            >
              <RefreshCw size={20} />
            </button>
            <button
              className={toolbarIconButtonClass}
              onClick={handleSearchClick}
              aria-label="Search transactions"
            >
              <Search size={20} />
            </button>
            <Button
              onClick={handleAddTransaction}
              size="sm"
              className="hidden md:inline-flex"
            >
              <Plus size={16} />
              Add transaction
            </Button>
          </div>
        </div>

        {/* Sticky Horizontal Month Selector */}
        <div className={stickyBarClass}>
          {monthsLoading ? (
            <div className="flex justify-center">
              <Skeleton className="h-12 w-80 rounded-lg" />
            </div>
          ) : (
            <HorizontalMonthSelector
              months={availableMonths}
              selectedMonth={{
                year: currentDate.getFullYear(),
                month: currentDate.getMonth() + 1,
              }}
              onMonthSelect={handleMonthSelect}
            />
          )}
        </div>

        <PageStack className="mt-2">
          {/* Summary above the list, at the list's width, so the page reads top
              to bottom at every screen size. */}
          <div>
            {error ? (
              <Card className="text-sm text-muted-foreground">
                Couldn&apos;t load this month&apos;s summary.
              </Card>
            ) : (
              <TransactionSummary
                transactions={transactions}
                isLoading={isLoading}
                selectedYear={selectedYear}
                selectedMonth={selectedMonth}
                expectedSplitAmountEur={expectedSplitAmountEur}
                totalSplitAmountEur={totalSplitAmountEur}
                monthComparison={monthComparison}
              />
            )}
          </div>

          <div className="transactions-list">
            {error ? (
              <Card className="text-center">
                <p className="text-sm text-muted-foreground">
                  Couldn&apos;t load this month&apos;s transactions.
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {error.message}
                </p>
                <Button onClick={() => mutate()} className="mt-3">
                  Retry
                </Button>
              </Card>
            ) : (
              <TransactionsTable
                transactions={transactions}
                onTransactionClick={handleEditTransaction}
                onCategoryClick={handleCategoryClick}
                onSubCategoryClick={handleSubCategoryClick}
                isLoading={isLoading}
                emptyMessage={`No transactions in ${currentDate.toLocaleDateString(
                  "en-GB",
                  { month: "long" },
                )}`}
              />
            )}
          </div>
        </PageStack>
      </PageContainer>

      {/* Floating Buttons - Hidden when modals are open */}
      {!hasOpenModal && (
        <>
          {/* Pending Transactions Button */}
          {pendingTransactions && pendingTransactions.length > 0 && (
            <PendingTransactionsButton
              count={pendingTransactions.length}
              onClick={() => openModal(pendingTransactions)}
              bottomOffsetClass="bottom-40"
            />
          )}

          {showScrollTop && (
            <FloatingButton
              onClick={scrollToTop}
              icon={ArrowUp}
              label="Scroll to top"
              position="stacked"
              className={cn(
                "transition-all duration-300",
                pendingTransactions && pendingTransactions.length > 0
                  ? "bottom-60"
                  : "",
              )}
            />
          )}
          <FloatingButton
            onClick={handleAddTransaction}
            icon={Plus}
            label="Add transaction"
            // Always on mobile; on desktop it joins the scroll-to-top button
            // once the page has scrolled past the header's Add button.
            className={showScrollTop ? "" : "md:hidden"}
          />
        </>
      )}

      {/* Add Entry Modal */}
      <Modal isOpen={showAddModal} onClose={closeAddModal}>
        <TransactionFormModal
          onSubmit={handleAddSubmit}
          onClose={closeAddModal}
        />
      </Modal>

      {/* Edit Entry Modal */}
      <Modal
        key={editModalKey}
        isOpen={isEditModalOpen}
        onClose={closeEditModal}
      >
        {editingTransaction && (
          <TransactionFormModal
            initialData={editingTransaction}
            onSubmit={handleEditSubmit}
            onDelete={isReadOnlyTransaction(editingTransaction) ? undefined : handleDeleteTransaction}
            onViewOriginal={handleViewOriginal}
            disabled={isReadOnlyTransaction(editingTransaction)}
            onClose={closeEditModal}
          />
        )}
      </Modal>

      {/* Pending Transaction Modal */}
      <Modal isOpen={isPendingModalOpen} onClose={closePendingModal}>
        {(() => {
          const pending = currentTransaction();
          if (!pending) return null;

          const initialData = {
            amount: Math.abs(pending.data.amount),
            currency: pending.data.currency,
            date: pending.data.date,
            title: pending.data.title,
            type: pending.data.type || "expense", // Use the type from pending data
            fund_category_id: pending.data.fund_category_id || null,
          } as any;

          return (
            <TransactionFormModal
              key={pending.id}
              initialData={initialData}
              onSubmit={handlePendingSubmit}
              onClose={handleSkipPending}
            />
          );
        })()}
      </Modal>
    </div>
  );
}
