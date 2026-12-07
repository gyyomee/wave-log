begin;
create function public.wave_log_valid_timezone(value text) returns boolean
language sql stable strict set search_path='' as $$
  select (value='UTC' or value ~ '^[A-Za-z_]+/[A-Za-z_+/0-9-]+$')
    and exists(select 1 from pg_catalog.pg_timezone_names where name=value);
$$;
revoke all on function public.wave_log_valid_timezone(text) from public;
grant execute on function public.wave_log_valid_timezone(text) to authenticated;
alter table public.surf_spots
  add column country_code text check(country_code is null or country_code ~ '^[A-Z]{2}$'),
  add column country_name text,
  add column timezone text check(timezone is null or public.wave_log_valid_timezone(timezone)),
  add column search_provider text check(search_provider is null or search_provider in ('kakao','geoapify','manual')),
  add column external_place_id text;
alter table public.surf_sessions
  add column session_timezone text check(session_timezone is null or public.wave_log_valid_timezone(session_timezone)),
  add column local_date date;

-- No backfill. Country evidence must be present and non-conflicting; names and
-- coordinates alone cannot establish the timezone of a historical journal.
create function public.wave_log_korean_spot(country text, country_code text, timezone text)
returns boolean language sql immutable set search_path='' as $$
  select coalesce(c,code) is not null
    and (c is null or c in ('KR','KOR','SOUTH KOREA','REPUBLIC OF KOREA','대한민국','한국'))
    and (code is null or code='KR')
    and (timezone is null or timezone='Asia/Seoul')
  from (select nullif(upper(btrim(country)),'') c,
               nullif(upper(btrim(country_code)),'') code) normalized;
$$;
revoke all on function public.wave_log_korean_spot(text,text,text) from public;
grant execute on function public.wave_log_korean_spot(text,text,text) to authenticated;

create function public.wave_log_session_local_date() returns trigger
language plpgsql set search_path='' as $$
declare
  target_zone text;
  target_found boolean;
  origin_zone text;
begin
  select coalesce(s.timezone,
    case when public.wave_log_korean_spot(s.country,s.country_code,s.timezone) then 'Asia/Seoul' end)
  into target_zone from public.surf_spots s
  where s.id=new.spot_id and s.user_id=new.user_id;
  target_found:=found;

  if tg_op='INSERT' then
    -- Old clients may omit the new field. Only the target spot's explicit IANA
    -- zone or reliable Korean country metadata may supply it for a NEW session.
    new.session_timezone:=coalesce(new.session_timezone,target_zone);
    if new.session_timezone is null then
      raise exception 'Session timezone required' using errcode='23514';
    end if;
    if target_zone is not null and new.session_timezone<>target_zone then
      raise exception 'Session and spot timezone differ' using errcode='23514';
    end if;
  else
    origin_zone:=old.session_timezone;
    if origin_zone is null then
      -- Resolve from OLD ownership/location, never from a replacement spot.
      select case when public.wave_log_korean_spot(s.country,s.country_code,s.timezone)
                  then 'Asia/Seoul' end
      into origin_zone from public.surf_spots s
      where s.id=old.spot_id and s.user_id=old.user_id;
    end if;

    if origin_zone is null then
      if new.session_timezone is not null
         or new.started_at is distinct from old.started_at
         or new.ended_at is distinct from old.ended_at
         or new.spot_id is distinct from old.spot_id then
        raise exception 'Unknown historical timezone requires manual review' using errcode='23514';
      end if;
      -- Notes, equipment and ratings can still be edited without dating guesses.
      new.local_date:=old.local_date;
      return new;
    end if;

    if (old.session_timezone is not null and new.session_timezone is null)
       or (new.session_timezone is not null and new.session_timezone<>origin_zone) then
      raise exception 'Historical session timezone cannot be changed' using errcode='23514';
    end if;
    new.session_timezone:=origin_zone;

    if new.spot_id is distinct from old.spot_id and target_found
       and target_zone is distinct from origin_zone then
      raise exception 'Replacement spot must have the same confirmed timezone' using errcode='23514';
    end if;
    -- Missing/cross-owner targets remain subject to the ownership FK and RLS.
  end if;

  if not public.wave_log_valid_timezone(new.session_timezone) then
    raise exception 'Invalid timezone' using errcode='23514';
  end if;
  -- Derive only metadata. Never add/subtract an offset from either UTC timestamp.
  new.local_date:=(new.started_at at time zone new.session_timezone)::date;
  return new;
end;
$$;
revoke all on function public.wave_log_session_local_date() from public;
create trigger surf_sessions_local_date before insert or update on public.surf_sessions
for each row execute function public.wave_log_session_local_date();

create function public.wave_log_protect_legacy_spot() returns trigger
language plpgsql set search_path='' as $$
declare
  was_korean boolean:=public.wave_log_korean_spot(old.country,old.country_code,old.timezone);
  is_korean boolean:=public.wave_log_korean_spot(new.country,new.country_code,new.timezone);
begin
  if ((new.latitude is distinct from old.latitude or new.longitude is distinct from old.longitude)
        and not (old.latitude is null and old.longitude is null and was_korean and is_korean)
      or upper(coalesce(nullif(btrim(new.country_code),''),btrim(new.country),'')) is distinct from
         upper(coalesce(nullif(btrim(old.country_code),''),btrim(old.country),''))
      or was_korean is distinct from is_korean)
     and exists(select 1 from public.surf_sessions
                where spot_id=old.id and user_id=old.user_id and session_timezone is null) then
    raise exception 'Legacy journal timezone must be reviewed before moving this spot' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function public.wave_log_protect_legacy_spot() from public;
create trigger surf_spots_protect_legacy before update on public.surf_spots
for each row execute function public.wave_log_protect_legacy_spot();
-- Owner RLS, grants and composite ownership foreign keys cover the new columns.
commit;
