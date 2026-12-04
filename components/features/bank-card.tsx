import { ChevronDown, Plug, RefreshCw, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { getSelectClass } from "@/utils/styling-utils";
import { TRADE_REPUBLIC, settingsOf } from "@/utils/bank-integrations";
import type { FundCategoryWithBalance } from "@/hooks/useFundCategories";

interface BankAccountRow {
  id: string;
  account_id: string;
  provider?: string;
  settings?: unknown;
}

export type MappingField = "fund_category_id" | "wealth_fund_category_id";

interface BankCardProps {
  bank: { name: string; country: string };
  /** The connected integration configs that belong to this bank. */
  accounts: BankAccountRow[];
  fundCategories: FundCategoryWithBalance[];
  isFundsLoading: boolean;
  onConnect: (bank: string, country: string) => void;
  onReauth: (accountId: string) => void;
  onDisconnect: (args: {
    bankName?: string;
    accountId?: string;
    label: string;
    provider?: string;
  }) => void;
  onFetch: (accountId: string) => void;
  onMappingChange: (
    accountId: string,
    field: MappingField,
    fundId: string,
  ) => void;
}

function FundSelect({
  label,
  value,
  onChange,
  fundCategories,
  isLoading,
}: {
  label: string;
  value: string;
  onChange: (fundId: string) => void;
  fundCategories: FundCategoryWithBalance[];
  isLoading: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 w-full">
      <label className="text-xs text-muted-foreground font-medium">
        {label}
      </label>
      <div className="relative">
        <select
          className={cn(getSelectClass(isLoading), "w-full appearance-none pr-10")}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={isLoading}
        >
          <option value="">No mapping</option>
          {fundCategories
            .filter((f) => f.is_active)
            .map((fund) => (
              <option key={fund.id} value={fund.id}>
                {fund.name} ({fund.currency})
              </option>
            ))}
        </select>
        <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      </div>
    </div>
  );
}

/** One bank on the integrations tab: connection status, actions and fund mapping. */
export function BankCard({
  bank,
  accounts,
  fundCategories,
  isFundsLoading,
  onConnect,
  onReauth,
  onDisconnect,
  onFetch,
  onMappingChange,
}: BankCardProps) {
  const connected = accounts.length > 0;
  const isTradeRepublic = bank.name === TRADE_REPUBLIC;
  const showSessionExpired = accounts.some(
    (acc) => settingsOf(acc).auth_status === "session_expired",
  );

  return (
    <Card>
      <div className="flex min-h-8 items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="m-0 text-lg font-semibold">{bank.name}</h3>
            {connected && (
              <>
                <span className="text-xs bg-green-100 text-green-700 px-2 py-0.5 rounded-full">
                  Connected
                </span>
                {showSessionExpired && (
                  <span className="text-xs bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">
                    Session expired
                  </span>
                )}
              </>
            )}
          </div>
        </div>
        {connected ? (
          <div className="flex shrink-0 items-center gap-2">
            {showSessionExpired && (
              <Button
                variant="outline"
                size="sm"
                className="text-amber-600 border-amber-300 hover:bg-amber-50 dark:border-amber-700 dark:text-amber-400 dark:hover:bg-amber-900/20"
                onClick={() =>
                  isTradeRepublic
                    ? onReauth(accounts[0].account_id || "")
                    : onConnect(bank.name, bank.country)
                }
              >
                Re-authenticate
              </Button>
            )}
            {accounts.map((acc) => (
              <Button
                key={acc.id}
                variant="ghost"
                size="icon"
                title="Fetch transactions now"
                className="h-8 w-8 text-muted-foreground hover:text-primary"
                onClick={() => onFetch(acc.account_id)}
              >
                <RefreshCw className="h-4 w-4" />
                <span className="sr-only">
                  Fetch {bank.name} transactions now
                </span>
              </Button>
            ))}
            <Button
              onClick={() =>
                isTradeRepublic
                  ? onDisconnect({
                      accountId: accounts[0].account_id,
                      label: "Trade Republic account",
                      provider: "trade_republic",
                    })
                  : onDisconnect({
                      bankName: bank.name,
                      label: `all ${bank.name} accounts`,
                    })
              }
              variant="ghost"
              size="icon"
              title={`Disconnect ${bank.name}`}
              className="h-8 w-8 text-muted-foreground hover:text-destructive"
            >
              <Unplug className="h-4 w-4" />
              <span className="sr-only">Disconnect {bank.name}</span>
            </Button>
          </div>
        ) : (
          <Button
            onClick={() => onConnect(bank.name, bank.country)}
            variant="ghost"
            size="icon"
            title={`Connect ${bank.name}`}
            className="h-8 w-8 shrink-0 text-muted-foreground hover:text-primary"
          >
            <Plug className="h-4 w-4" />
            <span className="sr-only">Connect {bank.name}</span>
          </Button>
        )}
      </div>
      {connected && (
        <div className="mt-4 space-y-3">
          {accounts.map((acc) => {
            const settings = settingsOf(acc);
            return (
              <div
                key={acc.id}
                className="animate-in fade-in slide-in-from-top-2 duration-200"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FundSelect
                    label="Link to Fund"
                    value={settings.fund_category_id || ""}
                    onChange={(fundId) =>
                      onMappingChange(acc.account_id, "fund_category_id", fundId)
                    }
                    fundCategories={fundCategories}
                    isLoading={isFundsLoading}
                  />
                  {acc.provider === "trade_republic" && (
                    <FundSelect
                      label="Saveback / Round-up Fund"
                      value={settings.wealth_fund_category_id || ""}
                      onChange={(fundId) =>
                        onMappingChange(
                          acc.account_id,
                          "wealth_fund_category_id",
                          fundId,
                        )
                      }
                      fundCategories={fundCategories}
                      isLoading={isFundsLoading}
                    />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}
