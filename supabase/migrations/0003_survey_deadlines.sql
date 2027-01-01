-- 0003: survey-style invites with a deadline that admins can reopen.
-- Run in the Supabase SQL Editor after 0001 and 0002.
--
-- One deadline governs the whole survey:
--   before acceptance it is invites.expires_at,
--   after acceptance it is memberships.survey_closes_at (copied from the invite).
-- A null survey_closes_at means no deadline (admins, individuals).

alter table public.memberships add column if not exists survey_closes_at timestamptz;

create or replace function public.accept_invite(p_token uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare inv invites; v_email text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select email into v_email from auth.users where id = auth.uid();
  select * into inv from invites where token = p_token and status = 'pending' and expires_at > now();
  if not found then raise exception 'invite is not valid or has expired'; end if;
  if lower(inv.email) <> lower(v_email) then raise exception 'this invite was sent to a different email'; end if;
  insert into memberships (user_id, organisation_id, role, rubric_id, survey_closes_at)
    values (auth.uid(), inv.organisation_id, inv.role, inv.rubric_id, inv.expires_at)
    on conflict (user_id, organisation_id)
    do update set rubric_id = coalesce(excluded.rubric_id, memberships.rubric_id),
                  survey_closes_at = coalesce(excluded.survey_closes_at, memberships.survey_closes_at);
  update invites set status = 'accepted' where id = inv.id;
  return inv.organisation_id;
end $$;

-- What the invite page shows before someone accepts. The token is the secret.
create or replace function public.invite_preview(p_token uuid)
returns table (organisation_name text, rubric_name text, invited_email text, expires_at timestamptz, status text)
language sql stable security definer set search_path = public as $$
  select o.name, r.name, i.email, i.expires_at, i.status
  from invites i
  join organisations o on o.id = i.organisation_id
  left join rubrics r on r.id = i.rubric_id
  where i.token = p_token
$$;

-- Admins can change any deadline; managers only for team members (learners).
create or replace function public.set_invite_deadline(p_invite uuid, p_closes_at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare inv invites;
begin
  select * into inv from invites where id = p_invite;
  if not found then raise exception 'invite not found'; end if;
  if not (has_role(inv.organisation_id, array['org_admin']::org_role[])
          or (has_role(inv.organisation_id, array['manager']::org_role[]) and inv.role = 'learner')) then
    raise exception 'forbidden';
  end if;
  if inv.status <> 'pending' then raise exception 'only pending invites can be changed'; end if;
  if p_closes_at <= now() then raise exception 'deadline must be in the future'; end if;
  update invites set expires_at = p_closes_at where id = p_invite;
  insert into audit_log (organisation_id, actor_id, action, entity, entity_id, meta)
    values (inv.organisation_id, auth.uid(), 'survey.invite_deadline_set', 'invite', p_invite,
            jsonb_build_object('closes_at', p_closes_at));
end $$;

create or replace function public.set_member_deadline(p_user uuid, p_org uuid, p_closes_at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare v_role org_role;
begin
  select role into v_role from memberships where user_id = p_user and organisation_id = p_org;
  if not found then raise exception 'member not found'; end if;
  if not (has_role(p_org, array['org_admin']::org_role[])
          or (has_role(p_org, array['manager']::org_role[]) and v_role = 'learner')) then
    raise exception 'forbidden';
  end if;
  if p_closes_at <= now() then raise exception 'deadline must be in the future'; end if;
  update memberships set survey_closes_at = p_closes_at where user_id = p_user and organisation_id = p_org;
  insert into audit_log (organisation_id, actor_id, action, entity, entity_id, meta)
    values (p_org, auth.uid(), 'survey.member_deadline_set', 'membership', p_user,
            jsonb_build_object('closes_at', p_closes_at));
end $$;

revoke all on function public.invite_preview(uuid) from public, anon;
revoke all on function public.set_invite_deadline(uuid, timestamptz) from public, anon;
revoke all on function public.set_member_deadline(uuid, uuid, timestamptz) from public, anon;
grant execute on function public.invite_preview(uuid) to authenticated;
grant execute on function public.set_invite_deadline(uuid, timestamptz) to authenticated;
grant execute on function public.set_member_deadline(uuid, uuid, timestamptz) to authenticated;
