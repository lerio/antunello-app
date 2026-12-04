/**
 * Currency conversion utilities using European Central Bank exchange rates via the
 * Frankfurter API (api.frankfurter.app).
 *
 * Provides functions for converting transaction amounts to EUR, fetching, caching,
 * and retrying exchange rates. Rates are stored in the local database to minimise
 * API calls and provide offline resilience. Includes exponential backoff retry logic
 * and fallback to the most recent available rate when a specific date's rate is
 * unavailable.
 *
 * @module utils/currency-conversion
 */

import { createClient } from '@/utils/supabase/client';
import { ExchangeRate } from '@/types/database';

/**
 * Result of a currency conversion operation.
 */
interface CurrencyConversionResult {
  /** The amount converted to EUR (or original amount if already in EUR) */
  eurAmount: number;
  /** The exchange rate used for the conversion (1 EUR = X target currency) */
  exchangeRate: number;
  /** The date the exchange rate was sourced from */
  rateDate: string;
  /** Whether the rate was sourced from a fallback (e.g., most recent available) */
  isMissing: boolean;
}

/** An amount to convert, with the date whose rate applies. */
interface ConversionInput {
  amount: number;
  currency: string;
  date: string;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Parse and validate exchange rate from API response.
 *
 * @param data - The raw API response object
 * @param targetCurrency - The target currency code to extract the rate for
 * @returns An object with the rate and missing flag, or null if the rate is not found
 */
function parseExchangeRateResponse(
  data: { rates?: Record<string, number> },
  targetCurrency: string
): { rate: number; isMissing: boolean } | null {
  if (data.rates?.[targetCurrency]) {
    return {
      rate: data.rates[targetCurrency],
      isMissing: false
    };
  }
  return null;
}

/**
 * Handle retry with fallback on final attempt. On the last failed attempt,
 * tries to get the most recent available rate from the database as a fallback.
 * Otherwise applies exponential backoff delay before returning.
 *
 * @param attempt - Current attempt number (1-based)
 * @param retries - Total number of retries configured
 * @param targetCurrency - The target currency being looked up
 * @returns The fallback rate if on the last attempt and a fallback exists,
 *          undefined to signal that retrying should continue, or null if no fallback found
 */
async function handleRetryFailure(attempt: number, retries: number, targetCurrency: string): Promise<{ rate: number; isMissing: boolean } | null | undefined> {
  if (attempt === retries) {
    // Last attempt failed, try to get the most recent available rate
    const fallbackRate = await getFallbackExchangeRate(targetCurrency);
    return fallbackRate
      ? { rate: fallbackRate.rate, isMissing: true }
      : null;
  }

  // Wait before retry (exponential backoff)
  await sleep(Math.pow(2, attempt) * 1000);
  return undefined; // Signal to continue retrying
}

/**
 * Fetch exchange rates from ECB Frankfurter API (completely free, no API key required).
 *
 * Makes HTTP requests to api.frankfurter.app with configurable retries and
 * exponential backoff. On final failure, falls back to the most recent
 * cached rate from the database.
 *
 * @param date - The date for which to fetch exchange rates (YYYY-MM-DD)
 * @param targetCurrency - The target currency code (e.g. "USD", "JPY")
 * @param retries - Number of retry attempts on failure (default: 3)
 * @returns The exchange rate with a missing flag, or null if completely unavailable
 */
async function fetchExchangeRateFromAPI(
  date: string,
  targetCurrency: string,
  retries: number = 3
): Promise<{ rate: number; isMissing: boolean } | null> {
  // Use European Central Bank API - completely free and official
  // Format: https://api.frankfurter.app/2025-06-30?from=EUR&to=JPY
  const baseURL = 'https://api.frankfurter.app';
  const url = `${baseURL}/${date}?from=EUR&to=${targetCurrency}`;

  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();
      const result = parseExchangeRateResponse(data, targetCurrency);

      if (result) {
        return result;
      }
      throw new Error(`No rate found for ${targetCurrency} on ${date}`);
    } catch (error) {
      console.warn(`Attempt ${attempt}/${retries} failed for ${date} ${targetCurrency}:`, error);

      const retryResult = await handleRetryFailure(attempt, retries, targetCurrency);
      if (retryResult !== undefined) {
        return retryResult;
      }
    }
  }

  return null;
}

/**
 * Get the most recent exchange rate for a currency from our database.
 * Queries for the latest non-missing rate for the given target currency
 * against EUR, ordered by date descending.
 *
 * @param targetCurrency - The target currency code to look up
 * @returns The most recent ExchangeRate record, or null if none found
 */
async function getFallbackExchangeRate(targetCurrency: string): Promise<ExchangeRate | null> {
  const supabase = createClient();

  const { data, error } = await supabase
    .from('exchange_rates')
    .select('*')
    .eq('base_currency', 'EUR')
    .eq('target_currency', targetCurrency)
    .eq('is_missing', false)
    .order('date', { ascending: false })
    .limit(1);

  if (error || !data || data.length === 0) {
    return null;
  }

  return data[0];
}

/**
 * Store an exchange rate in the database. Uses upsert with a conflict on the
 * (date, base_currency, target_currency) composite key to avoid duplicates.
 *
 * @param date - The date of the exchange rate (YYYY-MM-DD)
 * @param targetCurrency - The target currency code
 * @param rate - The exchange rate value (1 EUR = X target currency)
 * @param isMissing - Whether this rate is a fallback/missing marker (default: false)
 * @returns The stored ExchangeRate record, or null on error
 */
async function storeExchangeRate(
  date: string,
  targetCurrency: string,
  rate: number,
  isMissing: boolean = false
): Promise<ExchangeRate | null> {
  const supabase = createClient();

  const exchangeRateData = {
    date,
    base_currency: 'EUR',
    target_currency: targetCurrency,
    rate: Number(rate.toFixed(5)),
    source: 'frankfurter.app',
    is_missing: isMissing
  };

  const { data, error } = await supabase
    .from('exchange_rates')
    .upsert(exchangeRateData, {
      onConflict: 'date,base_currency,target_currency',
      ignoreDuplicates: false
    })
    .select()
    .single();

  if (error) {
    console.error('Error storing exchange rate:', error);
    return null;
  }

  return data;
}

/**
 * Get exchange rate from database or fetch from API if not available.
 *
 * Checks the local database first, and if no rate is cached for the given
 * date and currency, makes an API call to the Frankfurter service. EUR to EUR
 * conversions are handled inline without any external lookup.
 *
 * @param date - The date of the exchange rate (YYYY-MM-DD)
 * @param targetCurrency - The target currency code (e.g. "USD")
 * @returns A CurrencyConversionResult with rate and metadata, or null on complete failure
 */
async function getExchangeRate(
  date: string,
  targetCurrency: string
): Promise<CurrencyConversionResult | null> {
  if (targetCurrency === 'EUR') {
    return {
      eurAmount: 1,
      exchangeRate: 1,
      rateDate: date,
      isMissing: false
    };
  }

  const supabase = createClient();

  // First try to get from database
  const { data: existingRate, error } = await supabase
    .from('exchange_rates')
    .select('*')
    .eq('date', date)
    .eq('base_currency', 'EUR')
    .eq('target_currency', targetCurrency)
    .single();

  if (!error && existingRate) {
    return {
      eurAmount: 1,
      exchangeRate: existingRate.rate,
      rateDate: existingRate.date,
      isMissing: existingRate.is_missing || false
    };
  }

  // Not in database, fetch from API
  const apiResult = await fetchExchangeRateFromAPI(date, targetCurrency);

  if (!apiResult) {
    return null;
  }

  // Store in database
  await storeExchangeRate(date, targetCurrency, apiResult.rate, apiResult.isMissing);

  return {
    eurAmount: 1,
    exchangeRate: apiResult.rate,
    rateDate: date,
    isMissing: apiResult.isMissing
  };
}

/** `amount` converted to EUR at the given rate. */
function applyRate(amount: number, rate: CurrencyConversionResult): CurrencyConversionResult {
  return {
    eurAmount: Number((amount / rate.exchangeRate).toFixed(2)),
    exchangeRate: rate.exchangeRate,
    rateDate: rate.rateDate,
    isMissing: rate.isMissing
  };
}

/**
 * Convert an amount in a given currency to EUR.
 *
 * Uses the exchange rate for the specified date to divide the amount by the
 * rate (since rates are quoted as 1 EUR = X target currency). Returns the
 * EUR amount, exchange rate, and metadata. For EUR inputs, returns the
 * original amount with a rate of 1.
 *
 * @param amount - The amount to convert (in the source currency)
 * @param fromCurrency - The ISO 4217 currency code of the source amount
 * @param date - The transaction date for rate lookup (YYYY-MM-DD)
 * @returns The conversion result with EUR amount, or null if conversion failed
 */
export async function convertToEUR(
  amount: number,
  fromCurrency: string,
  date: string
): Promise<CurrencyConversionResult | null> {
  if (fromCurrency === 'EUR') {
    return {
      eurAmount: amount,
      exchangeRate: 1,
      rateDate: date,
      isMissing: false
    };
  }

  const conversionResult = await getExchangeRate(date, fromCurrency);

  if (!conversionResult) {
    return null;
  }

  return applyRate(amount, conversionResult);
}

/**
 * Batch convert multiple transactions to EUR with rate limiting and optimisation.
 *
 * Groups transactions by unique (date, currency) pairs to minimise API calls,
 * processes conversions in configurable batches with inter-batch delays to
 * avoid rate limiting, and assembles the results back in the original order.
 *
 * @param transactions - Array of objects containing amount, currency, and date
 * @param batchSize - Number of unique rate lookups to process concurrently (default: 20)
 * @param delayMs - Delay in milliseconds between batch requests (default: 200)
 * @returns Array of conversion results in the same order as the input, with null for failures
 */
export async function batchConvertToEUR(
  transactions: ConversionInput[],
  batchSize: number = 20,
  delayMs: number = 200
): Promise<Array<CurrencyConversionResult | null>> {
  const results: Array<CurrencyConversionResult | null> = transactions.map(() => null);

  // EUR is converted inline; the rest share one rate lookup per (date, currency).
  const lookups = new Map<string, { date: string; currency: string; indices: number[] }>();
  transactions.forEach(({ amount, currency, date }, index) => {
    if (currency === 'EUR') {
      results[index] = { eurAmount: amount, exchangeRate: 1, rateDate: date, isMissing: false };
      return;
    }
    const key = `${date}-${currency}`;
    const existing = lookups.get(key);
    if (existing) {
      existing.indices.push(index);
    } else {
      lookups.set(key, { date, currency, indices: [index] });
    }
  });

  const groups = Array.from(lookups.values());
  const rates = await fetchRates(groups, batchSize, delayMs);

  groups.forEach(({ indices }, i) => {
    const rate = rates[i];
    if (!rate) return;
    for (const index of indices) {
      results[index] = applyRate(transactions[index].amount, rate);
    }
  });

  return results;
}

/**
 * Fetches the rate of each (date, currency) pair, in batches with delays.
 * The results line up with `pairs`.
 */
async function fetchRates(
  pairs: Array<{ date: string; currency: string }>,
  batchSize: number,
  delayMs: number
): Promise<Array<CurrencyConversionResult | null>> {
  const rates: Array<CurrencyConversionResult | null> = [];

  for (let i = 0; i < pairs.length; i += batchSize) {
    const batch = pairs.slice(i, i + batchSize);

    const batchRates = await Promise.all(
      batch.map(async ({ date, currency }, index) => {
        if (index > 0) await sleep(50);
        return getExchangeRate(date, currency);
      })
    );
    rates.push(...batchRates);

    if (i + batchSize < pairs.length) await sleep(delayMs);
  }

  return rates;
}

/**
 * Get missing exchange rate dates for a currency.
 * Queries the database for rates that were previously marked as missing
 * (e.g., due to API failure or weekend data unavailability).
 *
 * @param targetCurrency - The target currency to check for missing rates
 * @returns Array of date strings (YYYY-MM-DD) for which rates are missing
 */
async function getMissingExchangeRateDates(targetCurrency: string): Promise<string[]> {
  const supabase = createClient();

  const { data, error } = await supabase
    .from('exchange_rates')
    .select('date')
    .eq('base_currency', 'EUR')
    .eq('target_currency', targetCurrency)
    .eq('is_missing', true)
    .order('date', { ascending: false });

  if (error || !data) {
    return [];
  }

  return data.map(item => item.date);
}

/**
 * Retry fetching missing exchange rates for a given currency.
 * Iterates over all previously marked-as-missing dates and attempts to
 * fetch the rate again from the API. Successful lookups are stored with
 * is_missing set to false.
 *
 * @param targetCurrency - The target currency to retry fetching rates for
 * @returns Summary of the retry operation with success, failed, and total counts
 */
export async function retryMissingExchangeRates(targetCurrency: string): Promise<{
  success: number;
  failed: number;
  total: number;
}> {
  const missingDates = await getMissingExchangeRateDates(targetCurrency);

  let success = 0;
  let failed = 0;

  for (const date of missingDates) {
    const apiResult = await fetchExchangeRateFromAPI(date, targetCurrency, 1);

    if (apiResult && !apiResult.isMissing) {
      await storeExchangeRate(date, targetCurrency, apiResult.rate, false);
      success++;
    } else {
      failed++;
    }
  }

  return {
    success,
    failed,
    total: missingDates.length
  };
}
