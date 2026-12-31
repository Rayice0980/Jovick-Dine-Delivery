create table if not exists jovick_rider_ops.push_devices (
  rider_id uuid primary key references jovick_rider_ops.riders(id),
  token text not null unique,
  updated_at timestamptz not null default now()
);
create table if not exists jovick_rider_ops.push_outbox (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders(id),
  rider_id uuid not null references jovick_rider_ops.riders(id),
  offered_at timestamptz not null,
  sent_at timestamptz,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  unique(order_id, offered_at)
);
create or replace function jovick_rider_ops.queue_offer()
returns trigger language plpgsql as $$
begin
  if new.status = 'offered' and new.rider_id is not null then
    insert into jovick_rider_ops.push_outbox(order_id, rider_id, offered_at)
    values (new.order_id, new.rider_id, new.offered_at)
    on conflict (order_id, offered_at) do nothing;
  end if;
  return new;
end;
$$;
create trigger jovick_queue_offer after insert or update of status, offered_at on jovick_rider_ops.deliveries
  for each row execute function jovick_rider_ops.queue_offer();
