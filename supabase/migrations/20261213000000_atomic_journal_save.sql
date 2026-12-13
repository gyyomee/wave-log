begin;

-- A receipt survives deletion of its session, but not deletion of its owner.
create table public.journal_mutation_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  session_id uuid not null,
  fingerprint bytea not null check (octet_length(fingerprint)=32),
  primary key (user_id,request_id)
);
alter table public.journal_mutation_receipts enable row level security;
revoke all on public.journal_mutation_receipts from public,anon,authenticated;
grant select,insert on public.journal_mutation_receipts to authenticated;
create policy journal_receipt_select on public.journal_mutation_receipts for select to authenticated
  using ((select auth.uid())=user_id);
create policy journal_receipt_insert on public.journal_mutation_receipts for insert to authenticated
  with check ((select auth.uid())=user_id);

create function public.save_surf_journal(p_request_id uuid,p_session_id uuid,p_create boolean,p_session jsonb,
  p_conditions jsonb,p_spot jsonb,p_board text,p_wetsuit text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  owner_id uuid := auth.uid();
  fingerprint_value bytea;
  inserted integer;
  receipt public.journal_mutation_receipts;
  body public.surf_sessions;
  saved public.surf_sessions;
  beach public.surf_spots;
  env public.surf_session_conditions;
  gear jsonb := '[]'::jsonb;
  gear_count integer;
  replayed boolean;
  spot_data jsonb;
begin
  if owner_id is null then raise exception using errcode='42501',message='Authentication required'; end if;
  if p_request_id is null or p_session_id is null or p_create is null
    or jsonb_typeof(p_session) is distinct from 'object'
    or not (p_session ?& array['spot_id','started_at','ended_at','session_timezone','board_name','overall_rating','wave_rating','crowd_level','notes'])
    or (p_conditions is not null and jsonb_typeof(p_conditions) is distinct from 'object')
    or (p_spot is not null and (jsonb_typeof(p_spot) is distinct from 'object'
      or coalesce(p_spot->>'action','') not in ('create','update') or jsonb_typeof(p_spot->'values') is distinct from 'object')) then
    raise exception using errcode='22023',message='Invalid journal payload';
  end if;
  fingerprint_value:=sha256(convert_to(jsonb_build_array(p_session_id,p_create,p_session,p_conditions,p_spot,p_board,p_wetsuit)::text,'UTF8'));
  insert into public.journal_mutation_receipts(user_id,request_id,session_id,fingerprint)
    values(owner_id,p_request_id,p_session_id,fingerprint_value)
    on conflict (user_id,request_id) do nothing;
  get diagnostics inserted=row_count;
  replayed:=inserted=0;
  if replayed then
    select * into strict receipt from public.journal_mutation_receipts where user_id=owner_id and request_id=p_request_id;
    if receipt.session_id<>p_session_id or receipt.fingerprint<>fingerprint_value then
      raise exception using errcode='PWL01',message='Journal request conflict';
    end if;
    select * into saved from public.surf_sessions where id=p_session_id and user_id=owner_id;
    if not found then raise exception using errcode='PWL02',message='Journal unavailable'; end if;
    select * into env from public.surf_session_conditions where session_id=p_session_id;
  else
    body:=jsonb_populate_record(null::public.surf_sessions,p_session);
    if p_spot is not null then
      spot_data:=p_spot->'values';
      if p_spot->>'action'='create' then
        beach:=jsonb_populate_record(null::public.surf_spots,spot_data);
        insert into public.surf_spots(id,user_id,name,region,country,latitude,longitude,country_code,country_name,timezone,search_provider,external_place_id)
          values(body.spot_id,owner_id,beach.name,beach.region,beach.country,beach.latitude,beach.longitude,
            beach.country_code,beach.country_name,beach.timezone,beach.search_provider,beach.external_place_id)
          returning * into strict beach;
      else
        select * into beach from public.surf_spots where id=body.spot_id and user_id=owner_id for update;
        if not found then raise exception using errcode='PWL02',message='Journal unavailable'; end if;
        beach:=jsonb_populate_record(beach,spot_data);
        update public.surf_spots set region=beach.region,country=beach.country,latitude=beach.latitude,longitude=beach.longitude,
          country_code=beach.country_code,country_name=beach.country_name,timezone=beach.timezone,
          search_provider=beach.search_provider,external_place_id=beach.external_place_id
          where id=body.spot_id and user_id=owner_id returning * into strict beach;
      end if;
    end if;
    perform 1 from public.surf_spots where id=body.spot_id and user_id=owner_id;
    if not found then raise exception using errcode='PWL02',message='Journal unavailable'; end if;
    if p_create then
      insert into public.surf_sessions(id,user_id,spot_id,started_at,ended_at,session_timezone,board_name,overall_rating,wave_rating,crowd_level,notes)
        values(p_session_id,owner_id,body.spot_id,body.started_at,body.ended_at,body.session_timezone,body.board_name,
          body.overall_rating,body.wave_rating,body.crowd_level,body.notes) returning * into strict saved;
    else
      update public.surf_sessions set spot_id=body.spot_id,started_at=body.started_at,ended_at=body.ended_at,
        session_timezone=body.session_timezone,board_name=body.board_name,overall_rating=body.overall_rating,
        wave_rating=body.wave_rating,crowd_level=body.crowd_level,notes=body.notes
        where id=p_session_id and user_id=owner_id returning * into saved;
      if not found then raise exception using errcode='PWL02',message='Journal unavailable'; end if;
    end if;
    if p_conditions is not null then
      -- Seed existing values so intentionally omitted fields stay intact; explicit null is distinct.
      select * into env from public.surf_session_conditions where session_id=p_session_id for update;
      env:=jsonb_populate_record(env,p_conditions);
      insert into public.surf_session_conditions(session_id,wave_height,wave_period,swell_height,swell_period,swell_direction,
        wind_speed,wind_direction,water_temperature,air_temperature,wetsuit,api_values,manual_origins,manual_fields,
        rating_intent,context,condition_intervals,condition_hourly,tide_cycle_label,tide_convention,tide_events)
      values(p_session_id,env.wave_height,env.wave_period,env.swell_height,env.swell_period,env.swell_direction,
        env.wind_speed,env.wind_direction,env.water_temperature,env.air_temperature,env.wetsuit,coalesce(env.api_values,'{}'),
        coalesce(env.manual_origins,'{}'),coalesce(env.manual_fields,'{}'),coalesce(env.rating_intent,'{}'),coalesce(env.context,''),
        coalesce(env.condition_intervals,'[]'),coalesce(env.condition_hourly,'[]'),env.tide_cycle_label,env.tide_convention,coalesce(env.tide_events,'[]'))
      on conflict (session_id) do update set
        wave_height=excluded.wave_height,wave_period=excluded.wave_period,swell_height=excluded.swell_height,swell_period=excluded.swell_period,
        swell_direction=excluded.swell_direction,wind_speed=excluded.wind_speed,wind_direction=excluded.wind_direction,
        water_temperature=excluded.water_temperature,air_temperature=excluded.air_temperature,wetsuit=excluded.wetsuit,
        api_values=excluded.api_values,manual_origins=excluded.manual_origins,manual_fields=excluded.manual_fields,
        rating_intent=excluded.rating_intent,context=excluded.context,condition_intervals=excluded.condition_intervals,
        condition_hourly=excluded.condition_hourly,tide_cycle_label=excluded.tide_cycle_label,tide_convention=excluded.tide_convention,
        tide_events=excluded.tide_events returning * into strict env;
    else
      select * into env from public.surf_session_conditions where session_id=p_session_id;
    end if;
    select count(*),coalesce(jsonb_agg(to_jsonb(e)),'[]') into gear_count,gear
      from public.register_my_equipment(p_board,p_wetsuit) e;
    if gear_count<> (case when nullif(public.wave_log_equipment_name(p_board),'') is null then 0 else 1 end)
      + (case when nullif(public.wave_log_equipment_name(p_wetsuit),'') is null then 0 else 1 end) then
      raise exception using errcode='PWL03',message='Equipment save incomplete';
    end if;
  end if;
  select * into strict beach from public.surf_spots where id=saved.spot_id and user_id=owner_id;
  return jsonb_build_object('request_id',p_request_id,'session',to_jsonb(saved),'spot',to_jsonb(beach),
    'conditions',case when env.session_id is null then null else to_jsonb(env) end,'equipment',gear,'replayed',replayed);
end;
$$;
revoke all on function public.save_surf_journal(uuid,uuid,boolean,jsonb,jsonb,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.save_surf_journal(uuid,uuid,boolean,jsonb,jsonb,jsonb,text,text) to authenticated;

-- Update the existing fail-closed account-deletion audit for the reviewed receipt FK.
create or replace function public.assert_account_deletion_dependencies()
returns void language plpgsql security definer set search_path='' as $$
begin
  -- No Storage feature is implemented. Never guess which files can be removed.
  if exists(select 1 from storage.buckets) then
    raise exception 'STORAGE_REVIEW_REQUIRED';
  end if;
  if exists (
    select 1 from information_schema.tables t
    where t.table_schema='public' and t.table_type='BASE TABLE'
    and t.table_name not in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','surf_notes','journal_mutation_receipts','account_deletion_requests')
  ) then raise exception 'SCHEMA_REVIEW_REQUIRED'; end if;
  if exists (
    select 1 from pg_catalog.pg_trigger t join pg_catalog.pg_class c on c.oid=t.tgrelid
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where not t.tgisinternal and t.tgenabled<>'D' and (t.tgtype::int & 8)<>0
      and (n.nspname='public' or (n.nspname='auth' and c.relname='users'))
  ) then raise exception 'SCHEMA_REVIEW_REQUIRED'; end if;
  if exists (
    with expected(src,cols,dst,refs,action) as (values
      ('public.surf_spots',array['user_id'],'auth.users',array['id'],'c'),
      ('public.surf_sessions',array['user_id'],'auth.users',array['id'],'c'),
      ('public.surf_sessions',array['spot_id','user_id'],'public.surf_spots',array['id','user_id'],'a'),
      ('public.surf_session_conditions',array['session_id'],'public.surf_sessions',array['id'],'c'),
      ('public.surf_session_marine_samples',array['session_id'],'public.surf_sessions',array['id'],'c'),
      ('public.user_equipment',array['user_id'],'auth.users',array['id'],'c'),
      ('public.user_preferences',array['user_id'],'auth.users',array['id'],'c'),
      ('public.surf_notes',array['user_id'],'auth.users',array['id'],'c'),
      ('public.journal_mutation_receipts',array['user_id'],'auth.users',array['id'],'c'),
      ('public.account_deletion_requests',array['user_id'],'auth.users',array['id'],'c')
    ), actual as (
      select ns.nspname||'.'||s.relname src,
        array(select a.attname::text from unnest(c.conkey) with ordinality k(n,o) join pg_catalog.pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.n order by k.o) cols,
        nt.nspname||'.'||t.relname dst,
        array(select a.attname::text from unnest(c.confkey) with ordinality k(n,o) join pg_catalog.pg_attribute a on a.attrelid=c.confrelid and a.attnum=k.n order by k.o) refs,
        case when c.convalidated then c.confdeltype::text else 'unvalidated' end action
      from pg_catalog.pg_constraint c join pg_catalog.pg_class s on s.oid=c.conrelid
      join pg_catalog.pg_namespace ns on ns.oid=s.relnamespace
      join pg_catalog.pg_class t on t.oid=c.confrelid join pg_catalog.pg_namespace nt on nt.oid=t.relnamespace
      where c.contype='f' and (
        (nt.nspname='auth' and t.relname='users' and ns.nspname not in ('auth','storage'))
        or (nt.nspname='public' and t.relname in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','surf_notes','journal_mutation_receipts','account_deletion_requests'))
        or (ns.nspname='public' and s.relname in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','surf_notes','journal_mutation_receipts','account_deletion_requests'))
      )
    )
    (select * from expected except select * from actual)
    union all (select * from actual except select * from expected)
  ) then raise exception 'SCHEMA_REVIEW_REQUIRED'; end if;
end;
$$;

revoke all on function public.assert_account_deletion_dependencies() from public,anon,authenticated;
grant execute on function public.assert_account_deletion_dependencies() to service_role;
commit;
