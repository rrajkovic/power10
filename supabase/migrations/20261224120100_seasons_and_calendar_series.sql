-- Several seasons per team, and changing a whole repeating series at once.

-- ---------------------------------------------------------------------------
-- 1. A team's seasons can't overlap: each day belongs to at most one.
-- ---------------------------------------------------------------------------

create extension if not exists btree_gist with schema extensions;

alter table public.seasons add constraint seasons_no_overlap
  exclude using gist (team_id with =, daterange(start_date, end_date, '[]') with &&);

-- A target period belongs to the season its first day is in. When a season
-- starts partway through a period (a team created on a Wednesday), that first
-- period belongs to it too: before, it had no target at all and counted as a
-- miss in the hit rate and streaks.
create function public.season_for_period(team uuid, p_start date)
returns public.seasons
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.seasons := public.season_at(team, p_start);
  p_end date;
begin
  if s.id is null then
    select case t.target_period
        when 'week' then p_start + 6
        when 'two_weeks' then p_start + 13
        else (p_start + interval '1 month' - interval '1 day')::date
      end into p_end
    from public.teams t where t.id = team;
    select x.* into s from public.seasons x
    where x.team_id = team and x.start_date > p_start and x.start_date <= p_end
    order by x.start_date
    limit 1;
  end if;
  return s;
end;
$$;

revoke execute on function public.season_for_period(uuid, date) from public, anon, authenticated;

-- The same as before, with season_for_period instead of season_at.
create or replace function public.period_target(
  team uuid,
  p_start date,
  activity_type uuid default null,
  out min_credits numeric,
  out max_credits numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  s public.seasons := public.season_for_period(team, p_start);
  o public.target_overrides;
  t public.targets;
begin
  if s.id is null then
    return;
  end if;

  select * into o from public.target_overrides
  where season_id = s.id
    and period_start = p_start
    and activity_type_id is not distinct from activity_type;
  if found then
    min_credits := o.min_credits;
    max_credits := o.max_credits;
    return;
  end if;

  select * into t from public.targets
  where season_id = s.id and activity_type_id is not distinct from activity_type;
  if found then
    min_credits := t.min_credits;
    max_credits := t.max_credits;
  end if;
end;
$$;

-- Adds a season that starts with another one's targets (or none).
create function public.add_season(
  team uuid,
  season_name text,
  first_day date,
  last_day date,
  copy_targets_from uuid default null
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  new_id uuid;
begin
  -- Runs as the caller: row-level security only lets admins do this.
  insert into public.seasons (team_id, name, start_date, end_date)
  values (team, trim(season_name), first_day, last_day)
  returning id into new_id;

  insert into public.targets (team_id, season_id, activity_type_id, min_credits, max_credits)
  select team, new_id, t.activity_type_id, t.min_credits, t.max_credits
  from public.targets t
  where t.season_id = copy_targets_from and t.team_id = team;

  return new_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Changing a repeating event
-- ---------------------------------------------------------------------------

-- Applies the same change to a repeating event and its later ones (or all of
-- them). Moving the event's date moves the others by as many days. Returns
-- how many events changed.
create function public.update_event_series(
  event uuid,
  whole_series boolean,
  new_kind public.calendar_event_kind,
  new_title text,
  new_date date,
  new_description text default null,
  new_start_time time default null,
  new_activity_type_id uuid default null,
  new_intensity_id uuid default null
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  e public.calendar_events;
  changed integer;
begin
  -- Runs as the caller: members can read events, only admins can change them.
  select * into e from public.calendar_events where id = event;
  if not found or e.series_id is null then
    raise exception 'This isn’t a repeating event';
  end if;

  update public.calendar_events c
  set kind = new_kind,
      title = trim(new_title),
      description = new_description,
      event_date = c.event_date + (new_date - e.event_date),
      start_time = new_start_time,
      activity_type_id = new_activity_type_id,
      intensity_id = new_intensity_id
  where c.series_id = e.series_id
    and c.team_id = e.team_id
    and (whole_series or c.event_date >= e.event_date);
  get diagnostics changed = row_count;

  if changed = 0 then
    raise exception 'Only coaches and admins can change the calendar';
  end if;
  return changed;
end;
$$;

revoke execute on function
  public.add_season(uuid, text, date, date, uuid),
  public.update_event_series(uuid, boolean, public.calendar_event_kind, text, date, text, time, uuid, uuid)
from public, anon;
grant execute on function
  public.add_season(uuid, text, date, date, uuid),
  public.update_event_series(uuid, boolean, public.calendar_event_kind, text, date, text, time, uuid, uuid)
to authenticated;
