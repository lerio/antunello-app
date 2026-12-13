"use client";

import useSWR from "swr";
import { createClient } from "@/utils/supabase/client";
import { dayAfterSameDayEarlier } from "@/utils/time-range";

/**
 * Net worth change since the same day `monthsBack` months ago.
 *
 * Net worth then = today's total minus every real transaction after that day,
 * so the difference is their sum (full amounts, hidden included, no split
 * expansion) from the following day on — see `get_net_worth_change_since`.
 *
 * @param monthsBack - 1 for "vs last month", 12 for "vs last year"
 */
export function useNetWorthChange(monthsBack: number) {
  const supabase = createClient();

  const { data, error, isLoading } = useSWR<number>(
    ["net-worth-change", monthsBack],
    async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const userId = session?.user?.id;
      if (!userId) return 0;

      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());

      const { data: total, error: rpcError } = await supabase.rpc("get_net_worth_change_since", {
        p_user_id: userId,
        p_from: dayAfterSameDayEarlier(today, monthsBack),
        p_tz: timeZone,
      });
      if (rpcError) throw rpcError;

      return Number(total) || 0;
    }
  );

  return { change: data, isLoading, error };
}
