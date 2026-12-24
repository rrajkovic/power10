-- Accounts: profile photos, a second (school) email, being locked out of a
-- team, and deleting your account.

-- ---------------------------------------------------------------------------
-- 1. Profile photos
-- ---------------------------------------------------------------------------

-- Private bucket. Files live at <user id>/<file name>.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp']);

-- A profile can only point at a photo in its owner's own folder.
alter table public.profiles add constraint profiles_avatar_in_own_folder
  check (avatar_path is null or avatar_path like id::text || '/%');

-- Whoever can see the profile can see its photo.
create policy "Members can view teammates' profile photos"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'avatars'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (select 1 from public.profiles p where p.avatar_path = objects.name)
    )
  );
create policy "Users can upload their profile photo"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Users can delete their profile photo"
  on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------------
-- 2. Verifying a second email
--
-- The school-email Edge Function asks for a code, emails it, and later checks
-- what was typed. Only a fingerprint (hash) of the code is stored. One
-- verification per person at a time.
-- ---------------------------------------------------------------------------

create table public.email_codes (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  email text not null,
  code_hash text not null,
  attempts smallint not null default 0,
  expires_at timestamptz not null,
  sent_at timestamptz not null default now(),
  -- Emails sent since `day_started`, for the daily limit.
  sent_today smallint not null default 1,
  day_started timestamptz not null default now()
);

alter table public.email_codes enable row level security;
revoke all on public.email_codes from authenticated, anon;

create function public.create_email_code(member uuid, addr text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  clean text := lower(trim(addr));
  code text;
  previous public.email_codes;
  new_day boolean;
begin
  if clean !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'That doesn’t look like an email address';
  end if;
  if exists (select 1 from public.user_emails where user_id = member and email = clean and verified_at is not null) then
    raise exception 'That email is already on your account';
  end if;
  if exists (select 1 from public.user_emails where user_id = member and kind = 'secondary' and verified_at is not null) then
    raise exception 'Remove your other second email first';
  end if;
  if exists (select 1 from public.user_emails where email = clean and verified_at is not null) then
    raise exception 'This email is already used by another account';
  end if;

  select * into previous from public.email_codes where user_id = member for update;
  if found and previous.sent_at > now() - interval '50 seconds' then
    raise exception 'Wait a minute before asking for another code';
  end if;
  new_day := previous.user_id is null or previous.day_started < now() - interval '1 day';
  if not new_day and previous.sent_today >= 10 then
    raise exception 'Too many codes today. Try again tomorrow';
  end if;

  -- Six digits from a secure random source.
  code := lpad(
    ((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint) % 1000000)::text, 6, '0'
  );

  insert into public.email_codes (user_id, email, code_hash, expires_at)
  values (member, clean, extensions.crypt(code, extensions.gen_salt('bf')), now() + interval '1 hour')
  on conflict (user_id) do update
  set email = excluded.email,
      code_hash = excluded.code_hash,
      attempts = 0,
      expires_at = excluded.expires_at,
      sent_at = now(),
      sent_today = case when new_day then 1 else public.email_codes.sent_today + 1 end,
      day_started = case when new_day then now() else public.email_codes.day_started end;

  return code;
end;
$$;

-- Returns 'ok', 'wrong', 'expired' or 'taken'. (Not an error for a wrong
-- code: an error would undo the attempt count.)
create function public.confirm_email_code(member uuid, typed text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.email_codes;
begin
  select * into c from public.email_codes where user_id = member for update;
  -- Five tries per code.
  if not found or c.expires_at < now() or c.attempts >= 5 then
    return 'expired';
  end if;
  if extensions.crypt(typed, c.code_hash) <> c.code_hash then
    update public.email_codes set attempts = attempts + 1 where user_id = member;
    return 'wrong';
  end if;

  -- Verified by someone else while this code was waiting.
  if exists (select 1 from public.user_emails where email = c.email and verified_at is not null) then
    return 'taken';
  end if;

  delete from public.user_emails where user_id = member and kind = 'secondary';
  insert into public.user_emails (user_id, email, kind, verified_at)
  values (member, c.email, 'secondary', now());
  -- Used up. The row stays, so the daily limit still counts.
  update public.email_codes set expires_at = now() - interval '1 second' where user_id = member;
  return 'ok';
end;
$$;

revoke execute on function
  public.create_email_code(uuid, text),
  public.confirm_email_code(uuid, text)
from public, anon, authenticated;
grant execute on function
  public.create_email_code(uuid, text),
  public.confirm_email_code(uuid, text)
to service_role;

-- ---------------------------------------------------------------------------
-- 3. Locked out of a team for not having a school email
-- ---------------------------------------------------------------------------

-- Your own locked teams. (The team itself is hidden from you, so its name and
-- the emails it accepts have to come from here.)
create function public.my_locked_teams()
returns table (team_id uuid, team_name text, allowed_domains text[])
language sql
stable
security definer
set search_path = ''
as $$
  select t.id, t.name, t.allowed_domains
  from public.memberships m
  join public.teams t on t.id = m.team_id
  where m.user_id = (select auth.uid()) and public.is_locked_out(m)
  order by t.name;
$$;

-- For admins: members the team can't see any more.
create function public.locked_out_members(team uuid)
returns table (user_id uuid, name text, role public.member_role, locked_since timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_team_admin(team) then
    raise exception 'Only coaches and admins can see who is locked out';
  end if;
  return query
  select m.user_id, p.name, m.role, m.grace_until
  from public.memberships m
  join public.profiles p on p.id = m.user_id
  where m.team_id = team and public.is_locked_out(m)
  order by p.name;
end;
$$;

revoke execute on function public.my_locked_teams(), public.locked_out_members(uuid) from public, anon;
grant execute on function public.my_locked_teams(), public.locked_out_members(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Deleting your account
-- ---------------------------------------------------------------------------

-- Leaves every team, by the same rules as leaving one: a last admin who's a
-- coach has to hand over first, and a team left empty is deleted. All or
-- nothing. The delete-account Edge Function then removes the account itself.
create function public.leave_all_teams()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
begin
  if (select auth.uid()) is null then
    raise exception 'Not signed in';
  end if;
  for t in
    select tm.id, tm.name
    from public.memberships m
    join public.teams tm on tm.id = m.team_id
    where m.user_id = (select auth.uid())
  loop
    begin
      perform public.leave_team(t.id);
    exception when raise_exception then
      raise exception 'You’re the only admin of %. Make someone else an admin first, or delete the team', t.name;
    end;
  end loop;
end;
$$;

revoke execute on function public.leave_all_teams() from public, anon;
grant execute on function public.leave_all_teams() to authenticated;

-- The photo files that go with an account: its workouts' photos, and every
-- photo of a team that will be deleted because nobody else is on it.
create function public.account_photo_paths(member uuid)
returns table (storage_path text)
language sql
stable
security definer
set search_path = ''
as $$
  select p.storage_path
  from public.session_photos p
  join public.sessions s on s.id = p.session_id
  where s.athlete_id = member
     or s.team_id in (
       select m.team_id from public.memberships m
       where m.user_id = member
         and not exists (
           select 1 from public.memberships o where o.team_id = m.team_id and o.user_id <> member
         )
     )
  order by 1;
$$;

revoke execute on function public.account_photo_paths(uuid) from public, anon, authenticated;
grant execute on function public.account_photo_paths(uuid) to service_role;
