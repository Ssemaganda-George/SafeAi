-- 0005: track invite email delivery, and tidy duplicate pending invites.
alter table public.invites
  add column if not exists email_sent_at timestamptz,
  add column if not exists email_error text;

-- Keep only the newest pending invite per organisation and address.
update public.invites i set status = 'revoked'
where i.status = 'pending'
  and exists (
    select 1 from public.invites j
    where j.organisation_id = i.organisation_id
      and lower(j.email) = lower(i.email)
      and j.status = 'pending'
      and j.created_at > i.created_at
  );
