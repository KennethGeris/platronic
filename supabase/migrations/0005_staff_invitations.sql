-- Platoric — staff invitations
--
-- Owners create invitations from the staff page. The invitee follows the
-- /invite/{token} link, signs in with the invited email, and accepts through a
-- Server Action. Acceptance deliberately has NO anon policy and NO direct
-- invitee policy: a server-only service-role client first re-checks the token,
-- its expiry/revocation state, and the signed-in user's email, then inserts the
-- membership. Only that trusted server path can turn a token into staff access.

create table if not exists public.staff_invitations (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurants (id) on delete cascade,
  email text not null check (
    char_length(email) between 3 and 320
    and email = lower(email)
  ),
  role public.member_role not null default 'server' check (role <> 'owner'),
  token text not null unique check (token ~ '^[a-f0-9]{48}$'),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint staff_invitations_not_both_closed check (
    not (accepted_at is not null and revoked_at is not null)
  )
);

comment on table public.staff_invitations is
  'Owner-issued staff invitations. Acceptance is performed only by a server-side service-role action after validating the secret token, expiry, revocation, and the signed-in user email; the action then inserts the membership.';
comment on column public.staff_invitations.token is
  'Secret URL token. Kept out of anon-accessible policies; the invite page looks it up with the service role.';
comment on column public.staff_invitations.accepted_at is
  'Set by the acceptance action (service role) after the membership insert; makes repeat acceptance idempotent.';
comment on column public.staff_invitations.revoked_at is
  'Set by an owner to invalidate an unused invitation before its expiry.';

-- Indexes for the owner's tenant list and the service-role token lookup.
create index if not exists staff_invitations_restaurant_created_idx
  on public.staff_invitations (restaurant_id, created_at desc);
create index if not exists staff_invitations_email_idx
  on public.staff_invitations (restaurant_id, email);
create index if not exists staff_invitations_pending_idx
  on public.staff_invitations (restaurant_id, expires_at)
  where accepted_at is null and revoked_at is null;

-- Keep updated_at consistent with the other tenant tables.
drop trigger if exists set_updated_at on public.staff_invitations;
create trigger set_updated_at before update on public.staff_invitations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- RLS: owners only, scoped by restaurant_id. No anon policy exists.
-- ---------------------------------------------------------------------------

alter table public.staff_invitations enable row level security;

drop policy if exists staff_invitations_select_owner on public.staff_invitations;
create policy staff_invitations_select_owner on public.staff_invitations
  for select using (
    public.has_role(restaurant_id, array['owner']::public.member_role[])
  );

drop policy if exists staff_invitations_insert_owner on public.staff_invitations;
create policy staff_invitations_insert_owner on public.staff_invitations
  for insert with check (
    created_by = auth.uid()
    and public.has_role(restaurant_id, array['owner']::public.member_role[])
  );

drop policy if exists staff_invitations_update_owner on public.staff_invitations;
create policy staff_invitations_update_owner on public.staff_invitations
  for update
  using (public.has_role(restaurant_id, array['owner']::public.member_role[]))
  with check (public.has_role(restaurant_id, array['owner']::public.member_role[]));

-- Explicit grants: migration 0002 predates this table. There is intentionally
-- no grant or policy for anon; the service role bypasses RLS in the accept flow.
revoke all on public.staff_invitations from anon;
grant select, insert, update on public.staff_invitations to authenticated;
grant all on public.staff_invitations to service_role;
