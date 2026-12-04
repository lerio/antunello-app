import { Button } from "@/components/ui/button";
import type { TradeRepublicAuthState } from "@/hooks/useTradeRepublicAuth";

interface TradeRepublicAuthFormProps {
  trState: TradeRepublicAuthState;
  setTrState: React.Dispatch<React.SetStateAction<TradeRepublicAuthState>>;
  onLogin: () => void;
  onVerify: () => void;
}

/** Login / session-renewal form for Trade Republic, shown while `trState.isOpen`. */
export function TradeRepublicAuthForm({
  trState,
  setTrState,
  onLogin,
  onVerify,
}: TradeRepublicAuthFormProps) {
  if (!trState.isOpen) return null;

  return (
    <div className="border rounded-lg p-4 bg-blue-50/50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800">
      <div className="flex items-center justify-between mb-3">
        <h4 className="font-semibold text-sm">
          {trState.reauthAccountId
            ? "Trade Republic — Renew Session"
            : trState.step === 1
              ? "Trade Republic — Login"
              : "Trade Republic — Verify"}
        </h4>
        <button
          onClick={() => {
            setTrState((prev) => ({
              ...prev,
              isOpen: false,
              reauthAccountId: "",
            }));
          }}
          className="text-xs text-gray-500 hover:text-gray-700"
        >
          Cancel
        </button>
      </div>
      {trState.step === 1 ? (
        <div className="space-y-3">
          <input
            type="tel"
            placeholder="Phone (+39...)"
            value={trState.phone}
            onChange={(e) => setTrState((prev) => ({ ...prev, phone: e.target.value }))}
            className="w-full rounded-md border px-3 py-2 text-sm dark:bg-gray-800"
            disabled={trState.isLoading}
          />
          <input
            type="password"
            maxLength={4}
            placeholder="PIN (4 digits)"
            value={trState.pin}
            onChange={(e) => setTrState((prev) => ({ ...prev, pin: e.target.value.replace(/[^0-9]/g, "") }))}
            className="w-full rounded-md border px-3 py-2 text-sm dark:bg-gray-800"
            disabled={trState.isLoading}
          />
          <Button onClick={onLogin} disabled={trState.isLoading} size="sm" className="w-full">
            {trState.isLoading ? "Logging in..." : "Login"}
          </Button>
        </div>
      ) : trState.needsAuthenticator ? (
        <div className="space-y-3">
          <p className="text-xs text-gray-500">
            {trState.reauthAccountId
              ? "Enter the code from your authenticator app to renew your session."
              : "Enter the code from your authenticator app."}
          </p>
          <input
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder="Authenticator code"
            value={trState.code}
            onChange={(e) => setTrState((prev) => ({ ...prev, code: e.target.value.replace(/[^0-9]/g, "") }))}
            className="w-full rounded-md border px-3 py-2 text-sm dark:bg-gray-800"
            disabled={trState.isLoading}
          />
          <Button onClick={onVerify} disabled={trState.isLoading} size="sm" className="w-full">
            {trState.isLoading
              ? "Verifying..."
              : trState.reauthAccountId
                ? "Renew Session"
                : "Verify & Connect"}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-xs text-gray-500">
            Confirm the login in your Trade Republic app. Waiting for confirmation...
          </p>
          <Button
            onClick={() => setTrState((prev) => ({ ...prev, isOpen: false, reauthAccountId: "" }))}
            variant="outline"
            size="sm"
            className="w-full"
            disabled={trState.isLoading}
          >
            Cancel
          </Button>
        </div>
      )}
    </div>
  );
}
