import useSWR from 'swr'
import { Transaction } from '@/types/database'
import { transactionFetcher, createMonthKey } from '@/utils/transaction-fetcher'
import { transactionCache } from '@/utils/simple-cache'

/**
 * Consolidated, optimized hook for fetching and managing monthly transactions.
 *
 * Uses SWR with a month-based cache key (e.g., `transactions-2025-06`).
 * Adjacent-month prefetching lives on the transactions page, which is the only
 * view that navigates between months.
 *
 * @param year  - The year to fetch transactions for (e.g., 2025).
 * @param month - The month number (1-12).
 *
 * @returns An object containing:
 *  - `transactions` – Array of `Transaction` objects for the given month (empty while loading)
 *  - `isLoading` – `true` while the request is in-flight
 *  - `error` – Any error that occurred during fetch
 *  - `mutate` – SWR mutate function for manual cache updates
 */
export function useTransactionsOptimized(year: number, month: number) {
  const monthKey = createMonthKey(year, month)

  const {
    data: transactions,
    error,
    mutate,
    isLoading
  } = useSWR<Transaction[]>(monthKey, transactionFetcher, {
    revalidateOnFocus: false,
    revalidateOnReconnect: false, // Disabled to prevent hanging on iOS Safari tab wake
    dedupingInterval: 10000,
    focusThrottleInterval: 30000,
    keepPreviousData: true,
    refreshInterval: 0,
    // Use cache as fallback data to prevent loading states
    fallbackData: transactionCache.get(monthKey) || undefined,
  })

  // No real-time subscriptions (iOS Safari optimization): updates are picked up
  // by background polling, see useBackgroundSync.

  return {
    transactions: transactions || [],
    isLoading,
    error,
    mutate,
  }
}
