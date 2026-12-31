-- Internal persistence for the rider service. This schema is not a
-- PostgREST API. A trusted service must call the command function.
create schema if not exists jovick_rider_ops;

create table if not exists jovick_rider_ops.riders (
  id uuid primary key references public.profiles(id),
  phone text not null,
  area text not null,
  approval text not null default 'pending'
    check (approval in ('pending', 'approved', 'rejected')),
  online boolean not null default false,
  applied_at timestamptz not null default now(),
  reviewed_at timestamptz,
  lat double precision,
  lng double precision,
  location_at timestamptz,
  check ((lat is null and lng is null and location_at is null) or
         (lat is not null and lng is not null and location_at is not null
          and lat between -90 and 90 and lng between -180 and 180))
);

create table if not exists jovick_rider_ops.bikes (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  model text not null,
  rider_id uuid unique references jovick_rider_ops.riders(id)
);

create table if not exists jovick_rider_ops.deliveries (
  order_id bigint primary key references public.orders(id),
  rider_id uuid references jovick_rider_ops.riders(id),
  status text not null check (status in
    ('offered','accepted','picked_up','delivered','issue','cancelled','queued')),
  previous_status text,
  issue_note text,
  updated_at timestamptz not null default now(),
  offered_at timestamptz,
  accepted_at timestamptz,
  picked_up_at timestamptz,
  delivered_at timestamptz
);
create unique index if not exists rider_one_active_delivery
  on jovick_rider_ops.deliveries(rider_id)
  where status in ('offered','accepted','picked_up','issue');

-- Internal command dispatcher. Its caller supplies the current account ID
-- and is responsible for deciding which company or rider command to invoke.
create or replace function jovick_rider_ops.command(
  p_actor uuid, p_action text, p_args jsonb default '{}'::jsonb
) returns jsonb
language plpgsql
as $$
declare
  v_id uuid;
  v_bike uuid;
  v_order bigint;
  v_status text;
  v_previous text;
  v_order_status text;
  v_rider uuid;
  v_note text;
begin
  if p_actor is null then raise exception 'An account is required.'; end if;
  case p_action
  when 'apply' then
    if length(trim(coalesce(p_args->>'phone',''))) not between 10 and 20
       or length(trim(coalesce(p_args->>'area',''))) not between 2 and 200 then
      raise exception 'Enter a phone number and preferred area.';
    end if;
    insert into jovick_rider_ops.riders(id, phone, area)
      values (p_actor, trim(p_args->>'phone'), trim(p_args->>'area'));
  when 'review' then
    v_id := (p_args->>'rider_id')::uuid;
    if coalesce(p_args->>'decision','') not in ('approved','rejected') then
      raise exception 'Choose a review decision.';
    end if;
    update jovick_rider_ops.riders set approval = p_args->>'decision', reviewed_at = now()
      where id = v_id and approval = 'pending';
    if not found then raise exception 'Application is not pending.'; end if;
  when 'add_bike' then
    if length(trim(coalesce(p_args->>'reference',''))) not between 1 and 40
       or length(trim(coalesce(p_args->>'model',''))) not between 1 and 200 then
      raise exception 'Enter a bike reference and model.';
    end if;
    insert into jovick_rider_ops.bikes(reference, model)
      values (upper(trim(p_args->>'reference')), trim(p_args->>'model'));
  when 'assign_bike' then
    v_id := (p_args->>'rider_id')::uuid;
    v_bike := (p_args->>'bike_id')::uuid;
    perform 1 from jovick_rider_ops.riders
      where id = v_id and approval = 'approved' and not online for update;
    if not found then raise exception 'Choose an approved off-shift rider.'; end if;
    if exists (select 1 from jovick_rider_ops.bikes where rider_id = v_id)
       or exists (select 1 from jovick_rider_ops.deliveries where rider_id = v_id
                  and status in ('offered','accepted','picked_up','issue')) then
      raise exception 'Rider already has an assignment.';
    end if;
    update jovick_rider_ops.bikes set rider_id = v_id where id = v_bike and rider_id is null;
    if not found then raise exception 'Bike is unavailable.'; end if;
  when 'shift' then
    if jsonb_typeof(p_args->'online') is distinct from 'boolean' then
      raise exception 'Choose a shift status.';
    end if;
    perform 1 from jovick_rider_ops.riders where id = p_actor and approval = 'approved' for update;
    if not found then raise exception 'An approved rider is required.'; end if;
    if (p_args->>'online')::boolean then
      if not exists (select 1 from jovick_rider_ops.bikes where rider_id = p_actor) then
        raise exception 'A company bike is required.';
      end if;
    elsif exists (select 1 from jovick_rider_ops.deliveries where rider_id = p_actor
                  and status in ('offered','accepted','picked_up','issue')) then
      raise exception 'Finish the active delivery first.';
    end if;
    update jovick_rider_ops.riders set online = (p_args->>'online')::boolean,
      lat = null, lng = null, location_at = null where id = p_actor;
  when 'assign_order' then
    v_order := (p_args->>'order_id')::bigint;
    v_rider := (p_args->>'rider_id')::uuid;
    perform 1 from jovick_rider_ops.riders r where r.id = v_rider
      and r.approval = 'approved' and r.online
      and exists (select 1 from jovick_rider_ops.bikes b where b.rider_id = r.id) for update;
    if not found then raise exception 'Choose an available rider.'; end if;
    select status into v_order_status from public.orders where id = v_order for update;
    if not found or v_order_status not in ('confirmed','preparing','out_for_delivery') then
      raise exception 'Order is not ready for dispatch.';
    end if;
    insert into jovick_rider_ops.deliveries as existing(order_id, rider_id, status, offered_at)
      values (v_order, v_rider, 'offered', now())
      on conflict (order_id) do update set rider_id = excluded.rider_id,
        status = 'offered', offered_at = now(), updated_at = now(),
        previous_status = null, issue_note = null
      where existing.status = 'queued';
    if not found then raise exception 'Order already has a delivery assignment.'; end if;
  when 'update_delivery' then
    v_order := (p_args->>'order_id')::bigint;
    select status into v_order_status from public.orders where id = v_order for update;
    select status, rider_id, previous_status into v_status, v_rider, v_previous
      from jovick_rider_ops.deliveries where order_id = v_order for update;
    if not found or v_order_status in ('cancelled','delivered') then
      raise exception 'Delivery is unavailable.';
    end if;
    v_note := trim(coalesce(p_args->>'note',''));
    case p_args->>'status'
    when 'accepted' then
      if v_rider is distinct from p_actor or v_status <> 'offered' then raise exception 'Invalid transition.'; end if;
      update jovick_rider_ops.deliveries set status = 'accepted', accepted_at = now(), updated_at = now() where order_id = v_order;
    when 'declined' then
      if v_rider is distinct from p_actor or v_status <> 'offered' then raise exception 'Invalid transition.'; end if;
      update jovick_rider_ops.deliveries set status = 'queued', rider_id = null, updated_at = now() where order_id = v_order;
    when 'picked_up' then
      if v_rider is distinct from p_actor or v_status <> 'accepted' then raise exception 'Invalid transition.'; end if;
      update jovick_rider_ops.deliveries set status = 'picked_up', picked_up_at = now(), updated_at = now() where order_id = v_order;
      update public.orders set status = 'out_for_delivery', updated_at = now() where id = v_order;
    when 'delivered' then
      if v_rider is distinct from p_actor or v_status <> 'picked_up' then raise exception 'Invalid transition.'; end if;
      update jovick_rider_ops.deliveries set status = 'delivered', delivered_at = now(), updated_at = now() where order_id = v_order;
      update public.orders set status = 'delivered', updated_at = now() where id = v_order;
    when 'issue' then
      if v_rider is distinct from p_actor or v_status not in ('accepted','picked_up')
         or length(v_note) not between 1 and 300 then raise exception 'Invalid issue.'; end if;
      update jovick_rider_ops.deliveries set previous_status = status, status = 'issue',
        issue_note = v_note, updated_at = now() where order_id = v_order;
    when 'resume' then
      if v_status <> 'issue' or coalesce(v_previous,'') not in ('accepted','picked_up') then raise exception 'Invalid transition.'; end if;
      update jovick_rider_ops.deliveries set status = v_previous, previous_status = null,
        updated_at = now() where order_id = v_order;
    when 'cancelled' then
      if v_status <> 'issue' then raise exception 'Invalid transition.'; end if;
      update jovick_rider_ops.deliveries set status = 'cancelled', updated_at = now() where order_id = v_order;
      update public.orders set status = 'cancelled', updated_at = now() where id = v_order;
    else raise exception 'Unknown delivery transition.';
    end case;
  when 'location' then
    if (p_args->>'lat') is null or (p_args->>'lng') is null then raise exception 'Location required.'; end if;
    update jovick_rider_ops.riders set lat = (p_args->>'lat')::double precision,
      lng = (p_args->>'lng')::double precision, location_at = now()
      where id = p_actor and online and approval = 'approved';
    if not found then raise exception 'An online shift is required.'; end if;
  when 'stop_location' then
    update jovick_rider_ops.riders set lat = null, lng = null, location_at = null where id = p_actor;
  else raise exception 'Unknown rider command.';
  end case;
  return jsonb_build_object('ok', true);
end;
$$;
