begin;

-- A transient compare-and-swap input, never stored. Keep the RPC invoker-only.
alter table public.journal_drafts add column expected_revision integer
  check (expected_revision is null);
grant update(expected_revision) on public.journal_drafts to authenticated;

create function public.check_journal_draft_revision()
returns trigger language plpgsql set search_path='' as $$
begin
  if new.expected_revision is distinct from old.revision then
    raise exception using errcode='PWL05',message='Draft changed';
  end if;
  new.expected_revision:=null;
  return new;
end;
$$;
revoke all on function public.check_journal_draft_revision() from public,anon,authenticated;
create trigger journal_drafts_revision before update of payload on public.journal_drafts
  for each row execute function public.check_journal_draft_revision();

create or replace function public.save_journal_draft(p_id uuid,p_revision integer,p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare owner_id uuid:=auth.uid(); d public.journal_drafts;
begin
  if owner_id is null then raise exception using errcode='42501',message='Authentication required'; end if;
  if p_id is null then
    if p_revision is not null then raise exception using errcode='22023',message='Invalid draft creation'; end if;
    insert into public.journal_drafts(user_id,payload) values(owner_id,p_payload) returning * into strict d;
  else
    select * into d from public.journal_drafts where id=p_id and user_id=owner_id for update;
    if not found or d.expires_at<=clock_timestamp() then raise exception using errcode='PWL04',message='Draft unavailable'; end if;
    if d.revision is distinct from p_revision then raise exception using errcode='PWL05',message='Draft changed'; end if;
    if d.payload is distinct from p_payload then
      update public.journal_drafts set payload=p_payload,expected_revision=p_revision where id=p_id and user_id=owner_id returning * into strict d;
    end if;
  end if;
  return jsonb_build_object('id',d.id,'revision',d.revision,'expires_at',d.expires_at,'server_now',clock_timestamp());
end;
$$;

commit;
