/**
 * Time range utilities for data filtering and aggregation.
 *
 * Provides a type definition and helper function for mapping named time ranges
 * (e.g., "1m", "1y") to concrete start dates for database queries.
 *
 * @module utils/time-range
 */

/**
 * Supported time range options for filtering data.
 * - "1m": Last 30 days
 * - "1y": Last 365 days
 * - "5y": Last 5 years
 * - "all": No date limit (returns null)
 */
export type TimeRange = "1m" | "1y" | "5y" | "all"

/**
 * Calculates the start date string for a given time range relative to the current date.
 *
 * @param timeRange - The named time range to convert
 * @returns An ISO date string (YYYY-MM-DD) for the start of the range,
 *          or null for "all" (no start date limit)
 */
export function getStartDateForTimeRange(timeRange: TimeRange): string | null {
  const now = new Date()
  let daysAgo: number

  switch (timeRange) {
    case "1m":
      daysAgo = 30
      break
    case "1y":
      daysAgo = 365
      break
    case "5y":
      daysAgo = 5 * 365
      break
    case "all":
      return null
  }

  const startDate = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000)
  return startDate.toISOString().split("T")[0]
}

/**
 * The day after the same calendar day `monthsBack` months before `today`,
 * clamped to the target month's last day (31 Mar → 28 Feb).
 *
 * The net worth change since that day is the sum of every daily delta after
 * it, so this is the first date to ask the series RPC for.
 *
 * @param today - `YYYY-MM-DD` in the user's time zone
 * @param monthsBack - 1 for last month, 12 for last year
 * @returns A `YYYY-MM-DD` date
 */
export function dayAfterSameDayEarlier(today: string, monthsBack: number): string {
  const [year, month, day] = today.split("-").map(Number)
  const target = new Date(Date.UTC(year, month - 1 - monthsBack, 1))
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)
  ).getUTCDate()
  target.setUTCDate(Math.min(day, lastDay) + 1)
  return target.toISOString().split("T")[0]
}
