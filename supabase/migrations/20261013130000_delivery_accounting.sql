-- New orders use the configured area tariff. Existing orders are unchanged.
create table if not exists jovick_rider_ops.delivery_tariffs (
  area text primary key,
  fee integer not null check (fee between 0 and 1000000),
  updated_at timestamptz not null default now()
);
-- Starting estimate per restaurant delivery. Adjust areas in the company desk.
insert into jovick_rider_ops.delivery_tariffs(area, fee) values ('*', 2000)
on conflict (area) do nothing;

create table if not exists jovick_rider_ops.checkout_quotes (
  customer_id uuid not null references public.profiles(id),
  area text not null,
  fee integer not null,
  expires_at timestamptz not null,
  primary key (customer_id, area)
);

create table if not exists jovick_rider_ops.order_accounts (
  order_id bigint primary key references public.orders(id),
  food_subtotal integer not null,
  jovick_commission integer not null,
  restaurant_due integer not null,
  delivery_due integer not null,
  collection_state text not null default 'uncollected'
    check (collection_state in ('uncollected','collected')),
  restaurant_paid_at timestamptz,
  delivery_paid_at timestamptz,
  collected_at timestamptz,
  created_at timestamptz not null default now()
);

create or replace function jovick_rider_ops.delivery_fee(p_area text)
returns integer language sql stable as $$
  select coalesce(
    (select fee from jovick_rider_ops.delivery_tariffs where area = lower(trim(p_area))),
    (select fee from jovick_rider_ops.delivery_tariffs where area = '*')
  );
$$;

create or replace function jovick_rider_ops.price_order()
returns trigger language plpgsql as $$
declare v_fee integer;
begin
  select fee into v_fee from jovick_rider_ops.checkout_quotes
    where customer_id = new.customer_id and area = lower(trim(new.delivery_area))
      and expires_at > now();
  if v_fee is null then raise exception 'Refresh the delivery quote before placing the order.'; end if;
  new.delivery_fee := v_fee;
  new.total := new.subtotal + v_fee;
  return new;
end;
$$;
create trigger jovick_price_order before insert on public.orders
  for each row execute function jovick_rider_ops.price_order();

create or replace function jovick_rider_ops.record_order_account()
returns trigger language plpgsql as $$
declare v_commission integer;
begin
  v_commission := round(new.subtotal::numeric * 0.10)::integer;
  insert into jovick_rider_ops.order_accounts
    (order_id, food_subtotal, jovick_commission, restaurant_due, delivery_due)
  values (new.id, new.subtotal, v_commission, new.subtotal - v_commission, new.delivery_fee);
  return new;
end;
$$;
create trigger jovick_record_order_account after insert on public.orders
  for each row execute function jovick_rider_ops.record_order_account();

-- A checkout can produce one order per restaurant.
create or replace function jovick_rider_ops.checkout_quote(
  p_actor uuid, p_area text, p_items jsonb
) returns jsonb language plpgsql as $$
declare v_count integer; v_fee integer;
begin
  if p_actor is null or coalesce(length(trim(p_area)),0) not between 1 and 100 then
    raise exception 'Choose a delivery area.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) not between 1 and 40 then
    raise exception 'Your bag is empty or too large.';
  end if;
  select count(distinct x.restaurant_id) into v_count
  from jsonb_array_elements(p_items) e
  cross join lateral (
    select m.restaurant_id from public.menu_items m
    where not (e ? 'preorder_request_id') and m.id = (e->>'id')::bigint and m.is_available
    union all
    select d.accepted_restaurant_id from public.dish_preorder_requests d
    where e ? 'preorder_request_id' and d.id = (e->>'preorder_request_id')::uuid
      and d.customer_id = p_actor and d.status = 'accepted'
  ) x;
  if v_count < 1 then raise exception 'No available meals in your bag.'; end if;
  v_fee := jovick_rider_ops.delivery_fee(p_area);
  if v_fee is null then raise exception 'Delivery pricing is unavailable.'; end if;
  insert into jovick_rider_ops.checkout_quotes(customer_id, area, fee, expires_at)
    values (p_actor, lower(trim(p_area)), v_fee, now() + interval '5 minutes')
    on conflict (customer_id, area) do update set fee = excluded.fee, expires_at = excluded.expires_at;
  return jsonb_build_object('deliveries', v_count, 'fee_per_delivery', v_fee, 'delivery_total', v_count * v_fee);
end;
$$;

create or replace function jovick_rider_ops.account_workspace()
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'tariffs', coalesce((select jsonb_agg(to_jsonb(t) order by t.area)
      from jovick_rider_ops.delivery_tariffs t), '[]'::jsonb),
    'accounts', coalesce((select jsonb_agg(to_jsonb(q) order by q.created_at desc)
      from (select a.*, o.order_number, o.status from jovick_rider_ops.order_accounts a
        join public.orders o on o.id = a.order_id order by a.created_at desc limit 100) q), '[]'::jsonb)
  );
$$;

create or replace function jovick_rider_ops.account_command(p_action text, p_args jsonb)
returns jsonb language plpgsql as $$
declare v_area text; v_fee integer; v_order bigint;
begin
  if p_action = 'tariff' then
    v_area := lower(trim(p_args->>'area'));
    v_fee := (p_args->>'fee')::integer;
    if coalesce(length(v_area),0) not between 1 and 100 or v_fee is null or v_fee not between 0 and 1000000 then
      raise exception 'Enter a valid area and fee.';
    end if;
    insert into jovick_rider_ops.delivery_tariffs(area, fee) values (v_area, v_fee)
      on conflict (area) do update set fee = excluded.fee, updated_at = now();
  elsif p_action in ('collect', 'restaurant_paid', 'delivery_paid') then
    v_order := (p_args->>'order_id')::bigint;
    if p_action = 'collect' then
      update jovick_rider_ops.order_accounts a set collection_state = 'collected', collected_at = now()
      from public.orders o where a.order_id = v_order and o.id = a.order_id
        and o.status = 'delivered' and a.collection_state = 'uncollected';
    elsif p_action = 'restaurant_paid' then
      update jovick_rider_ops.order_accounts a set restaurant_paid_at = now()
      from public.orders o where a.order_id = v_order and o.id = a.order_id
        and o.status = 'delivered' and a.collection_state = 'collected' and a.restaurant_paid_at is null;
    else
      update jovick_rider_ops.order_accounts a set delivery_paid_at = now()
      from public.orders o where a.order_id = v_order and o.id = a.order_id
        and o.status = 'delivered' and a.collection_state = 'collected' and a.delivery_paid_at is null;
    end if;
    if not found then raise exception 'This accounting action is unavailable.'; end if;
  else raise exception 'Unknown accounting action.';
  end if;
  return jsonb_build_object('ok', true);
end;
$$;
