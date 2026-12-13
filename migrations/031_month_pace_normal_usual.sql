-- 031_month_pace_normal_usual.sql
--
-- Adds `typical_normal_spent_to_date`: the "usual" by this day of month for
-- normal expenses only (split-across-year instances excluded), computed with
-- exactly the same rules as `typical_spent_to_date` — average of the last 6
-- complete months and the same 6 months a year earlier, scaled by the median
-- intra-month shape — but over normal expenses alone. The home card compares
-- this month's normal expenses against it.
--
-- The return type changes, so the function is dropped rather than replaced.
-- Rollback: drop function public.get_month_pace(uuid, date, text); then re-run 026.

drop function if exists public.get_month_pace(uuid, date, text);

create or replace function public.get_month_pace(
  p_user_id uuid,
  p_month date,
  p_tz text default 'UTC'
)
returns table (
  month_start date,
  as_of_date date,
  spent_to_date numeric,
  split_spent_to_date numeric,
  net_to_date numeric,
  prev_month_net_to_day numeric,
  typical_spent_to_date numeric,
  typical_normal_spent_to_date numeric,
  prior_30d_net numeric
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
  -- Regular transactions: one instance, on their own local date.
  select
    (t.date at time zone p_tz)::date as instance_date,
    t.type::text as type,
    coalesce(t.eur_amount, t.amount) as eur,
    false as is_split
  from public.transactions t
  where t.user_id = p_user_id
    and t.is_money_transfer = false
    and t.hide_from_totals is not true
    and t.split_across_year = false
    and coalesce(t.eur_amount, t.amount) is not null

  union all

  -- Split sources: twelve monthly instances, remainder in the source month,
  -- each dated on the source's local day-of-month clamped to month end.
  select
    least(
      (date_trunc('month', s.date at time zone p_tz) + (g.month_offset || ' month')::interval)::date
        + (extract(day from (s.date at time zone p_tz))::int - 1),
      (date_trunc('month', s.date at time zone p_tz) + ((g.month_offset + 1) || ' month')::interval
        - interval '1 day')::date
    ) as instance_date,
    s.type::text as type,
    case
      when g.month_offset = 0 then s.eur_amount - 11 * round(s.eur_amount / 12.0, 2)
      else round(s.eur_amount / 12.0, 2)
    end as eur,
    true as is_split
  from public.transactions s
  cross join generate_series(0, 11) as g(month_offset)
  where s.user_id = p_user_id
    and s.is_money_transfer = false
    and s.hide_from_totals is not true
    and s.split_across_year = true
    and s.eur_amount is not null
),
recent as (
  -- The trailing 18 complete months of expenses: six for the recent level,
  -- six more a year earlier for the same-season level, and the last twelve
  -- for the shape. Income is not part of any figure this function returns.
  select
    date_trunc('month', i.instance_date)::date as month_start,
    sum(i.eur) as total,
    sum(case when extract(day from i.instance_date)::int <= v.as_of_day
             then i.eur else 0 end) as thru,
    sum(case when not i.is_split then i.eur else 0 end) as normal_total,
    sum(case when not i.is_split
              and extract(day from i.instance_date)::int <= v.as_of_day
             then i.eur else 0 end) as normal_thru
  from instances i, v
  where i.type = 'expense'
    and i.instance_date >= (v.month_start - interval '18 months')::date
    and i.instance_date < v.month_start
  group by 1
),
level as (
  -- "Usual" is the average of two averages: the last six complete months,
  -- and the same six calendar months a year earlier. Only windows that have
  -- data are averaged, so a half-empty history does not halve the level.
  select
    (select avg(w.window_avg)
     from (
       select avg(m.total) as window_avg
       from recent m, v
       where m.month_start >= (v.month_start - interval '6 months')::date
       union all
       select avg(m.total)
       from recent m, v
       where m.month_start >= (v.month_start - interval '18 months')::date
         and m.month_start <  (v.month_start - interval '12 months')::date
     ) w)::numeric as usual_expenses,
    (select avg(w.window_avg)
     from (
       select avg(m.normal_total) as window_avg
       from recent m, v
       where m.month_start >= (v.month_start - interval '6 months')::date
       union all
       select avg(m.normal_total)
       from recent m, v
       where m.month_start >= (v.month_start - interval '18 months')::date
         and m.month_start <  (v.month_start - interval '12 months')::date
     ) w)::numeric as usual_normal_expenses
),
shape as (
  -- Median share of a month's spending completed by this day of month.
  select
    (percentile_cont(0.5) within group (order by m.thru / m.total)
      filter (where m.total > 0))::numeric as frac,
    (percentile_cont(0.5) within group (order by m.normal_thru / m.normal_total)
      filter (where m.normal_total > 0))::numeric as normal_frac
  from recent m, v
  where m.month_start >= (v.month_start - interval '12 months')::date
),
to_date_totals as (
  select
    coalesce(sum(case when i.type = 'expense' then i.eur else 0 end), 0)::numeric
      as spent_to_date,
    coalesce(sum(case when i.type = 'expense' and i.is_split then i.eur else 0 end), 0)::numeric
      as split_spent_to_date,
    coalesce(sum(case when i.type = 'income' then i.eur else -i.eur end), 0)::numeric
      as net_to_date
  from instances i, v
  where i.instance_date between v.month_start and v.as_of_date
),
prev_month as (
  -- The same day of the previous month: that month's first day plus as many
  -- days as have elapsed here, clamped to the previous month's own end.
  select coalesce(sum(
    case when i.type = 'income' then i.eur else -i.eur end
  ), 0)::numeric as net_to_day
  from instances i, v
  where i.instance_date between (v.month_start - interval '1 month')::date
    and least(
      (v.month_start - interval '1 month')::date + (v.as_of_day - 1),
      (v.month_start - interval '1 day')::date
    )
),
prior30 as (
  -- The 30 complete days ending yesterday; today is still partial.
  select coalesce(sum(
    case when i.type = 'income' then i.eur else -i.eur end
  ), 0)::numeric as prior_30d_net
  from instances i, v
  where i.instance_date between (v.as_of_date - 30) and (v.as_of_date - 1)
)
select
  v.month_start,
  v.as_of_date,
  t.spent_to_date,
  t.split_spent_to_date,
  t.net_to_date,
  pm.net_to_day as prev_month_net_to_day,
  (l.usual_expenses * sh.frac)::numeric as typical_spent_to_date,
  (l.usual_normal_expenses * sh.normal_frac)::numeric as typical_normal_spent_to_date,
  p.prior_30d_net
from v, to_date_totals t, prev_month pm, level l, shape sh, prior30 p
$$;

comment on function public.get_month_pace(uuid, date, text) is
  'Month-to-date spending (total and split-across-year share) and net, the same net for the previous month to the same day, and the typical spending by this day of month (average of the last 6 months and the same 6 months a year earlier, scaled by the median intra-month shape; also the same for normal, non-split expenses only). Excludes money transfers and hidden rows; dates are attributed in p_tz.';

