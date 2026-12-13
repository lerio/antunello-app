-- 033_month_movers_reconcile.sql
--
-- Makes the home card's category list explain its headline. Before, the deltas
-- summed to something unrelated to "spent vs usual" because:
--   1. A category's typical month was averaged over only the months it had
--      spending in, so a category you skip most months got its full lumpy
--      amount as "usual" and showed a large negative delta when untouched.
--   2. Per-category median timings do not add up to the total's median timing.
-- Now each category's level is its window total over the window's month count
-- (empty months count as zero), which sums exactly to get_month_pace's level,
-- and the per-category timings are rescaled so the usual-by-today values sum to
-- get_month_pace's typical_spent_to_date. The deltas then sum to
-- spent_to_date - typical_spent_to_date.
--
-- Same signature and return type as before, so it is replaced in place.
-- Rollback: run 033_month_movers_reconcile_rollback.sql (restores 026's version).

create or replace function public.get_month_movers(
  p_user_id uuid,
  p_month date,
  p_tz text default 'UTC'
)
returns table (
  main_category text,
  sub_category text,
  spent_to_date numeric,
  typical_to_date numeric,
  delta numeric
)
language sql
stable
as $$
with v as (
  select
    date_trunc('month', p_month)::date as month_start,
    extract(day from as_of_date)::int as as_of_day,
    as_of_date
  from (
    select least(
      (now() at time zone p_tz)::date,
      (date_trunc('month', p_month) + interval '1 month' - interval '1 day')::date
    ) as as_of_date
  ) bounds
),
instances as (
  select
    (t.date at time zone p_tz)::date as instance_date,
    t.type::text as type,
    coalesce(t.eur_amount, t.amount) as eur,
    coalesce(t.main_category, 'Uncategorized') as main_category,
    t.sub_category as sub_category
  from public.transactions t
  where t.user_id = p_user_id
    and t.is_money_transfer = false
    and t.hide_from_totals is not true
    and t.split_across_year = false
    and coalesce(t.eur_amount, t.amount) is not null

  union all

  select
    least(
      (date_trunc('month', s.date at time zone p_tz) + (g.month_offset || ' month')::interval)::date
        + (extract(day from (s.date at time zone p_tz))::int - 1),
      (date_trunc('month', s.date at time zone p_tz) + ((g.month_offset + 1) || ' month')::interval
        - interval '1 day')::date
    ) as instance_date,
    s.type::text,
    case
      when g.month_offset = 0 then s.eur_amount - 11 * round(s.eur_amount / 12.0, 2)
      else round(s.eur_amount / 12.0, 2)
    end as eur,
    coalesce(s.main_category, 'Uncategorized'),
    s.sub_category
  from public.transactions s
  cross join generate_series(0, 11) as g(month_offset)
  where s.user_id = p_user_id
    and s.is_money_transfer = false
    and s.hide_from_totals is not true
    and s.split_across_year = true
    and s.eur_amount is not null
),
global_shape as (
  -- Fallback for categories with no shape history of their own.
  select (percentile_cont(0.5) within group (order by thru / total))::numeric as frac
  from (
    select
      date_trunc('month', i.instance_date)::date as month_start,
      sum(i.eur) as total,
      sum(case when extract(day from i.instance_date)::int <= v.as_of_day
               then i.eur else 0 end) as thru
    from instances i, v
    where i.type = 'expense'
      and i.instance_date >= (v.month_start - interval '12 months')::date
      and i.instance_date < v.month_start
    group by 1
  ) m
  where total > 0
),
category_shape as (
  -- Each category's own intra-month timing, so a rent-style lump on the 1st
  -- is not judged against a spending profile that peaks at month end.
  select
    m.main_category,
    m.sub_category,
    (percentile_cont(0.5) within group (order by m.thru / m.total))::numeric as frac
  from (
    select
      i.main_category,
      i.sub_category,
      date_trunc('month', i.instance_date)::date as month_start,
      sum(i.eur) as total,
      sum(case when extract(day from i.instance_date)::int <= v.as_of_day
               then i.eur else 0 end) as thru
    from instances i, v
    where i.type = 'expense'
      and i.instance_date >= (v.month_start - interval '12 months')::date
      and i.instance_date < v.month_start
    group by 1, 2, 3
  ) m
  where m.total > 0
  group by 1, 2
),
expense_months as (
  -- Every expense instance in the two level windows, tagged with its window.
  select
    i.main_category,
    i.sub_category,
    i.eur,
    date_trunc('month', i.instance_date)::date as month_start,
    case
      when i.instance_date >= (v.month_start - interval '6 months')::date
        then 'recent'
      else 'last_year'
    end as window_name
  from instances i, v
  where i.type = 'expense'
    and (i.instance_date >= (v.month_start - interval '6 months')::date
         and i.instance_date < v.month_start
      or i.instance_date >= (v.month_start - interval '18 months')::date
         and i.instance_date < (v.month_start - interval '12 months')::date)
),
window_sizes as (
  -- How many months each window has data for: the same denominator
  -- get_month_pace uses for its level.
  select window_name, count(distinct month_start) as n_months
  from expense_months
  group by 1
),
category_windows as (
  select main_category, sub_category, window_name, sum(eur) as total
  from expense_months
  group by 1, 2, 3
),
level as (
  -- A category's typical month is its window total divided by the window's
  -- month count, so months with no spending count as zero, and a window the
  -- category is absent from counts as zero rather than being skipped. The
  -- category levels therefore add up to get_month_pace's usual level exactly.
  select
    c.main_category,
    c.sub_category,
    avg(coalesce(cw.total, 0) / ws.n_months) as typical_month
  from (select distinct main_category, sub_category from category_windows) c
  cross join window_sizes ws
  left join category_windows cw
    on cw.main_category = c.main_category
   and cw.sub_category is not distinct from c.sub_category
   and cw.window_name = ws.window_name
  group by 1, 2
),
spent as (
  select
    i.main_category,
    i.sub_category,
    sum(i.eur) as spent_to_date
  from instances i, v
  where i.type = 'expense'
    and i.instance_date between v.month_start and v.as_of_date
  group by 1, 2
),
combined as (
  select
    coalesce(sp.main_category, lv.main_category) as main_category,
    coalesce(sp.sub_category, lv.sub_category) as sub_category,
    coalesce(sp.spent_to_date, 0) as spent_to_date,
    coalesce(lv.typical_month, 0) as typical_month
  from spent sp
  full outer join level lv
    on lv.main_category = sp.main_category
   and lv.sub_category is not distinct from sp.sub_category
),
shaped as (
  -- Each category's usual by this day, on its own timing.
  select
    c.main_category,
    c.sub_category,
    c.spent_to_date,
    c.typical_month,
    c.typical_month * coalesce(cs.frac, gs.frac, 0) as own_typical_to_date
  from combined c
  left join category_shape cs
    on cs.main_category = c.main_category
   and cs.sub_category is not distinct from c.sub_category
  cross join global_shape gs
),
calibration as (
  -- Medians do not add up, so the per-category timings are rescaled until the
  -- categories sum to the headline's usual-by-today (total level x total
  -- shape). Then the deltas sum to spent - usual, and explain the badge.
  select coalesce(
    (sum(sh.typical_month) * max(gs.frac)) / nullif(sum(sh.own_typical_to_date), 0),
    1
  ) as k
  from shaped sh
  cross join global_shape gs
)
select
  sh.main_category,
  sh.sub_category,
  sh.spent_to_date::numeric as spent_to_date,
  (sh.own_typical_to_date * cal.k)::numeric as typical_to_date,
  (sh.spent_to_date - sh.own_typical_to_date * cal.k)::numeric as delta
from shaped sh
cross join calibration cal
order by delta desc
$$;

comment on function public.get_month_movers(uuid, date, text) is
  'Per main/sub category delta between month-to-date spending and a typical month at the same point. Category levels count empty months as zero and sum to get_month_pace''s usual level; category timings are rescaled so the usual-by-today values sum to get_month_pace''s typical_spent_to_date, which makes the deltas sum to spent - usual. Ordered by delta descending; the client takes the extremes.';
