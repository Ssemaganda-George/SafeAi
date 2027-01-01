-- 0002: invite from a saved rubric, and let managers invite team members.
-- Run this in the Supabase SQL Editor after 0001.

-- Which rubric an invitee (and later the member) is scored against.
alter table public.invites     add column if not exists rubric_id uuid references public.rubrics (id) on delete set null;
alter table public.memberships add column if not exists rubric_id uuid references public.rubrics (id) on delete set null;

-- Managers can see pending invites and invite learners (never other managers or admins).
create policy invites_manager_read on public.invites for select
  using (public.has_role(organisation_id, array['manager']::org_role[]));
create policy invites_manager_insert on public.invites for insert
  with check (public.has_role(organisation_id, array['manager']::org_role[]) and role = 'learner');

-- Accepting an invite now carries the assigned rubric onto the membership.
create or replace function public.accept_invite(p_token uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare inv invites; v_email text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select email into v_email from auth.users where id = auth.uid();
  select * into inv from invites where token = p_token and status = 'pending' and expires_at > now();
  if not found then raise exception 'invite is not valid or has expired'; end if;
  if lower(inv.email) <> lower(v_email) then raise exception 'this invite was sent to a different email'; end if;
  insert into memberships (user_id, organisation_id, role, rubric_id)
    values (auth.uid(), inv.organisation_id, inv.role, inv.rubric_id)
    on conflict (user_id, organisation_id)
    do update set rubric_id = coalesce(excluded.rubric_id, memberships.rubric_id);
  update invites set status = 'accepted' where id = inv.id;
  return inv.organisation_id;
end $$;
