"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  Area,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { PrivacyBlur } from "@/components/ui/privacy-blur";
import { Skeleton } from "@/components/ui/skeleton";
import { useFundCategories } from "@/hooks/useFundCategories";
import { useIsDesktop } from "@/hooks/useIsDesktop";
import { useNetWorthChange } from "@/hooks/useNetWorthChange";
import { useNetWorthSeries, SeriesBucket } from "@/hooks/useNetWorthSeries";
import { usePrivacyMode } from "@/hooks/usePrivacyMode";
import { formatCurrency } from "@/utils/currency";
import {
  dayAfterSameDayEarlier,
  getStartDateForTimeRange,
  TimeRange,
} from "@/utils/time-range";

/** Bucket width per range: enough resolution to read the shape, no more. */
const BUCKET_BY_RANGE: Record<TimeRange, SeriesBucket> = {
  "1m": "day",
  "1y": "week",
  "5y": "month",
  all: "month",
};

/** Spoken labels for the range pills, whose visible text is abbreviated. */
const RANGE_LABELS: Record<TimeRange, string> = {
  "1m": "One month",
  "1y": "One year",
  "5y": "Five years",
  all: "All time",
};

/** Horizontal markers, told apart by dash pattern. */
const REFERENCE_DASHES = {
  now: undefined,
  lastMonth: "8 4",
  lastYear: "2 3",
} as const;

/** `1.234,56 €` — the app's single currency formatter, never hand-prefixed. */
function eur(amount: number): string {
  return formatCurrency(Math.abs(amount), "EUR");
}

/** Parses `YYYY-MM-DD` without timezone drift. */
function parseDay(iso: string): Date {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

/** The same calendar day `monthsBack` months ago, as `YYYY-MM-DD`. */
function sameDayEarlier(monthsBack: number): string {
  // `en-CA` formats the local date as `YYYY-MM-DD`.
  const next = parseDay(
    dayAfterSameDayEarlier(new Date().toLocaleDateString("en-CA"), monthsBack)
  );
  next.setUTCDate(next.getUTCDate() - 1);
  return next.toISOString().split("T")[0];
}

/**
 * Moves the point covering `date` onto that exact day and balance, and returns
 * its index (-1 if none covers it).
 *
 * A weekly point carries its week's closing balance, so a marker for a single
 * day would otherwise sit off the curve. A `date` up to a week before the first
 * point takes the first point, since the series can start just after it.
 */
function pinPoint(
  points: { date: string; balance: number }[],
  date: string,
  balance: number
): number {
  let index = points.findLastIndex((point) => point.date <= date);
  const weekMs = 7 * 24 * 60 * 60 * 1000;
  if (index < 0 && points.length > 0 && Date.parse(points[0].date) - Date.parse(date) <= weekMs) {
    index = 0;
  }
  if (index >= 0) points[index] = { date, balance };
  return index;
}

/** `3 Oct`, from a `YYYY-MM-DD` string. */
function formatDay(iso: string): string {
  return parseDay(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

/** Today, in the same `20 Oct` shape as the "as of" caption. */
function todayLabel(): string {
  return new Date().toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
}

function tickFormatter(timeRange: TimeRange) {
  const options: Intl.DateTimeFormatOptions =
    timeRange === "1m"
      ? { month: "short", day: "numeric", timeZone: "UTC" }
      : timeRange === "1y"
        ? { month: "short", timeZone: "UTC" }
        : { year: "numeric", timeZone: "UTC" };
  return (iso: string) => parseDay(iso).toLocaleDateString("en-GB", options);
}

/**
 * X values worth labelling: weekly for a month, one per month for a year, and
 * one per year beyond that.
 *
 * Ticks are thinned here rather than by Recharts, so a narrow chart drops every
 * second label instead of an irregular subset.
 */
function xTicksFor(
  points: readonly { date: string }[],
  timeRange: TimeRange,
  isDesktop: boolean
): string[] {
  if (timeRange === "1m") {
    return points.filter((_, index) => index % 7 === 0).map((point) => point.date);
  }

  const keyLength = timeRange === "1y" ? 7 : 4;
  const ticks: string[] = [];
  let previous = "";

  for (const point of points) {
    const key = point.date.slice(0, keyLength);
    if (key !== previous) {
      ticks.push(point.date);
      previous = key;
    }
  }

  const step =
    timeRange === "1y"
      ? isDesktop
        ? 1
        : 2
      : Math.ceil(ticks.length / (isDesktop ? 8 : 6));

  return step > 1 ? ticks.filter((_, index) => index % step === 0) : ticks;
}

/** Rounded axis ticks, so the y-axis reads 95k/100k rather than 98.4k. */
function niceTicks(min: number, max: number, count = 3): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  if (min === max) return [min];

  const rawStep = (max - min) / count;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const residual = rawStep / magnitude;
  let step =
    (residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 2.5 ? 2.5 : residual <= 5 ? 5 : 10) *
    magnitude;

  // Rounding out to whole steps can add an extra tick at each end. Widen the
  // step until the axis has at most `count + 1` lines.
  for (;;) {
    const start = Math.floor(min / step) * step;
    const end = Math.ceil(max / step) * step;
    const ticks: number[] = [];
    for (let value = start; value <= end + step / 2; value += step) {
      ticks.push(Number(value.toFixed(6)));
    }
    if (ticks.length <= count + 1) return ticks;
    step *= 2;
  }
}

function compactAmount(value: number): string {
  return Math.abs(value) >= 10000 ? `${Math.round(value / 1000)}k` : value.toFixed(0);
}

/** One "vs last month" style row: signed change, green up and red down. */
function ChangeRow({
  label,
  monthsBack,
  dash,
}: {
  label: string;
  monthsBack: number;
  /** Dash pattern of this row's line on the chart. */
  dash: string;
}) {
  const { change, isLoading, error } = useNetWorthChange(monthsBack);
  const { privacyMode } = usePrivacyMode();

  const rounded = change === undefined ? 0 : Math.round(change * 100) / 100;
  const ready = !isLoading && !error && change !== undefined;
  const color = !ready || rounded === 0
    ? "text-foreground"
    : rounded > 0
      ? "text-positive"
      : "text-negative";

  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="flex items-center gap-1.5">
        {label}
        <svg width="20" height="2" aria-hidden="true">
          <line x1="0" y1="1" x2="20" y2="1" stroke="currentColor" strokeDasharray={dash} />
        </svg>
      </span>
      {isLoading ? (
        <Skeleton className="h-4 w-20" />
      ) : (
        <span className={`text-sm font-medium ${color}`}>
          <PrivacyBlur blur={privacyMode}>
            {ready ? `${rounded > 0 ? "+" : rounded < 0 ? "-" : ""}${eur(rounded)}` : "—"}
          </PrivacyBlur>
        </span>
      )}
    </div>
  );
}

/**
 * Home's position block: what everything is worth, how it moved this month,
 * how fresh the figure is, and the trend it sits on.
 *
 * The chart is anchored to the fund total, so its last point is exactly the
 * number printed above it.
 */
export default function NetWorthCard() {
  const [timeRange, setTimeRange] = useState<TimeRange>("1y");
  const isDesktop = useIsDesktop();
  const [chartPreference, setChartPreference] = useState<boolean | null>(null);
  const chartOpen = chartPreference ?? isDesktop;
  const { privacyMode } = usePrivacyMode();

  const { totalBalanceEUR, isLoading: fundsLoading } = useFundCategories();

  const { buckets, isLoading: seriesLoading, error } = useNetWorthSeries(
    getStartDateForTimeRange(timeRange),
    BUCKET_BY_RANGE[timeRange]
  );

  // Past net worth is today's total minus the change since then, so these
  // lines agree with the "vs last month" and "vs last year" rows.
  const { change: monthChange } = useNetWorthChange(1);
  const { change: yearChange } = useNetWorthChange(12);
  const references = useMemo(() => {
    if (timeRange !== "1y") return [];
    const lines: { key: string; dash?: string; value: number }[] = [
      { key: "now", dash: REFERENCE_DASHES.now, value: totalBalanceEUR },
    ];
    if (monthChange !== undefined) {
      lines.push({ key: "lastMonth", dash: REFERENCE_DASHES.lastMonth, value: totalBalanceEUR - monthChange });
    }
    if (yearChange !== undefined) {
      lines.push({ key: "lastYear", dash: REFERENCE_DASHES.lastYear, value: totalBalanceEUR - yearChange });
    }
    return lines;
  }, [timeRange, totalBalanceEUR, monthChange, yearChange]);

  // Walk backwards from the fund total so the series ends on it exactly.
  // On 1Y only, `markers` also holds the points a month and a year back.
  const { series, markers } = useMemo(() => {
    const points: { date: string; balance: number }[] = [];
    let running = totalBalanceEUR;
    for (let i = buckets.length - 1; i >= 0; i -= 1) {
      points[i] = { date: buckets[i].date, balance: running };
      running -= buckets[i].delta;
    }

    const indices: number[] = [];
    if (timeRange === "1y") {
      for (const [monthsBack, change] of [[1, monthChange], [12, yearChange]] as const) {
        if (change === undefined) continue;
        const index = pinPoint(points, sameDayEarlier(monthsBack), totalBalanceEUR - change);
        if (index >= 0) indices.push(index);
      }
    }
    return { series: points, markers: indices.map((index) => points[index]) };
  }, [buckets, totalBalanceEUR, timeRange, monthChange, yearChange]);

  const xTicks = useMemo(
    () => xTicksFor(series, timeRange, isDesktop),
    [series, timeRange, isDesktop]
  );
  const yTicks = useMemo(() => {
    if (series.length === 0) return [];
    // The axis must reach the reference lines even outside the curve's values.
    const values = [
      ...series.map((point) => point.balance),
      ...references.map((line) => line.value),
    ];
    return niceTicks(Math.min(...values), Math.max(...values));
  }, [series, references]);

  const isLoading = fundsLoading || seriesLoading;

  return (
    <div className="bg-white dark:bg-gray-800 text-card-foreground rounded-2xl border shadow-sm p-4 sm:p-6 tabular-nums">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold m-0">Net worth</h3>
        <button
          onClick={() => setChartPreference(!chartOpen)}
          className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-accent hover:text-accent-foreground transition-colors"
          aria-label={chartOpen ? "Hide chart" : "Show chart"}
          aria-expanded={chartOpen}
        >
          {chartOpen ? (
            <ChevronUp className="w-4 h-4 text-muted-foreground" />
          ) : (
            <ChevronDown className="w-4 h-4 text-muted-foreground" />
          )}
        </button>
      </div>

      {fundsLoading ? (
        <div className="mt-3">
          <Skeleton className="h-8 w-40" />
        </div>
      ) : (
        <div className="mt-1">
          <span className="text-3xl font-semibold">
            <PrivacyBlur blur={privacyMode}>{eur(totalBalanceEUR)}</PrivacyBlur>
          </span>
        </div>
      )}

      <p className="mt-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>as of {todayLabel()}</span>
        <Link
          href="/protected/funds"
          className="font-medium text-foreground underline underline-offset-2 hover:text-muted-foreground"
        >
          View funds
        </Link>
      </p>

      <div className="mt-3 space-y-0.5 text-xs text-muted-foreground">
        <ChangeRow label="vs last month" monthsBack={1} dash={REFERENCE_DASHES.lastMonth} />
        <ChangeRow label="vs last year" monthsBack={12} dash={REFERENCE_DASHES.lastYear} />
      </div>

      {chartOpen && (error ? (
        <p className="mt-4 text-sm text-muted-foreground">
          Couldn&apos;t load the trend.
        </p>
      ) : isLoading ? (
        <Skeleton className="mt-4 h-60 w-full" />
      ) : series.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">
          No history in this range yet.
        </p>
      ) : (
        <>
          <div className="mt-3 flex gap-2" role="group" aria-label="Chart range">
            {(["1m", "1y", "5y", "all"] as TimeRange[]).map((range) => (
              <button
                key={range}
                onClick={() => setTimeRange(range)}
                aria-pressed={timeRange === range}
                aria-label={RANGE_LABELS[range]}
                className={`min-h-11 rounded-md border px-3 py-1.5 text-xs transition-colors ${
                  timeRange === range
                    ? "bg-primary text-primary-foreground border-primary"
                    : "border-border text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                }`}
              >
                {range === "all" ? "All" : range.toUpperCase()}
              </button>
            ))}
          </div>

          {/* Blur applied to the wrapper: the chart is a block, and this is the
              same 6px treatment PrivacyBlur gives the numbers. */}
          <div
            className="mt-4"
            role="img"
            aria-label={`Net worth trend, ${RANGE_LABELS[timeRange]}. Latest ${eur(
              series[series.length - 1].balance,
            )}.`}
            aria-hidden={privacyMode || undefined}
            style={
              privacyMode
                ? { filter: "blur(6px)", WebkitFilter: "blur(6px)" }
                : undefined
            }
          >
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={series} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <defs>
                  <linearGradient id="netWorthFill" x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor="hsl(var(--foreground))"
                      stopOpacity={0.08}
                    />
                    <stop
                      offset="100%"
                      stopColor="hsl(var(--foreground))"
                      stopOpacity={0}
                    />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  stroke="hsl(var(--border))"
                  strokeDasharray="2 4"
                  opacity={0.6}
                  vertical={false}
                />
                <XAxis
                  dataKey="date"
                  ticks={xTicks}
                  interval={0}
                  tickFormatter={tickFormatter(timeRange)}
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  tickFormatter={compactAmount}
                  tick={{ fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                  domain={
                    yTicks.length > 1
                      ? [yTicks[0], yTicks[yTicks.length - 1]]
                      : ["auto", "auto"]
                  }
                  ticks={yTicks.length > 1 ? yTicks : undefined}
                  allowDataOverflow={false}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const point = payload[0].payload as { date: string; balance: number };
                    return (
                      <div className="rounded-md border bg-background px-3 py-2 text-xs shadow-sm">
                        <div className="font-medium">{formatDay(point.date)}</div>
                        <div className="text-muted-foreground">
                          {eur(point.balance)}
                        </div>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="balance"
                  stroke="none"
                  fill="url(#netWorthFill)"
                  baseValue={yTicks[0] ?? 0}
                  dot={false}
                  activeDot={false}
                  isAnimationActive={false}
                />
                {references.map((line) => (
                  <ReferenceLine
                    key={line.key}
                    y={line.value}
                    stroke="hsl(var(--muted-foreground))"
                    strokeDasharray={line.dash}
                    ifOverflow="extendDomain"
                  />
                ))}
                <Line
                  type="monotone"
                  dataKey="balance"
                  stroke="hsl(var(--foreground))"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4 }}
                />
                {markers.map((point) => (
                  <ReferenceDot
                    key={point.date}
                    x={point.date}
                    y={point.balance}
                    r={3}
                    fill="hsl(var(--foreground))"
                    stroke="none"
                  />
                ))}
                <ReferenceDot
                  x={series[series.length - 1].date}
                  y={series[series.length - 1].balance}
                  r={3}
                  fill="hsl(var(--foreground))"
                  stroke="none"
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      ))}
    </div>
  );
}
