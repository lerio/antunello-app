"use client";

import { PageContainer } from "@/components/layout/page-container";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { Lock } from "lucide-react";
import { useSearchParams, useRouter } from "next/navigation";
import { useEffect, Suspense, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import useSWR, { useSWRConfig } from "swr";
import toast from "react-hot-toast";
import { useFundCategories } from "@/hooks/useFundCategories";
import { cn } from "@/lib/utils";
import CategoriesManager from "@/components/features/categories-manager";
import FundCategoriesManager from "@/components/features/fund-categories-manager";
import { BankCard, type MappingField } from "@/components/features/bank-card";
import { TradeRepublicAuthForm } from "@/components/features/trade-republic-auth-form";
import { useTradeRepublicAuth } from "@/hooks/useTradeRepublicAuth";
import {
  BANKS,
  TRADE_REPUBLIC,
  accountBelongsToBank,
  errorMessage,
  type SyncResult,
} from "@/utils/bank-integrations";

const SETTINGS_TABS = [
  { value: "integrations", label: "Integrations" },
  { value: "funds", label: "Funds" },
  { value: "categories", label: "Categories" },
] as const;

function SettingsContent() {
  const [tab, setTab] = useState<(typeof SETTINGS_TABS)[number]["value"]>("integrations");
  const searchParams = useSearchParams();
  const router = useRouter();
  const { mutate: globalMutate } = useSWRConfig();

  // Fetch integration configs including 'settings' to get bank name/IBAN
  const { data: connectedAccounts, mutate } = useSWR(
    "integration-configs",
    async () => {
      const supabase = createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return [];
      const { data } = await supabase
        .from("integration_configs")
        .select("*")
        .eq("user_id", user.id);
      return data || [];
    },
  );

  const { trState, setTrState, openLogin, handleStep1, handleStep2, handleReauth } =
    useTradeRepublicAuth(mutate);

  // Show toast based on URL params
  useEffect(() => {
    const integration = searchParams.get("integration");
    if (integration === "success") {
      toast.success("Bank account connected successfully!", {
        id: "auth-success",
      });
      mutate();
      router.replace("/protected/settings");
    } else if (integration === "error") {
      toast.error("Failed to connect bank account.", { id: "auth-error" });
      router.replace("/protected/settings");
    }
  }, [searchParams, router, mutate]);

  const { fundCategories, isLoading: isFundsLoading } = useFundCategories();

  const handleConnect = (bank: string, country: string) => {
    if (bank === TRADE_REPUBLIC) {
      openLogin();
      return;
    }
    window.location.href = `/api/enable-banking/auth?bank=${encodeURIComponent(bank)}&country=${country}`;
  };

  const handleDisconnect = async ({
    bankName,
    accountId,
    label,
    provider,
  }: {
    bankName?: string;
    accountId?: string;
    label: string;
    provider?: string;
  }) => {
    // Logic: disconnect by bank name if available, otherwise try to map Bunq legacy
    if (!confirm(`Are you sure you want to disconnect ${label}?`)) return;

    const toastId = toast.loading("Disconnecting...");
    try {
      // Use the TR-specific disconnect endpoint for Trade Republic accounts.
      const endpoint =
        provider === "trade_republic"
          ? "/api/trade-republic/disconnect"
          : "/api/enable-banking/disconnect";

      const res = await fetch(endpoint, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          accountId ? { account_id: accountId } : { bank_name: bankName },
        ),
      });

      const data = await res.json();

      if (!res.ok) throw new Error(data.error || "Failed to disconnect");

      await mutate(); // Refresh list
      toast.success("Disconnected successfully", { id: toastId });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Error disconnecting";
      toast.error(message, { id: toastId });
    }
  };

  const handleMappingChange = async (
    accountId: string,
    field: MappingField,
    fundId: string,
  ) => {
    const toastId = toast.loading("Updating mapping...");
    try {
      const res = await fetch("/api/enable-banking/update-mapping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          account_id: accountId,
          [field]: fundId || null,
        }),
      });

      if (!res.ok) throw new Error("Failed to update mapping");

      await mutate();
      toast.success("Mapping updated", { id: toastId });
    } catch (e) {
      toast.error("Error updating mapping", { id: toastId });
    }
  };

  const handleFetch = async (accountId: string) => {
    const toastId = toast.loading("Fetching transactions...");
    try {
      const res = await fetch(`/api/cron/sync?account_id=${accountId}`);
      const data = await res.json();

      if (!res.ok) throw new Error(data.error || "Failed to fetch");

      // Check for errors in results.
      const results: SyncResult[] = data.results || [];
      const errors = results.filter((r) => r.error);
      const newFound = results.some((r) => (r.new_pending ?? 0) > 0);

      if (errors.length > 0) {
        const msg = errors[0].error || '';
        if (msg.includes('429') || msg.includes('RATE_LIMIT')) {
          toast.error('Daily API limit reached. Try again tomorrow.', { id: toastId });
        } else {
          toast.error(`Error: ${msg}`, { id: toastId });
        }
        mutate();
      } else if (newFound) {
        const totalNew = results.reduce(
          (acc, r) => acc + (r.new_pending || 0),
          0,
        );
        toast.success(`Sync complete! ${totalNew} new transaction(s) found.`, {
          id: toastId,
        });
        globalMutate("pending-transactions");
        mutate();
      } else {
        // Say what the sync actually did. A bare "no new transactions" hides
        // the difference between the bank returning nothing at all and every
        // transaction it returned already being imported.
        const result = results[0];
        const fetched = result?.fetched ?? 0;
        const {
          already_pending = 0,
          already_imported = 0,
          unusable = 0,
        } = result?.skipped || {};
        const detail =
          fetched === 0
            ? `bank returned no transactions since ${result?.window_from ?? "the last sync"}`
            : `${fetched} fetched, ${already_pending + already_imported} already imported, ${unusable} unusable`;
        toast.success(`Sync complete. No new transactions — ${detail}.`, {
          id: toastId,
          duration: 6000,
        });
        mutate();
      }
    } catch (e) {
      toast.error(`Error: ${errorMessage(e)}`, { id: toastId });
      mutate();
    }
  };

  return (
    <div>
      <div>
        <div className="flex flex-col gap-4 sm:gap-6 w-full max-w-full">
          {/* Settings menu: same text-tab style as the Month/Year selector */}
          <div
            className="inline-flex items-center gap-4"
            role="tablist"
            aria-label="Settings sections"
          >
            {SETTINGS_TABS.map((t) => (
              <button
                key={t.value}
                type="button"
                role="tab"
                aria-selected={tab === t.value}
                onClick={() => setTab(t.value)}
                className={cn(
                  "rounded-md py-1 text-lg font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  tab === t.value
                    ? "text-card-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === "funds" && <FundCategoriesManager />}

          {tab === "categories" && <CategoriesManager />}

          {tab === "integrations" && (
          <>
          <div className="flex flex-col gap-4 sm:gap-6">
              <div className="grid gap-4 sm:gap-6">
                {BANKS.map((bank) => (
                  <BankCard
                    key={bank.name}
                    bank={bank}
                    accounts={
                      connectedAccounts?.filter((acc) =>
                        accountBelongsToBank(acc, bank.name),
                      ) ?? []
                    }
                    fundCategories={fundCategories}
                    isFundsLoading={isFundsLoading}
                    onConnect={handleConnect}
                    onReauth={handleReauth}
                    onDisconnect={handleDisconnect}
                    onFetch={handleFetch}
                    onMappingChange={handleMappingChange}
                  />
                ))}
              </div>

              <TradeRepublicAuthForm
                trState={trState}
                setTrState={setTrState}
                onLogin={handleStep1}
                onVerify={handleStep2}
              />
          </div>

          <div className="bg-white dark:bg-gray-800 text-card-foreground rounded-2xl border shadow-sm p-4 sm:p-6 overflow-hidden">
            <div className="flex h-8 items-center justify-between">
              <h3 className="text-lg font-semibold m-0">Account</h3>
            </div>
            <div className="space-y-4 mt-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="font-medium">Password</p>
                  <p className="text-sm text-muted-foreground">
                    Change your password to keep your account secure.
                  </p>
                </div>
                <Button variant="outline" asChild className="w-full sm:w-auto">
                  <Link href="/protected/reset-password">
                    <Lock className="mr-2 h-4 w-4" />
                    Reset Password
                  </Link>
                </Button>
              </div>
            </div>
          </div>
          </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <PageContainer>
      <Suspense fallback={<div>Loading settings...</div>}>
        <SettingsContent />
      </Suspense>
    </PageContainer>
  );
}
