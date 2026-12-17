-- Optional daily limit per host; null = use booking_config.max_per_day.
alter table public.host_availability add column if not exists max_per_day int;
update public.host_availability set max_per_day = 10 where host = 'gonzalo';
