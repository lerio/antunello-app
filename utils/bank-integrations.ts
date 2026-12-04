/**
 * Matching of `integration_configs` rows to the banks listed on the settings
 * page. There is no `bank_name` column: the bank is named inside the row's
 * `settings` JSON, and the match is fuzzy because the sync service stores what
 * the provider called the bank. Two special cases sit on top of that:
 *
 *  - Bunq connections created before the name was recorded have no `bank_name`
 *    and are identifiable only by their provider.
 *  - Trade Republic connections are identified by provider alone.
 */

export const TRADE_REPUBLIC = "Trade Republic";

export interface IntegrationSettings {
  bank_name?: string;
  /** `session_expired` when the bank needs re-authenticating. */
  auth_status?: string;
  iban?: string;
  currency?: string;
  session_id?: string;
  identification_hashes?: string[];
  fund_category_id?: string | null;
  wealth_fund_category_id?: string | null;
}

/** The part of an `integration_configs` row the matching needs. */
export interface IntegrationAccount {
  provider?: string;
  settings?: unknown;
}

/** One account's outcome in the response of the sync endpoints. */
export interface SyncResult {
  account?: string;
  bank_name?: string;
  error?: string;
  new_pending?: number;
  fetched?: number;
  window_from?: string;
  skipped?: {
    already_pending?: number;
    already_imported?: number;
    unusable?: number;
  };
}

export const BANKS = [
  { name: "Bunq", country: "NL" },
  { name: "Revolut", country: "IT" },
  { name: "DKB", country: "DE" },
  { name: "PayPal", country: "IT" },
  { name: "Wise", country: "IT" },
  { name: TRADE_REPUBLIC, country: "DE" },
] as const;

/**
 * Normalise a bank name value for fuzzy matching.
 *
 * @returns The lower-cased, trimmed string, or an empty string if the value
 *          is not a string.
 */
export function normalizeBankName(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function bankNamesMatch(storedBankName: unknown, bankName: string) {
  const stored = normalizeBankName(storedBankName);
  const expected = normalizeBankName(bankName);

  return stored === expected || stored.includes(expected);
}

export function settingsOf(account: IntegrationAccount): IntegrationSettings {
  return (account.settings ?? {}) as IntegrationSettings;
}

/** Whether `account` is a connection of the bank called `bankName`. */
export function accountBelongsToBank(
  account: IntegrationAccount,
  bankName: string,
) {
  if (bankName === TRADE_REPUBLIC) return account.provider === "trade_republic";

  const settings = settingsOf(account);
  if (bankNamesMatch(settings.bank_name, bankName)) return true;
  return (
    bankName === "Bunq" &&
    !settings.bank_name &&
    account.provider === "enable_banking"
  );
}

/** Message of a caught value, for toasts. */
export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
