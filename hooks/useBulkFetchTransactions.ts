import { useCallback } from "react";
import toast from "react-hot-toast";
import { errorMessage, type SyncResult } from "@/utils/bank-integrations";

/**
 * Triggers a sync of every connected bank account and reports the outcome in
 * toasts.
 *
 * @param onNewPending - Called when the sync found new pending transactions.
 */
export function useBulkFetchTransactions(onNewPending: () => void) {
  return useCallback(async () => {
    const toastId = toast.loading("Fetching transactions...");
    try {
      const res = await fetch("/api/transactions/bulk-fetch", {
        method: "POST",
      });
      const data = await res.json();

      if (!res.ok) throw new Error(data.error || "Fetch failed");

      if (data.results && data.results.length > 0) {
        const results: SyncResult[] = data.results;
        const totalNew = results.reduce(
          (acc, r) => acc + (r.new_pending || 0),
          0,
        );
        if (totalNew > 0) {
          toast.success(`Found ${totalNew} new transactions!`, {
            id: toastId,
          });
          onNewPending();
        } else {
          // The count separates "the bank returned nothing" from
          // "everything it returned was already imported".
          const totalFetched = results.reduce(
            (acc, r) => acc + (r.fetched || 0),
            0,
          );
          toast.success(
            `Fetch complete. No new transactions (${totalFetched} fetched from the bank).`,
            { id: toastId },
          );
        }

        // Show per-account errors.
        const errors = results.filter((r) => r.error);
        for (const r of errors) {
          const name = r.bank_name || r.account || 'Unknown';
          const error = r.error ?? "";
          const msg = error.includes('429') || error.includes('RATE_LIMIT')
            ? `${name}: daily API limit reached. Try again tomorrow.`
            : `${name}: ${error}`;
          toast.error(msg, { duration: 6000 });
        }
      } else {
        toast.success(data.message || "Fetch complete", {
          id: toastId,
        });
      }
    } catch (e) {
      toast.error(`Fetch error: ${errorMessage(e)}`, { id: toastId });
    }
  }, [onNewPending]);
}
