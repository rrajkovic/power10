-- Sending push notifications, and retrying photo checks.
--
-- Something happens (a comment, a flag, …) → notify() puts a message in
-- notification_outbox → every minute a scheduled job calls the `background`
-- Edge Function, which sends waiting messages through Expo's push service and
-- retries photo checks that got stuck.
--
-- The scheduled job needs two secrets, set once per project:
--   select vault.create_secret('https://<project>.supabase.co', 'project_url');
--   select vault.create_secret('<long random text>', 'background_secret');
-- and the same text as BACKGROUND_SECRET for the Edge Functions. Until they
-- exist the job does nothing.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create table public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind public.notification_kind not null,
  title text not null,
  body text not null,
  -- The screen to open, e.g. '/session/<id>'.
  path text not null default '/',
  -- Set to avoid sending the same thing twice (e.g. one reminder per day).
  dedupe_key text,
  created_at timestamptz not null default now(),
  attempts smallint not null default 0,
  claimed_at timestamptz,
  sent_at timestamptz,
  unique (user_id, dedupe_key)
);
create index notification_outbox_waiting_idx on public.notification_outbox (created_at)
  where sent_at is null;

alter table public.notification_outbox enable row level security;
revoke all on public.notification_outbox from authenticated, anon;

-- Queues a message, unless the person turned that kind off or has no phone
-- registered. Returns whether it was queued.
create function public.notify(
  member uuid,
  what public.notification_kind,
  message_title text,
  message_body text,
  open_path text default '/',
  once_key text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.push_tokens where user_id = member)
     or exists (
       select 1 from public.notification_settings
       where user_id = member and kind = what and not enabled
     ) then
    return false;
  end if;
  insert into public.notification_outbox (user_id, kind, title, body, path, dedupe_key)
  values (member, what, left(message_title, 100), left(message_body, 200), open_path, once_key)
  on conflict (user_id, dedupe_key) do nothing;
  return found;
end;
$$;

-- ---------------------------------------------------------------------------
-- What triggers a message
-- ---------------------------------------------------------------------------

create function public.notify_comment()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := (select athlete_id from public.sessions where id = new.session_id);
begin
  if owner <> new.author_id and public.is_active_member(new.team_id, owner) then
    perform public.notify(
      owner, 'comment',
      coalesce(nullif((select name from public.profiles where id = new.author_id), ''), 'A teammate')
        || ' commented on your workout',
      new.body, '/session/' || new.session_id
    );
  end if;
  return null;
end;
$$;
create trigger on_comment_notify after insert on public.comments
  for each row execute function public.notify_comment();

create function public.notify_reaction()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := (select athlete_id from public.sessions where id = new.session_id);
begin
  if owner <> new.user_id and public.is_active_member(new.team_id, owner) then
    perform public.notify(
      owner, 'reaction',
      coalesce(nullif((select name from public.profiles where id = new.user_id), ''), 'A teammate')
        || ' reacted ' || new.emoji,
      'To your workout', '/session/' || new.session_id,
      -- Tapping a reaction on and off again only tells them once.
      'reaction:' || new.session_id || ':' || new.user_id
    );
  end if;
  return null;
end;
$$;
create trigger on_reaction_notify after insert on public.reactions
  for each row execute function public.notify_reaction();

-- Flagged by the photo check, or rejected by a coach.
create function public.notify_flag()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.verification_status = 'flagged' then
    perform public.notify(
      new.athlete_id, 'flag', 'Can you check a workout?',
      coalesce(new.verification_note, 'The photo doesn’t match what was logged.'), '/review'
    );
  elsif new.reviewed_by is distinct from new.athlete_id then
    perform public.notify(
      new.athlete_id, 'flag', 'A coach rejected a workout',
      coalesce(new.review_note, 'It no longer counts toward your total.'), '/session/' || new.id
    );
  end if;
  return null;
end;
$$;
create trigger on_session_flagged_notify
  after update of verification_status on public.sessions
  for each row
  when (
    new.verification_status in ('flagged', 'rejected')
    and old.verification_status is distinct from new.verification_status
  )
  execute function public.notify_flag();

-- ---------------------------------------------------------------------------
-- Nudge: a coach or admin prods someone who hasn't hit the target yet
-- ---------------------------------------------------------------------------

create table public.nudges (
  team_id uuid not null references public.teams (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  sent_by uuid references public.profiles (id) on delete set null,
  sent_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
alter table public.nudges enable row level security;
revoke all on public.nudges from authenticated, anon;

-- 'sent'; 'recent' (already nudged in the last 24 hours, by anyone);
-- 'unreachable' (no phone set up for notifications, or nudges turned off).
create function public.nudge(team uuid, member uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  t public.teams;
begin
  if not public.is_team_admin(team) then
    raise exception 'Only coaches and admins can nudge';
  end if;
  if not exists (
    select 1 from public.missed_target(team) m where m.user_id = member
  ) then
    raise exception 'They’ve already hit the target';
  end if;
  if exists (
    select 1 from public.nudges n
    where n.team_id = team and n.user_id = member and n.sent_at > now() - interval '24 hours'
  ) then
    return 'recent';
  end if;

  select * into t from public.teams where id = team;
  if not public.notify(
    member, 'nudge', t.name,
    'You still have training to log for this ' ||
      case t.target_period when 'month' then 'month' when 'two_weeks' then 'two weeks' else 'week' end || '.',
    '/'
  ) then
    return 'unreachable';
  end if;

  insert into public.nudges (team_id, user_id, sent_by)
  values (team, member, (select auth.uid()))
  on conflict (team_id, user_id) do update set sent_by = excluded.sent_by, sent_at = now();
  return 'sent';
end;
$$;

-- ---------------------------------------------------------------------------
-- Calendar reminders: at 6 pm the evening before, in the team's time zone
-- ---------------------------------------------------------------------------

create function public.queue_event_reminders()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  for r in
    select t.id, t.name, d.tomorrow,
      string_agg(e.title, ', ' order by e.start_time nulls last, e.title) as titles,
      count(*) as how_many,
      (array_agg(e.id))[1] as first_event
    from public.teams t
    cross join lateral (select public.team_today(t.id) + 1 as tomorrow) d
    join public.calendar_events e on e.team_id = t.id and e.event_date = d.tomorrow
    where extract(hour from now() at time zone t.time_zone) = 18
    group by t.id, t.name, d.tomorrow
  loop
    perform public.notify(
      m.user_id, 'reminder', r.name || ': tomorrow', r.titles,
      case when r.how_many = 1 then '/event?id=' || r.first_event else '/calendar' end,
      'reminder:' || r.id || ':' || r.tomorrow
    )
    from public.memberships m
    where m.team_id = r.id and not public.is_locked_out(m);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- The queues the Edge Function works through
-- ---------------------------------------------------------------------------

-- Takes up to 100 waiting messages. Marking them as taken in the same
-- statement means two runs can't send the same one. One that was taken but
-- never confirmed is offered again after 5 minutes, three times at most.
create function public.claim_notifications()
returns table (id uuid, title text, body text, path text, tokens text[])
language sql
security definer
set search_path = ''
as $$
  with picked as (
    select o.id from public.notification_outbox o
    where o.sent_at is null
      and o.attempts < 3
      and o.created_at > now() - interval '1 day'
      and (o.claimed_at is null or o.claimed_at < now() - interval '5 minutes')
    order by o.created_at
    limit 100
    for update skip locked
  ),
  claimed as (
    update public.notification_outbox o
    set claimed_at = now(), attempts = o.attempts + 1
    from picked where o.id = picked.id
    returning o.*
  )
  select c.id, c.title, c.body, c.path,
    array(select t.token from public.push_tokens t where t.user_id = c.user_id)
  from claimed c;
$$;

-- Workouts whose photo check is waiting because nobody ran it, or that
-- stopped halfway (the function was cut off). Puts the latter back in line.
create function public.stuck_checks(how_many integer default 5)
returns table (session_id uuid)
language sql
security definer
set search_path = ''
as $$
  update public.verification_checks
  set status = 'queued', started_at = null
  where status = 'running' and started_at < now() - interval '5 minutes';

  select c.session_id
  from public.verification_checks c
  where c.status = 'queued' and c.created_at < now() - interval '2 minutes'
  group by c.session_id
  order by min(c.created_at)
  limit how_many;
$$;

-- The scheduled job: only calls the Edge Function when there's work.
create function public.run_background_work()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  base_url text := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url');
  secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'background_secret');
begin
  -- Old messages aren't worth keeping. (Reminders and reactions use theirs to
  -- avoid repeats, so not straight away.)
  delete from public.notification_outbox where created_at < now() - interval '30 days';

  if base_url is null or secret is null then
    return;
  end if;
  if exists (
       select 1 from public.notification_outbox
       where sent_at is null and attempts < 3 and created_at > now() - interval '1 day'
     )
     or exists (
       select 1 from public.verification_checks
       where (status = 'queued' and created_at < now() - interval '2 minutes')
          or (status = 'running' and started_at < now() - interval '5 minutes')
     ) then
    perform net.http_post(
      url := base_url || '/functions/v1/background',
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-background-secret', secret),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    );
  end if;
end;
$$;

revoke execute on function
  public.notify(uuid, public.notification_kind, text, text, text, text),
  public.notify_comment(),
  public.notify_reaction(),
  public.notify_flag(),
  public.queue_event_reminders(),
  public.claim_notifications(),
  public.stuck_checks(integer),
  public.run_background_work()
from public, anon, authenticated;
grant execute on function public.claim_notifications(), public.stuck_checks(integer) to service_role;

revoke execute on function public.nudge(uuid, uuid) from public, anon;
grant execute on function public.nudge(uuid, uuid) to authenticated;

select cron.schedule('background-work', '* * * * *', 'select public.run_background_work()');
-- Every 15 minutes: some time zones are off by a quarter or half hour. The
-- dedupe key keeps it to one reminder a day.
select cron.schedule('event-reminders', '*/15 * * * *', 'select public.queue_event_reminders()');
