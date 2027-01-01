-- AI Judgment Platform: MVP schema for Supabase
-- Tenant isolation uses Postgres row-level security keyed to auth.uid() and memberships.
-- Writes that must not be user-controllable (scoring, certificates) happen server-side
-- with the service-role key; learners get read-only access to their own results.

create extension if not exists pgcrypto;

create type org_type as enum ('personal', 'business', 'government');
create type org_role as enum ('org_admin', 'manager', 'learner');
create type rubric_status as enum ('draft', 'published', 'archived');
create type decision as enum ('trust', 'verify', 'override');
create type attempt_status as enum ('in_progress', 'needs_review', 'completed');

-- ---------- Tables ----------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  name text not null default '',
  created_at timestamptz not null default now()
);

create table public.organisations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type org_type not null default 'business',
  sector text,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  role org_role not null default 'learner',
  created_at timestamptz not null default now(),
  unique (user_id, organisation_id)
);
create index on public.memberships (organisation_id);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  email text not null,
  role org_role not null default 'learner',
  token uuid not null unique default gen_random_uuid(),
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  invited_by uuid references auth.users (id),
  expires_at timestamptz not null default now() + interval '14 days',
  created_at timestamptz not null default now()
);
create index on public.invites (organisation_id, status);

create table public.rubrics (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  name text not null,
  created_by uuid references auth.users (id),
  created_at timestamptz not null default now()
);
create index on public.rubrics (organisation_id);

-- Each version is its own row. Published versions are immutable (see trigger below).
create table public.rubric_versions (
  id uuid primary key default gen_random_uuid(),
  rubric_id uuid not null references public.rubrics (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  version int not null,
  status rubric_status not null default 'draft',
  context jsonb not null,
  policies jsonb not null,
  criteria jsonb not null,
  scoring jsonb not null,
  source_prompt text,
  created_by uuid references auth.users (id),
  published_by uuid references auth.users (id),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  unique (rubric_id, version)
);
create index on public.rubric_versions (organisation_id, status);

-- Scenarios hold the answer key. No policy grants clients access: the server serves
-- scenarios to learners with the key stripped out.
create table public.scenarios (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid references public.organisations (id) on delete cascade, -- null = global
  title text not null,
  role_tag text not null default 'general',
  skills text[] not null default '{}',
  difficulty int not null default 1,
  prompt text not null,
  segments jsonb not null,        -- [{id, text}] the AI output split into checkable claims
  flaws jsonb not null,           -- [{segment_id, skill, explanation}]
  correct_action decision not null,
  critical boolean not null default false,
  review_state text not null default 'live',
  created_at timestamptz not null default now()
);

create table public.attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  rubric_version_id uuid not null references public.rubric_versions (id),
  rubric_snapshot jsonb not null,  -- frozen copy used for scoring
  scenario_ids uuid[] not null,
  status attempt_status not null default 'in_progress',
  overall_score numeric(5, 2),
  criterion_scores jsonb,
  auto_fail boolean not null default false,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);
create index on public.attempts (organisation_id, status);
create index on public.attempts (user_id);

create table public.responses (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.attempts (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  scenario_id uuid not null references public.scenarios (id),
  flagged text[] not null default '{}',
  decision decision not null,
  reasoning text not null,
  detection_score numeric(4, 3),
  decision_score numeric(4, 3),
  reasoning_score numeric(4, 3),
  grader_output jsonb,
  grader_model text,
  needs_review boolean not null default false,
  created_at timestamptz not null default now(),
  unique (attempt_id, scenario_id)
);
create index on public.responses (organisation_id);

create table public.certificates (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null unique references public.attempts (id) on delete cascade,
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  rubric_version_id uuid not null references public.rubric_versions (id),
  public_id text not null unique,
  tier text not null,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked boolean not null default false
);
create index on public.certificates (organisation_id);

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid,
  actor_id uuid,
  action text not null,
  entity text not null,
  entity_id uuid,
  meta jsonb,
  created_at timestamptz not null default now()
);

-- ---------- Helper functions (security definer avoids RLS recursion) ----------

create or replace function public.is_member(org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships where organisation_id = org and user_id = auth.uid())
$$;

create or replace function public.has_role(org uuid, roles org_role[])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from memberships
    where organisation_id = org and user_id = auth.uid() and role = any (roles)
  )
$$;

create or replace function public.can_view_profile(target uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select target = auth.uid() or exists (
    select 1 from memberships a join memberships b on a.organisation_id = b.organisation_id
    where a.user_id = auth.uid() and a.role in ('org_admin', 'manager') and b.user_id = target
  )
$$;

-- ---------- Triggers ----------

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, name) values (new.id, new.email, split_part(coalesce(new.email, ''), '@', 1));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.guard_rubric_version()
returns trigger language plpgsql as $$
begin
  if old.status <> 'draft' and (
    new.context is distinct from old.context or new.policies is distinct from old.policies
    or new.criteria is distinct from old.criteria or new.scoring is distinct from old.scoring
    or new.version <> old.version
  ) then
    raise exception 'published rubric versions are immutable; create a new version';
  end if;
  if old.status = 'published' and new.status = 'draft' then
    raise exception 'a published version cannot return to draft';
  end if;
  if old.status = 'archived' and new.status <> 'archived' then
    raise exception 'an archived version cannot be reactivated';
  end if;
  return new;
end $$;
create trigger rubric_version_guard before update on public.rubric_versions
  for each row execute function public.guard_rubric_version();

-- ---------- Row-level security ----------

alter table public.profiles enable row level security;
alter table public.organisations enable row level security;
alter table public.memberships enable row level security;
alter table public.invites enable row level security;
alter table public.rubrics enable row level security;
alter table public.rubric_versions enable row level security;
alter table public.scenarios enable row level security;       -- no policies on purpose
alter table public.attempts enable row level security;
alter table public.responses enable row level security;
alter table public.certificates enable row level security;
alter table public.audit_log enable row level security;

create policy profiles_read on public.profiles for select using (public.can_view_profile(id));
create policy profiles_update_own on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

create policy orgs_read on public.organisations for select using (public.is_member(id));
create policy orgs_update on public.organisations for update
  using (public.has_role(id, array['org_admin']::org_role[]));

create policy memberships_read on public.memberships for select
  using (user_id = auth.uid() or public.has_role(organisation_id, array['org_admin', 'manager']::org_role[]));
create policy memberships_update on public.memberships for update
  using (public.has_role(organisation_id, array['org_admin']::org_role[]));
create policy memberships_delete on public.memberships for delete
  using (public.has_role(organisation_id, array['org_admin']::org_role[]));

create policy invites_admin on public.invites for all
  using (public.has_role(organisation_id, array['org_admin']::org_role[]))
  with check (public.has_role(organisation_id, array['org_admin']::org_role[]));

create policy rubrics_read on public.rubrics for select using (public.is_member(organisation_id));
create policy rubrics_write on public.rubrics for insert
  with check (public.has_role(organisation_id, array['org_admin']::org_role[]));

-- Learners and managers see only published versions; admins see drafts too.
create policy rv_read on public.rubric_versions for select using (
  public.has_role(organisation_id, array['org_admin']::org_role[])
  or (public.is_member(organisation_id) and status = 'published')
);
create policy rv_insert on public.rubric_versions for insert
  with check (public.has_role(organisation_id, array['org_admin']::org_role[]) and status = 'draft');
create policy rv_update_draft on public.rubric_versions for update
  using (public.has_role(organisation_id, array['org_admin']::org_role[]) and status = 'draft')
  with check (status = 'draft');

create policy attempts_read on public.attempts for select
  using (user_id = auth.uid() or public.has_role(organisation_id, array['org_admin', 'manager']::org_role[]));
create policy responses_read on public.responses for select
  using (user_id = auth.uid() or public.has_role(organisation_id, array['org_admin', 'manager']::org_role[]));
create policy certificates_read on public.certificates for select
  using (user_id = auth.uid() or public.has_role(organisation_id, array['org_admin', 'manager']::org_role[]));
create policy audit_read on public.audit_log for select
  using (public.has_role(organisation_id, array['org_admin']::org_role[]));

-- ---------- RPCs ----------

create or replace function public.create_organisation(p_name text, p_type org_type, p_sector text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into organisations (name, type, sector, created_by) values (p_name, p_type, p_sector, auth.uid())
    returning id into v_id;
  insert into memberships (user_id, organisation_id, role) values (auth.uid(), v_id, 'org_admin');
  return v_id;
end $$;

create or replace function public.accept_invite(p_token uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare inv invites; v_email text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select email into v_email from auth.users where id = auth.uid();
  select * into inv from invites where token = p_token and status = 'pending' and expires_at > now();
  if not found then raise exception 'invite is not valid or has expired'; end if;
  if lower(inv.email) <> lower(v_email) then raise exception 'this invite was sent to a different email'; end if;
  insert into memberships (user_id, organisation_id, role) values (auth.uid(), inv.organisation_id, inv.role)
    on conflict (user_id, organisation_id) do nothing;
  update invites set status = 'accepted' where id = inv.id;
  return inv.organisation_id;
end $$;

create or replace function public.publish_rubric_version(p_version uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v rubric_versions; total numeric;
begin
  select * into v from rubric_versions where id = p_version;
  if not found then raise exception 'rubric version not found'; end if;
  if not has_role(v.organisation_id, array['org_admin']::org_role[]) then raise exception 'forbidden'; end if;
  if v.status <> 'draft' then raise exception 'only drafts can be published'; end if;
  select coalesce(sum((c ->> 'weight')::numeric), 0) into total from jsonb_array_elements(v.criteria) c;
  if total <> 100 then raise exception 'criteria weights must total 100'; end if;
  update rubric_versions set status = 'archived' where rubric_id = v.rubric_id and status = 'published';
  update rubric_versions set status = 'published', published_by = auth.uid(), published_at = now() where id = p_version;
  insert into audit_log (organisation_id, actor_id, action, entity, entity_id)
    values (v.organisation_id, auth.uid(), 'rubric.published', 'rubric_version', p_version);
end $$;

-- Public certificate check. Shows only what the holder chose to share by giving out the ID.
create or replace function public.verify_certificate(p_public_id text)
returns table (tier text, issued_at timestamptz, expires_at timestamptz, revoked boolean,
               organisation_name text, holder_name text, rubric_version int)
language sql stable security definer set search_path = public as $$
  select c.tier, c.issued_at, c.expires_at, c.revoked, o.name, p.name, rv.version
  from certificates c
  join organisations o on o.id = c.organisation_id
  join profiles p on p.id = c.user_id
  join rubric_versions rv on rv.id = c.rubric_version_id
  where c.public_id = upper(trim(p_public_id))
$$;

revoke all on function public.create_organisation(text, org_type, text) from public, anon;
revoke all on function public.accept_invite(uuid) from public, anon;
revoke all on function public.publish_rubric_version(uuid) from public, anon;
grant execute on function public.create_organisation(text, org_type, text) to authenticated;
grant execute on function public.accept_invite(uuid) to authenticated;
grant execute on function public.publish_rubric_version(uuid) to authenticated;
grant execute on function public.verify_certificate(text) to anon, authenticated;
