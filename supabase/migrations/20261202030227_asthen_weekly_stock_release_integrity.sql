-- Alinha o esquema de estoque semanal com BOT-ASTHEN 2.25.6.
-- A coluna é aditiva e preserva as reservas existentes.
alter table public.asthen_bot_stock_reservations
  add column if not exists released_at timestamptz;

create or replace function public.reserve_asthen_weekly_kit_stock(
  p_guild_id text, p_kit_id text, p_request_id text, p_week_start date
)
returns jsonb language plpgsql security invoker set search_path = ''
as $function$
declare
  v_existing_kit text;
  v_existing_week date;
  v_existing_released_at timestamptz;
  v_reserved_count integer;
  v_weekly_limit integer;
begin
  if coalesce(trim(p_guild_id), '') = ''
    or coalesce(trim(p_kit_id), '') = ''
    or coalesce(trim(p_request_id), '') = ''
    or length(p_request_id) > 128
    or p_week_start is null then
    raise exception 'guild_id, kit_id, request_id ou week_start inválido';
  end if;
  if extract(dow from p_week_start) <> 0 then
    raise exception 'week_start precisa ser um domingo';
  end if;
  insert into public.asthen_bot_stock_reservations (guild_id, request_id, kit_id, week_start)
  values (p_guild_id, p_request_id, p_kit_id, p_week_start)
  on conflict (guild_id, request_id) do nothing;
  if not found then
    select kit_id, week_start, released_at into v_existing_kit, v_existing_week, v_existing_released_at
    from public.asthen_bot_stock_reservations
    where guild_id = p_guild_id and request_id = p_request_id for update;
    if not found or v_existing_kit <> p_kit_id then
      return jsonb_build_object('ok', false, 'reason', 'request_conflict');
    end if;
    if v_existing_released_at is not null then
      return jsonb_build_object('ok', false, 'reason', 'reservation_released', 'week_start', v_existing_week);
    end if;
    select reserved_count, weekly_limit into v_reserved_count, v_weekly_limit
    from public.asthen_bot_weekly_stock
    where guild_id = p_guild_id and kit_id = p_kit_id and week_start = v_existing_week;
    return jsonb_build_object(
      'ok', true, 'already_reserved', true, 'week_start', v_existing_week,
      'reserved_count', coalesce(v_reserved_count, 1), 'weekly_limit', coalesce(v_weekly_limit, 10),
      'remaining', greatest(0, coalesce(v_weekly_limit, 10) - coalesce(v_reserved_count, 1))
    );
  end if;
  insert into public.asthen_bot_weekly_stock (guild_id, kit_id, week_start)
  values (p_guild_id, p_kit_id, p_week_start)
  on conflict (guild_id, kit_id, week_start) do nothing;
  update public.asthen_bot_weekly_stock
  set reserved_count = reserved_count + 1, updated_at = now()
  where guild_id = p_guild_id and kit_id = p_kit_id and week_start = p_week_start
    and reserved_count < weekly_limit
  returning reserved_count, weekly_limit into v_reserved_count, v_weekly_limit;
  if not found then
    delete from public.asthen_bot_stock_reservations
    where guild_id = p_guild_id and request_id = p_request_id and released_at is null;
    select reserved_count, weekly_limit into v_reserved_count, v_weekly_limit
    from public.asthen_bot_weekly_stock
    where guild_id = p_guild_id and kit_id = p_kit_id and week_start = p_week_start;
    return jsonb_build_object(
      'ok', false, 'reason', 'sold_out', 'week_start', p_week_start,
      'reserved_count', coalesce(v_reserved_count, 10), 'weekly_limit', coalesce(v_weekly_limit, 10),
      'remaining', 0
    );
  end if;
  return jsonb_build_object(
    'ok', true, 'already_reserved', false, 'week_start', p_week_start,
    'reserved_count', v_reserved_count, 'weekly_limit', v_weekly_limit,
    'remaining', greatest(0, v_weekly_limit - v_reserved_count)
  );
end;
$function$;

create or replace function public.release_asthen_weekly_kit_stock(
  p_guild_id text, p_request_id text
)
returns jsonb language plpgsql security invoker set search_path = ''
as $function$
declare
  v_kit_id text;
  v_week_start date;
  v_released_at timestamptz;
  v_reserved_count integer;
  v_weekly_limit integer;
begin
  if coalesce(trim(p_guild_id), '') = ''
    or coalesce(trim(p_request_id), '') = ''
    or length(p_request_id) > 128 then
    raise exception 'guild_id ou request_id inválido';
  end if;
  select kit_id, week_start, released_at into v_kit_id, v_week_start, v_released_at
  from public.asthen_bot_stock_reservations
  where guild_id = p_guild_id and request_id = p_request_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'reservation_not_found');
  end if;
  if v_released_at is not null then
    select reserved_count, weekly_limit into v_reserved_count, v_weekly_limit
    from public.asthen_bot_weekly_stock
    where guild_id = p_guild_id and kit_id = v_kit_id and week_start = v_week_start;
    return jsonb_build_object(
      'ok', true, 'already_released', true, 'week_start', v_week_start,
      'reserved_count', coalesce(v_reserved_count, 0), 'weekly_limit', coalesce(v_weekly_limit, 10),
      'remaining', greatest(0, coalesce(v_weekly_limit, 10) - coalesce(v_reserved_count, 0))
    );
  end if;
  select reserved_count, weekly_limit into v_reserved_count, v_weekly_limit
  from public.asthen_bot_weekly_stock
  where guild_id = p_guild_id and kit_id = v_kit_id and week_start = v_week_start
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'stock_row_not_found');
  end if;
  if v_reserved_count <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'stock_counter_inconsistent');
  end if;
  update public.asthen_bot_weekly_stock
  set reserved_count = reserved_count - 1, updated_at = now()
  where guild_id = p_guild_id and kit_id = v_kit_id and week_start = v_week_start
  returning reserved_count, weekly_limit into v_reserved_count, v_weekly_limit;
  update public.asthen_bot_stock_reservations set released_at = now()
  where guild_id = p_guild_id and request_id = p_request_id;
  return jsonb_build_object(
    'ok', true, 'already_released', false, 'week_start', v_week_start,
    'reserved_count', v_reserved_count, 'weekly_limit', v_weekly_limit,
    'remaining', greatest(0, v_weekly_limit - v_reserved_count)
  );
end;
$function$;

revoke all on function public.reserve_asthen_weekly_kit_stock(text, text, text, date)
  from public, anon, authenticated;
grant execute on function public.reserve_asthen_weekly_kit_stock(text, text, text, date)
  to service_role;

revoke all on function public.release_asthen_weekly_kit_stock(text, text)
  from public, anon, authenticated;
grant execute on function public.release_asthen_weekly_kit_stock(text, text)
  to service_role;
