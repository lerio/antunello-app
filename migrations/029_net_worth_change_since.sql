-- 029_net_worth_change_since.sql
--
-- Net worth change since a date, for the Home card's "vs last month" and
-- "vs last year" rows.
--
-- This is the real movement of money in the funds, so it mirrors
-- get_fund_balances (which produces the total printed above those rows):
--  - every transaction counts once, at its full amount on its actual date;
--    split_across_year rows are NOT expanded into monthly slices, because the
--    cash left the account in one go;
--  - hidden (hide_from_totals) rows are included, as in the total;
--  - money transfers are excluded: they net to zero across funds;
--  - no upper date bound, as the total has none.
--
-- get_net_worth_series is untouched: the trend chart still uses it.
create or replace function public.get_net_worth_change_since(
  p_user_id uuid,
  p_from date,
  p_tz text default 'UTC'
)
returns numeric
language sql
stable
as $$
  select coalesce(sum(
    case when t.type = 'income'
      then coalesce(t.eur_amount, t.amount)
      else -coalesce(t.eur_amount, t.amount)
    end
  ), 0)::numeric
  from public.transactions t
  where t.user_id = p_user_id
    and t.is_money_transfer is not true
    and coalesce(t.eur_amount, t.amount) is not null
    and (t.date at time zone p_tz)::date >= p_from
$$;

comment on function public.get_net_worth_change_since(uuid, date, text) is
  'Income minus expenses in EUR from p_from onwards, at full amounts on actual dates (no split expansion), including hidden rows and excluding money transfers. Matches the fund total, so total minus this is the net worth the day before p_from.';
