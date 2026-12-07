-- Read-only preflight, usable BEFORE or AFTER the international migration.
-- Run as the database owner for an all-account audit, or an authenticated owner
-- for an RLS-scoped audit. No credentials, timestamps or personal notes returned.
with metadata as (
  select s.id,
    nullif(upper(btrim(s.country)),'') country,
    nullif(upper(btrim(to_jsonb(s)->>'country_code')),'') country_code,
    to_jsonb(s)->>'timezone' timezone
  from public.surf_spots s
), classified as (
  select *,
    case when coalesce(country,country_code) is not null
      and (country is null or country in ('KR','KOR','SOUTH KOREA','REPUBLIC OF KOREA','대한민국','한국'))
      and (country_code is null or country_code='KR')
      and (timezone is null or timezone='Asia/Seoul')
    then 'reliable_korean'
    else 'review_if_legacy' end classification
  from metadata
), per_spot as (
  select c.*, count(j.id) session_count,
    count(j.id) filter (where to_jsonb(j)->>'session_timezone' is null) legacy_session_count
  from classified c left join public.surf_sessions j on j.spot_id=c.id
  group by c.id,c.country,c.country_code,c.timezone,c.classification
)
select classification,country,country_code,timezone,
  count(*) spot_count,sum(session_count) session_count,sum(legacy_session_count) legacy_session_count
from per_spot
group by classification,country,country_code,timezone
order by classification,country,country_code,timezone;
