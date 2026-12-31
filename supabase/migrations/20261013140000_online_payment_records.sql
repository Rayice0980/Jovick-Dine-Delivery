create table if not exists jovick_rider_ops.payment_attempts (
  order_id bigint primary key references public.orders(id),
  customer_id uuid not null references public.profiles(id),
  reference text not null unique default ('jovick-' || gen_random_uuid()::text),
  amount_kobo bigint not null,
  provider_mode text not null check (provider_mode in ('test','live')),
  checkout_url text,
  provider_fee_kobo bigint,
  needs_review boolean not null default false,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create or replace function jovick_rider_ops.payment_record(
  p_actor uuid, p_order bigint, p_action text, p_details jsonb default '{}'::jsonb
) returns jsonb language plpgsql as $$
declare a jovick_rider_ops.payment_attempts%rowtype; v_total integer; v_status text;
begin
  select total, status into v_total, v_status from public.orders
    where id = p_order and customer_id = p_actor for update;
  if not found then raise exception 'Order not found.'; end if;
  if p_action = 'start' then
    if v_status not in ('confirmed','preparing','out_for_delivery') or not exists (
      select 1 from jovick_rider_ops.order_accounts where order_id = p_order and collection_state = 'uncollected'
    ) then raise exception 'This order cannot be paid online.'; end if;
    if coalesce(p_details->>'mode','') not in ('test','live') then raise exception 'Invalid payment mode.'; end if;
    insert into jovick_rider_ops.payment_attempts(order_id, customer_id, amount_kobo, provider_mode)
      values (p_order, p_actor, v_total::bigint * 100, p_details->>'mode')
      on conflict (order_id) do nothing;
  end if;
  select * into a from jovick_rider_ops.payment_attempts
    where order_id = p_order and customer_id = p_actor for update;
  if not found then raise exception 'No online payment has been started.'; end if;
  if p_action = 'start' and a.provider_mode <> p_details->>'mode' then
    raise exception 'This order was started in a different payment mode.';
  end if;
  if p_action = 'initialized' then
    update jovick_rider_ops.payment_attempts set checkout_url = p_details->>'url' where order_id = p_order;
  elsif p_action = 'paid' then
    if (p_details->>'reference') is distinct from a.reference
       or (p_details->>'amount_kobo')::bigint is distinct from a.amount_kobo
       or (p_details->>'mode') is distinct from a.provider_mode then
      raise exception 'Payment amount does not match the order.';
    end if;
    update jovick_rider_ops.payment_attempts set paid_at = coalesce(paid_at, now()),
      needs_review = needs_review or v_status = 'cancelled' or
        (a.paid_at is null and exists (select 1 from jovick_rider_ops.order_accounts
          where order_id = p_order and collection_state = 'collected')),
      provider_fee_kobo = coalesce(provider_fee_kobo, (p_details->>'fee_kobo')::bigint)
      where order_id = p_order;
    if a.provider_mode = 'live' then
      update jovick_rider_ops.order_accounts set collection_state = 'collected',
        collected_at = coalesce(collected_at, now()) where order_id = p_order;
    end if;
  elsif p_action not in ('start','status') then raise exception 'Unknown payment action.';
  end if;
  select * into a from jovick_rider_ops.payment_attempts where order_id = p_order;
  return jsonb_build_object('reference', a.reference, 'amount_kobo', a.amount_kobo,
    'url', a.checkout_url, 'paid', a.paid_at is not null, 'mode', a.provider_mode, 'needs_review', a.needs_review);
end;
$$;

create or replace function jovick_rider_ops.account_workspace()
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'tariffs', coalesce((select jsonb_agg(to_jsonb(t) order by t.area)
      from jovick_rider_ops.delivery_tariffs t), '[]'::jsonb),
    'accounts', coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc)
      from (select a.*, o.order_number, o.status, p.reference as payment_reference,
        p.paid_at as online_paid_at, p.needs_review, p.provider_mode, p.provider_fee_kobo
        from jovick_rider_ops.order_accounts a join public.orders o on o.id = a.order_id
        left join jovick_rider_ops.payment_attempts p on p.order_id = a.order_id
        order by a.created_at desc limit 100) q), '[]'::jsonb)
  );
$$;
