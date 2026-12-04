import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { errorMessage, settingsOf } from "@/utils/bank-integrations";

const INITIAL_TR_STATE = {
  isOpen: false,
  step: 1 as 1 | 2,
  phone: "",
  pin: "",
  processId: "",
  code: "",
  isLoading: false,
  reauthAccountId: "",
  needsAuthenticator: false,
};

export type TradeRepublicAuthState = typeof INITIAL_TR_STATE;

interface ConnectedAccount {
  provider?: string;
  account_id?: string;
  settings?: unknown;
}

const postTradeRepublicAuth = (body: Record<string, unknown>) =>
  fetch("/api/trade-republic/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

/**
 * State and handlers of the Trade Republic login / session-renewal flow.
 *
 * @param refreshAccounts - Reloads the connected integration configs and
 *   resolves with them.
 */
export function useTradeRepublicAuth(
  refreshAccounts: () => Promise<ConnectedAccount[] | undefined>,
) {
  const [trState, setTrState] = useState(INITIAL_TR_STATE);

  const openLogin = () => setTrState({ ...INITIAL_TR_STATE, isOpen: true });

  const handleStep1 = async () => {
    const phone = trState.phone.trim();
    const pin = trState.pin.trim();
    if (!phone || !pin) {
      toast.error("Please enter your phone number and PIN.");
      return;
    }
    setTrState((prev) => ({ ...prev, isLoading: true }));
    try {
      const res = await postTradeRepublicAuth({
        step: 1,
        phoneNumber: phone,
        pin,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Login failed");
      setTrState((prev) => ({
        ...prev,
        processId: data.processId,
        needsAuthenticator: !!data.needsAuthenticator,
        step: 2,
      }));
      toast.success("Push notification sent. Check your Trade Republic app.");
    } catch (e) {
      toast.error(`Error: ${errorMessage(e)}`);
    } finally {
      setTrState((prev) => ({ ...prev, isLoading: false }));
    }
  };

  const handleStep2 = async () => {
    const code = trState.code.trim();
    if (!code) {
      toast.error("Please enter the verification code.");
      return;
    }
    setTrState((prev) => ({ ...prev, isLoading: true }));
    const isReauth = !!trState.reauthAccountId;
    try {
      const body = isReauth
        ? {
            step: "reauth_complete",
            accountId: trState.reauthAccountId,
            processId: trState.processId,
            code,
          }
        : {
            step: 2,
            phoneNumber: trState.phone.trim(),
            pin: trState.pin.trim(),
            processId: trState.processId,
            code,
          };

      const res = await postTradeRepublicAuth(body);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Verification failed");
      toast.success(
        isReauth
          ? "Session renewed successfully!"
          : "Trade Republic connected successfully!",
      );
      await refreshAccounts();
      setTrState(INITIAL_TR_STATE);
    } catch (e) {
      toast.error(`Error: ${errorMessage(e)}`);
    } finally {
      setTrState((prev) => ({ ...prev, isLoading: false }));
    }
  };

  const handleReauth = async (accountId: string) => {
    setTrState((prev) => ({
      ...prev,
      reauthAccountId: accountId,
      isOpen: true,
      step: 2, // skip phone/PIN entry
      processId: "", // don't poll a processId left over from a previous attempt
      code: "",
      isLoading: true,
    }));
    try {
      const res = await postTradeRepublicAuth({
        step: "reauth_initiate",
        accountId,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Re-auth failed");
      setTrState((prev) => ({
        ...prev,
        processId: data.processId,
        needsAuthenticator: !!data.needsAuthenticator,
      }));
      toast.success("Push notification sent. Check your Trade Republic app.");
    } catch (e) {
      toast.error(`Error: ${errorMessage(e)}`);
      setTrState((prev) => ({
        ...prev,
        isOpen: false,
        reauthAccountId: "",
      }));
    } finally {
      setTrState((prev) => ({ ...prev, isLoading: false }));
    }
  };

  // v2 login without authenticator 2FA: poll until the user confirms in
  // the Trade Republic app.
  useEffect(() => {
    const {
      isOpen,
      step,
      needsAuthenticator,
      processId,
      reauthAccountId,
      phone,
      pin,
    } = trState;
    if (!isOpen || step !== 2 || needsAuthenticator || !processId) {
      return;
    }

    let cancelled = false;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout>;

    const poll = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      setTrState((prev) => ({ ...prev, isLoading: true }));

      const body = reauthAccountId
        ? { step: "reauth_complete", accountId: reauthAccountId, processId }
        : { step: 2, phoneNumber: phone.trim(), pin: pin.trim(), processId };

      const finish = async () => {
        toast.success(
          reauthAccountId
            ? "Session renewed successfully!"
            : "Trade Republic connected successfully!",
        );
        await refreshAccounts();
        setTrState(INITIAL_TR_STATE);
      };

      // Confirming the login means leaving the browser for the Trade
      // Republic app, where iOS suspends this page and Safari drops the
      // in-flight request. The renewal can still complete server-side, so
      // check the stored config before reporting a failure.
      const sessionWasStored = async () => {
        const accounts = await refreshAccounts();
        return (accounts || []).some(
          (a) =>
            a.provider === "trade_republic" &&
            (!reauthAccountId || a.account_id === reauthAccountId) &&
            settingsOf(a).auth_status === "authenticated",
        );
      };

      try {
        let res: Response;
        try {
          res = await postTradeRepublicAuth(body);
        } catch {
          // Transport failure, not a rejected login: the process is still
          // pending server-side. Safari reuses a dead pooled connection
          // after the page was suspended and does not retry it, so poll
          // again instead of surfacing "Load failed" to the user.
          timer = setTimeout(poll, 4000);
          return;
        }

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Verification failed");
        if (data.pending) {
          timer = setTimeout(poll, 4000);
          return;
        }
        await finish();
      } catch (e) {
        // The request failed, but the renewal may still have completed
        // server-side — e.g. the confirming poll consumed the login process
        // while this tab was suspended and its response was lost. Only
        // report a failure once the stored config says nothing was renewed.
        if (await sessionWasStored()) {
          await finish();
          return;
        }
        toast.error(`Error: ${errorMessage(e)}`);
        setTrState((prev) => ({ ...prev, isOpen: false, reauthAccountId: "" }));
      } finally {
        inFlight = false;
        if (!cancelled) setTrState((prev) => ({ ...prev, isLoading: false }));
      }
    };

    poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [
    trState.isOpen,
    trState.step,
    trState.needsAuthenticator,
    trState.processId,
    trState.reauthAccountId,
    trState.phone,
    trState.pin,
    refreshAccounts,
  ]);

  return { trState, setTrState, openLogin, handleStep1, handleStep2, handleReauth };
}
