begin;

-- Both existing categories share the same completion state. No data is rewritten.
alter table public.surf_notes drop constraint surf_notes_goal_completion;

commit;
