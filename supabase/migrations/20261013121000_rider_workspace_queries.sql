-- Internal read model for the rider service.
create or replace function jovick_rider_ops.workspace(p_actor uuid, p_view text)
returns jsonb
language plpgsql
as $$
declare
  v_result jsonb;
begin
  if p_actor is null then raise exception 'An account is required.'; end if;
  if p_view = 'rider' then
    select jsonb_build_object(
      'rider', (
        select jsonb_build_object(
          'id', r.id, 'name', p.full_name, 'phone', r.phone, 'area', r.area, 'approval', r.approval,
          'online', r.online, 'bike_reference', b.reference,
          'busy', exists (select 1 from jovick_rider_ops.deliveries d
            where d.rider_id = r.id and d.status in ('offered','accepted','picked_up','issue'))
        )
        from jovick_rider_ops.riders r
        join public.profiles p on p.id = r.id
        left join jovick_rider_ops.bikes b on b.rider_id = r.id
        where r.id = p_actor
      ),
      'deliveries', coalesce((
        select jsonb_agg(to_jsonb(q) order by q.updated_at desc)
        from (
          select d.order_id, o.order_number, d.status, d.updated_at,
            o.delivery_address as destination, o.customer_phone as phone,
            pickup.address as pickup
          from jovick_rider_ops.deliveries d
          join public.orders o on o.id = d.order_id
          left join lateral (
            select string_agg(distinct r.business_address, ' / ') as address
            from public.order_items oi join public.restaurants r on r.id = oi.restaurant_id
            where oi.order_id = o.id
          ) pickup on true
          where d.rider_id = p_actor
          order by d.updated_at desc limit 100
        ) q
      ), '[]'::jsonb)
    ) into v_result;
  elsif p_view = 'company' then
    select jsonb_build_object(
      'riders', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', r.id, 'name', p.full_name, 'phone', r.phone, 'area', r.area, 'approval', r.approval,
          'online', r.online, 'bike_reference', b.reference,
          'busy', exists (select 1 from jovick_rider_ops.deliveries d
            where d.rider_id = r.id and d.status in ('offered','accepted','picked_up','issue')),
          'location', case when r.online and r.location_at > now() - interval '2 minutes'
            then jsonb_build_object('lat', r.lat, 'lng', r.lng, 'updated_at', r.location_at)
            else null end
        ) order by r.applied_at desc)
        from jovick_rider_ops.riders r join public.profiles p on p.id = r.id
        left join jovick_rider_ops.bikes b on b.rider_id = r.id
      ), '[]'::jsonb),
      'bikes', coalesce((
        select jsonb_agg(to_jsonb(b) order by b.reference) from jovick_rider_ops.bikes b
      ), '[]'::jsonb),
      'orders', coalesce((
        select jsonb_agg(to_jsonb(q) order by q.created_at desc)
        from (
          select o.id as order_id, o.order_number, o.created_at,
            coalesce(d.status, o.status) as status, d.rider_id,
            o.delivery_address as destination, o.customer_phone as phone,
            pickup.address as pickup,
            (o.status in ('confirmed','preparing','out_for_delivery')
              and (d.order_id is null or d.status = 'queued')) as dispatchable
          from public.orders o
          left join jovick_rider_ops.deliveries d on d.order_id = o.id
          left join lateral (
            select string_agg(distinct r.business_address, ' / ') as address
            from public.order_items oi join public.restaurants r on r.id = oi.restaurant_id
            where oi.order_id = o.id
          ) pickup on true
          where o.status in ('confirmed','preparing','out_for_delivery') or d.order_id is not null
          order by o.created_at desc limit 100
        ) q
      ), '[]'::jsonb)
    ) into v_result;
  else
    raise exception 'Unknown workspace.';
  end if;
  return v_result;
end;
$$;
