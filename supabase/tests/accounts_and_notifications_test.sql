-- School emails, being locked out, account deletion, profile photos,
-- seasons, repeating events, notifications and photo-check retries.
-- Run with: supabase test db
begin;

create extension if not exists pgtap with schema extensions;

select plan(43);

create function pg_temp.new_user(user_id uuid, user_email text, user_name text)
returns void language sql as $$
  insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data, aud, role)
  values (user_id, user_email, now(), jsonb_build_object('name', user_name), 'authenticated', 'authenticated');
$$;

create function pg_temp.act_as(user_id uuid)
returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', user_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

select pg_temp.new_user('00000000-0000-0000-0000-0000000000c1', 'coach@school.edu', 'Coach');
select pg_temp.new_user('00000000-0000-0000-0000-0000000000a1', 'ann@gmail.com', 'Ann');
select pg_temp.new_user('00000000-0000-0000-0000-0000000000a2', 'ben@gmail.com', 'Ben');
select pg_temp.new_user('00000000-0000-0000-0000-0000000000f1', 'outsider@gmail.com', 'Olly');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
create temp table team on commit drop as select public.create_team('Test Crew', 'UTC', 'coach') as id;
reset role;
grant select on team to authenticated;
insert into public.memberships (team_id, user_id, role)
select id, u, 'athlete' from team,
  unnest(array['00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2']::uuid[]) u;

-- ---------------------------------------------------------------------------
-- Second email
-- ---------------------------------------------------------------------------

select throws_ok(
  $$ select public.create_email_code('00000000-0000-0000-0000-0000000000a1', 'coach@school.edu') $$,
  'P0001', 'This email is already used by another account', 'Can''t claim someone else''s verified email'
);
select throws_ok(
  $$ select public.create_email_code('00000000-0000-0000-0000-0000000000a1', 'nonsense') $$,
  'P0001', null, 'Must look like an email'
);
create temp table code on commit drop as
  select public.create_email_code('00000000-0000-0000-0000-0000000000a1', ' Ann@Rowing.School.edu ') as value;
select matches((select value from code), '^[0-9]{6}$', 'The code is six digits');
select isnt((select code_hash from public.email_codes where user_id = '00000000-0000-0000-0000-0000000000a1'),
  (select value from code), 'The code itself isn''t stored');
select throws_ok(
  $$ select public.create_email_code('00000000-0000-0000-0000-0000000000a1', 'ann@school.edu') $$,
  'P0001', 'Wait a minute before asking for another code', 'One code a minute'
);
select is(public.confirm_email_code('00000000-0000-0000-0000-0000000000a1', 'abcdef'), 'wrong', 'A wrong code is refused');
select is((select attempts::int from public.email_codes where user_id = '00000000-0000-0000-0000-0000000000a1'),
  1, 'Wrong tries are counted');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select throws_ok(
  $$ select public.create_email_code('00000000-0000-0000-0000-0000000000a1', 'x@school.edu') $$,
  '42501', null, 'The app can''t ask for a code directly'
);
select throws_ok($$ select * from public.email_codes $$, '42501', null, 'The app can''t read codes');
reset role;

-- The team starts requiring a school email.
update public.teams set require_email_domain = true, allowed_domains = '{school.edu}' where id = (select id from team);
select isnt((select grace_until from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a1'),
  null, 'Ann gets a grace period');
select is(public.confirm_email_code('00000000-0000-0000-0000-0000000000a1', (select value from code)),
  'ok', 'The right code is accepted');
select is((select email from public.user_emails where user_id = '00000000-0000-0000-0000-0000000000a1' and kind = 'secondary' and verified_at is not null),
  'ann@rowing.school.edu', 'Her school email is saved, verified');
select is((select grace_until from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a1'),
  null, 'Which ends her grace period (a subdomain counts)');
select is(public.confirm_email_code('00000000-0000-0000-0000-0000000000a1', (select value from code)),
  'expired', 'A code only works once');

-- Five wrong tries use a code up.
create temp table bens on commit drop as
  select public.create_email_code('00000000-0000-0000-0000-0000000000a2', 'ben@school.edu') as value;
do $$ begin for i in 1..5 loop perform public.confirm_email_code('00000000-0000-0000-0000-0000000000a2', 'nope'); end loop; end $$;
select is(public.confirm_email_code('00000000-0000-0000-0000-0000000000a2', (select value from bens)),
  'expired', 'After five wrong tries even the right code is refused');

-- ---------------------------------------------------------------------------
-- Locked out
-- ---------------------------------------------------------------------------

update public.memberships set grace_until = now() - interval '1 hour' where user_id = '00000000-0000-0000-0000-0000000000a2';
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a2');
select is((select count(*)::int from public.teams), 0, 'Ben can''t see the team any more');
select is((select team_name from public.my_locked_teams()), 'Test Crew', 'But is told which team it is');
select throws_ok(format('select * from public.locked_out_members(%L)', (select id from team)),
  'P0001', null, 'Members can''t list who''s locked out');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select is((select name from public.locked_out_members((select id from team))), 'Ben', 'Coaches can');
reset role;
update public.teams set require_email_domain = false where id = (select id from team);

-- ---------------------------------------------------------------------------
-- Profile photos
-- ---------------------------------------------------------------------------

select throws_ok(
  $$ update public.profiles set avatar_path = '00000000-0000-0000-0000-0000000000c1/x.jpg' where id = '00000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'A profile can''t use someone else''s photo'
);
insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-0000000000a1/x.jpg');
update public.profiles set avatar_path = '00000000-0000-0000-0000-0000000000a1/x.jpg' where id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select is((select count(*)::int from storage.objects where bucket_id = 'avatars'
  and name like '00000000-0000-0000-0000-0000000000a1/%'), 1, 'Teammates can see the photo');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('avatars', '00000000-0000-0000-0000-0000000000a1/y.jpg') $$,
  '42501', null, 'You can''t upload into someone else''s folder'
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000f1');
select is((select count(*)::int from storage.objects where bucket_id = 'avatars'), 0, 'Strangers can''t see it');
reset role;

-- ---------------------------------------------------------------------------
-- Seasons
-- ---------------------------------------------------------------------------

-- A season that starts midweek still gives its first week a target.
update public.seasons set start_date = public.week_monday(start_date) + 2 where team_id = (select id from team);
select is(
  (select min_credits from public.period_target((select id from team),
    (select public.week_monday(start_date) from public.seasons where team_id = (select id from team)))),
  12.0, 'The week a team is created in has a target'
);

create temp table first_season on commit drop as
  select s.* from public.seasons s where team_id = (select id from team);
grant select on first_season to authenticated;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select throws_ok(
  $$ select public.add_season((select id from team), 'Overlap', (select end_date from first_season), (select end_date + 30 from first_season)) $$,
  '23P01', null, 'Seasons can''t overlap'
);
select lives_ok(
  $$ select public.add_season((select id from team), 'Next', (select end_date + 1 from first_season), (select end_date + 90 from first_season), (select id from first_season)) $$,
  'A coach can add a season after it'
);
select is(
  (select t.min_credits from public.targets t join public.seasons s on s.id = t.season_id where s.name = 'Next' and s.team_id = (select id from team)),
  12.0, 'It starts with the copied target'
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select throws_ok(
  $$ select public.add_season((select id from team), 'Mine', (select end_date + 200 from first_season), (select end_date + 300 from first_season)) $$,
  '42501', null, 'Athletes can''t add seasons'
);
reset role;

-- ---------------------------------------------------------------------------
-- Repeating events
-- ---------------------------------------------------------------------------

insert into public.calendar_events (id, team_id, kind, title, event_date, series_id)
select ('00000000-0000-0000-0000-0000000000e' || n)::uuid, (select id from team), 'workout', 'Steady',
  date '2027-03-01' + 7 * (n - 1), '00000000-0000-0000-0000-00000000005e'
from generate_series(1, 4) n;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select throws_ok(
  $$ select public.update_event_series('00000000-0000-0000-0000-0000000000e2', true, 'workout', 'Hacked', '2027-03-08') $$,
  'P0001', null, 'Athletes can''t change a series'
);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select is(
  public.update_event_series('00000000-0000-0000-0000-0000000000e2', false, 'workout', 'Hard', '2027-03-10'),
  3, 'This and later ones: three of four change'
);
select is(
  (select string_agg(title || ' ' || to_char(event_date, 'MM-DD'), ', ' order by event_date) from public.calendar_events where team_id = (select id from team)),
  'Steady 03-01, Hard 03-10, Hard 03-17, Hard 03-24', 'Each moves by the same two days'
);
select is(
  public.update_event_series('00000000-0000-0000-0000-0000000000e3', true, 'workout', 'All', '2027-03-17'),
  4, 'Or the whole series'
);
reset role;

-- ---------------------------------------------------------------------------
-- Notifications
-- ---------------------------------------------------------------------------

insert into public.sessions (id, team_id, athlete_id, logged_by, activity_type_id, session_date, duration_seconds)
select '00000000-0000-0000-0000-000000000051', t.id, '00000000-0000-0000-0000-0000000000a1',
  '00000000-0000-0000-0000-0000000000a1', a.id, public.team_today(t.id), 600
from team t join public.activity_types a on a.team_id = t.id and a.name = 'Erg';

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
insert into public.comments (team_id, session_id, body)
values ((select id from team), '00000000-0000-0000-0000-000000000051', 'Nice');
select is(public.nudge((select id from team), '00000000-0000-0000-0000-0000000000a1'), 'unreachable',
  'Nobody to notify without a phone');
reset role;
select is((select count(*)::int from public.notification_outbox where user_id::text like '00000000-0000-0000-0000-%'), 0, 'And nothing is queued');

insert into public.push_tokens (token, user_id, platform) values ('ExponentPushToken[ann]', '00000000-0000-0000-0000-0000000000a1', 'ios');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
insert into public.comments (team_id, session_id, body)
values ((select id from team), '00000000-0000-0000-0000-000000000051', 'Great pace');
insert into public.reactions (team_id, session_id, emoji)
values ((select id from team), '00000000-0000-0000-0000-000000000051', '🔥');
select is(public.nudge((select id from team), '00000000-0000-0000-0000-0000000000a1'), 'sent', 'A coach can nudge');
select is(public.nudge((select id from team), '00000000-0000-0000-0000-0000000000a1'), 'recent', 'Once a day');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
insert into public.comments (team_id, session_id, body)
values ((select id from team), '00000000-0000-0000-0000-000000000051', 'Thanks');
select throws_ok(format('select public.nudge(%L, %L)', (select id from team), '00000000-0000-0000-0000-0000000000a2'),
  'P0001', null, 'Athletes can''t nudge');
insert into public.notification_settings (kind, enabled) values ('comment', false);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
insert into public.comments (team_id, session_id, body)
values ((select id from team), '00000000-0000-0000-0000-000000000051', 'Unheard');
reset role;
select is(
  (select string_agg(kind::text, ',' order by kind) from public.notification_outbox where user_id = '00000000-0000-0000-0000-0000000000a1'),
  'comment,reaction,nudge', 'One each: not for her own comment, nor once comments are off'
);
update public.sessions set verification_status = 'flagged' where id = '00000000-0000-0000-0000-000000000051';
select is((select count(*)::int from public.claim_notifications() where tokens = array['ExponentPushToken[ann]']), 4,
  'The sender gets them all, including the flag');
select is((select count(*)::int from public.claim_notifications() where tokens = array['ExponentPushToken[ann]']), 0,
  'And never the same one twice');

-- ---------------------------------------------------------------------------
-- Photo-check retries
-- ---------------------------------------------------------------------------

insert into public.verification_checks (team_id, session_id, status, created_at, started_at)
select id, '00000000-0000-0000-0000-000000000051', 'running', now() - interval '1 hour', now() - interval '1 hour' from team;
select ok('00000000-0000-0000-0000-000000000051' in (select session_id from public.stuck_checks(100)),
  'A check that stopped halfway is picked up again');

-- ---------------------------------------------------------------------------
-- Deleting an account
-- ---------------------------------------------------------------------------

select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1');
select throws_like($$ select public.leave_all_teams() $$, '%only admin of Test Crew%', 'A last coach has to hand over first');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select public.leave_all_teams();
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000000a1';
select is(
  (select count(*)::int from public.sessions where id = '00000000-0000-0000-0000-000000000051')
  + (select count(*)::int from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'),
  0, 'Deleting the account removes the profile and its workouts'
);

select * from finish();
rollback;
