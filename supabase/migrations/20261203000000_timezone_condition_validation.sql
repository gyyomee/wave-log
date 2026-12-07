begin;
-- Validation only: no journal, instant, provenance or ownership is rewritten.
create or replace function public.wave_log_valid_tides(items jsonb)
returns boolean language plpgsql stable set search_path=pg_catalog as $$
declare item jsonb; height numeric; ids text[]:='{}'; event_at timestamptz; zone text;
begin
  if jsonb_typeof(items) is distinct from 'array' or jsonb_array_length(items)>500 then return false; end if;
  for item in select * from jsonb_array_elements(items) loop
    if jsonb_typeof(item) is distinct from 'object' or coalesce(item->>'id','')='' then return false; end if;
    if item->>'id'=any(ids) then return false; end if;
    ids:=array_append(ids,item->>'id');
    if not coalesce(item->>'type' in ('high','low'),false) or not coalesce(item->>'source' in ('manual','khoa'),false) then return false; end if;
    zone:=item->>'timezone';
    if public.wave_log_valid_timezone(zone) is distinct from true then return false; end if;
    if not coalesce(item->>'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$',false)
       or not coalesce(item->>'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$',false)
       or not coalesce(item->>'occurred_at' ~ 'T.*Z$',false) then return false; end if;
    event_at:=(item->>'occurred_at')::timestamptz;
    -- Validate the supplied UTC instant in its IANA zone, not an ambiguous local-to-UTC guess.
    if not isfinite(event_at) or extract(second from event_at)<>0
       or to_char(event_at at time zone zone,'YYYY-MM-DD')<>item->>'date'
       or to_char(event_at at time zone zone,'HH24:MI')<>item->>'time' then return false; end if;
    if item ? 'height_cm' and item->'height_cm'<>'null'::jsonb then
      if jsonb_typeof(item->'height_cm')<>'number' then return false; end if;
      height:=(item->>'height_cm')::numeric;
      if height < -5000 or height > 5000 then return false; end if;
    end if;
    if item->>'source'='khoa' and (coalesce(item->>'station_id','')='' or coalesce(item->>'station_name','')='' or jsonb_typeof(item->'original') is distinct from 'object') then return false; end if;
  end loop;
  return true;
exception when others then return false;
end $$;
revoke all on function public.wave_log_valid_tides(jsonb) from public,anon;
grant execute on function public.wave_log_valid_tides(jsonb) to authenticated;
-- Local hourly samples can fall at UTC :30 or :45 in fractional-offset zones.
alter table public.surf_session_marine_samples drop constraint surf_session_marine_samples_sampled_at_check;
alter table public.surf_session_marine_samples add constraint surf_session_marine_samples_sampled_at_check
  check(isfinite(sampled_at) and mod(extract(epoch from sampled_at),60)=0);
comment on column public.surf_session_conditions.tide_events is 'IANA-zone local date/time plus UTC instant, high/low, optional cm height, station ID/name, source and original API provenance. Not actual measured tide.';
commit;
