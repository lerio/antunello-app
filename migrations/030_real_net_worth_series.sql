-- 030_real_net_worth_series.sql
--
-- The net worth trend should follow real money in the funds, like the total it
-- is anchored to (get_fund_balances) and the vs last month/year rows (029).
--
-- get_net_worth_series (017/019) expands split_across_year transactions into 12
-- monthly slices and drops the future ones, so a 1,200 EUR yearly expense paid
-- on 1 Jan showed as ~100 EUR of decline per month. The cash left the account
-- in one go.
--
-- This variant counts every transaction once, at its full amount on its actual
-- date. Hidden rows are included (as in the total); money transfers are
-- excluded (they net to zero across funds). Buckets stop at today, as before.
--
-- get_net_worth_series is left in place, unused by the clients.
create or replace function public.get_real_net_worth_series(
  p_user_id uuid,
  p_from date,
  p_bucket text default 'month',
  p_tz text default 'UTC'
)
returns table (bucket_start date, delta numeric)
language sql
stable
as $$
with v as (
  select (now() at time zone p_tz)::date as as_of_date
),
instances as (
  select
    (t.date at time zone p_tz)::date as instance_date,
    case when t.type = 'income'
      then coalesce(t.eur_amount, t.amount)
      else -coalesce(t.eur_amount, t.amount)
    end as delta
  from public.transactions t
  where t.user_id = p_user_id
    and t.is_money_transfer is not true
    and coalesce(t.eur_amount, t.amount) is not null
)
select
  case p_bucket
    when 'day' then i.instance_date
    when 'week' then date_trunc('week', i.instance_date)::date
    else date_trunc('month', i.instance_date)::date
  end as bucket_start,
  sum(i.delta)::numeric as delta
from instances i, v
where i.instance_date >= p_from
  and i.instance_date <= v.as_of_date
group by 1
order by 1
$$;

comment on function public.get_real_net_worth_series(uuid, date, text, text) is
  'Per-bucket income-minus-expense deltas in EUR at full amounts on actual dates (no split expansion), including hidden rows and excluding money transfers. The client anchors the series to the current fund total and walks backwards. p_bucket is day, week (Monday) or month.';
