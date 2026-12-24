-- More things to be told about. On its own because Postgres can't use a new
-- enum value in the same transaction that adds it.
alter type public.notification_kind add value if not exists 'flag';
alter type public.notification_kind add value if not exists 'reminder';
alter type public.notification_kind add value if not exists 'nudge';
