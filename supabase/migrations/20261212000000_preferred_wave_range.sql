begin;

alter table public.user_preferences
  add column preferred_wave_min_m numeric,
  add column preferred_wave_max_m numeric,
  add constraint preferred_wave_range_valid check (
    (preferred_wave_min_m is null or (preferred_wave_min_m >= 0 and preferred_wave_min_m < 'Infinity'::numeric))
    and (preferred_wave_max_m is null or (preferred_wave_max_m >= 0 and preferred_wave_max_m < 'Infinity'::numeric))
    and (preferred_wave_min_m is null or preferred_wave_max_m is null or preferred_wave_min_m <= preferred_wave_max_m)
  );

commit;
