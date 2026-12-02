-- Employee: staff who work with projects, companies and the funnel, but never see investors.
-- Kept in its own migration: a new enum value cannot be used in the transaction that adds it.
alter type public.user_role add value if not exists 'employee';
