-- 0004: proctored surveys (camera + screen recording, auto-lock with a reason, manager unlock).
-- Run in the Supabase SQL Editor after 0001-0003.

-- Whether an invitee must take the survey proctored. Copied onto the membership on accept.
alter table public.invites     add column if not exists proctored boolean not null default true;
alter table public.memberships add column if not exists proctored boolean not null default false;

alter table public.attempts
  add column if not exists proctored boolean not null default false,
  add column if not exists locked boolean not null default false,
  add column if not exists lock_code text,
  add column if not exists lock_reason text,
  add column if not exists locked_at timestamptz,
  add column if not exists lock_count int not null default 0,
  add column if not exists unlocked_by uuid references auth.users (id),
  add column if not exists unlocked_at timestamptz,
  add column if not exists unlock_note text,
  add column if not exists session_started_at timestamptz,
  add column if not exists last_heartbeat timestamptz;

create table if not exists public.proctor_events (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.attempts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind text not null,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists proctor_events_attempt on public.proctor_events (attempt_id, created_at);

create table if not exists public.proctor_recordings (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.attempts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  kind text not null check (kind in ('screen', 'camera', 'evidence')),
  seq int not null,
  path text not null,
  created_at timestamptz not null default now(),
  unique (attempt_id, path)
);
create index if not exists proctor_recordings_attempt on public.proctor_recordings (attempt_id, kind, seq);

alter table public.proctor_events enable row level security;
alter table public.proctor_recordings enable row level security;

-- Learners can see their own event log (including why they were locked); staff see their organisation's.
create policy pe_read on public.proctor_events for select
  using (user_id = auth.uid() or public.has_role(organisation_id, array['org_admin', 'manager']::org_role[]));
-- Recordings are visible to organisation staff only. Writes happen server-side.
create policy pr_read on public.proctor_recordings for select
  using (public.has_role(organisation_id, array['org_admin', 'manager']::org_role[]));

-- Private storage bucket for recordings and evidence stills.
insert into storage.buckets (id, name, public) values ('proctoring', 'proctoring', false)
  on conflict (id) do nothing;

-- Accepting an invite also carries the proctoring requirement.
create or replace function public.accept_invite(p_token uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare inv invites; v_email text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select email into v_email from auth.users where id = auth.uid();
  select * into inv from invites where token = p_token and status = 'pending' and expires_at > now();
  if not found then raise exception 'invite is not valid or has expired'; end if;
  if lower(inv.email) <> lower(v_email) then raise exception 'this invite was sent to a different email'; end if;
  insert into memberships (user_id, organisation_id, role, rubric_id, survey_closes_at, proctored)
    values (auth.uid(), inv.organisation_id, inv.role, inv.rubric_id, inv.expires_at, inv.proctored and inv.role = 'learner')
    on conflict (user_id, organisation_id)
    do update set rubric_id = coalesce(excluded.rubric_id, memberships.rubric_id),
                  survey_closes_at = coalesce(excluded.survey_closes_at, memberships.survey_closes_at),
                  proctored = excluded.proctored;
  update invites set status = 'accepted' where id = inv.id;
  return inv.organisation_id;
end $$;

drop function if exists public.invite_preview(uuid);
create function public.invite_preview(p_token uuid)
returns table (organisation_name text, rubric_name text, invited_email text, expires_at timestamptz, status text, proctored boolean)
language sql stable security definer set search_path = public as $$
  select o.name, r.name, i.email, i.expires_at, i.status, (i.proctored and i.role = 'learner')
  from invites i
  join organisations o on o.id = i.organisation_id
  left join rubrics r on r.id = i.rubric_id
  where i.token = p_token
$$;

-- A manager or admin unlocks a locked session and must leave a note. Learners cannot call this successfully.
create or replace function public.unlock_attempt(p_attempt uuid, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare a attempts; v_note text := trim(coalesce(p_note, ''));
begin
  select * into a from attempts where id = p_attempt;
  if not found then raise exception 'attempt not found'; end if;
  if not has_role(a.organisation_id, array['org_admin', 'manager']::org_role[]) then raise exception 'forbidden'; end if;
  if not a.locked then raise exception 'this session is not locked'; end if;
  if length(v_note) < 10 then raise exception 'a note of at least 10 characters is required'; end if;
  update attempts set locked = false, unlocked_by = auth.uid(), unlocked_at = now(), unlock_note = v_note,
                      last_heartbeat = now()
    where id = p_attempt;
  insert into proctor_events (attempt_id, user_id, organisation_id, kind, detail)
    values (p_attempt, a.user_id, a.organisation_id, 'unlocked', jsonb_build_object('by', auth.uid(), 'note', v_note));
  insert into audit_log (organisation_id, actor_id, action, entity, entity_id, meta)
    values (a.organisation_id, auth.uid(), 'proctoring.unlocked', 'attempt', p_attempt, jsonb_build_object('note', v_note));
end $$;

revoke all on function public.invite_preview(uuid) from public, anon;
revoke all on function public.unlock_attempt(uuid, text) from public, anon;
grant execute on function public.invite_preview(uuid) to authenticated;
grant execute on function public.unlock_attempt(uuid, text) to authenticated;
