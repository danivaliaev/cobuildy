-- Digest candidates: a person ticks the ones that go into the issue, and each card carries a Russian reading copy.
-- Additive only: no existing digest or row is changed or removed.
alter table hub.digest_items
  add column if not exists is_selected boolean not null default false,
  add column if not exists translation_ru jsonb,
  add column if not exists translation_stale boolean not null default false;

comment on column hub.digest_items.is_selected is 'Ticked by a person: goes into the issue (Copy for Substack). Candidates start unticked.';
comment on column hub.digest_items.translation_ru is 'Russian reading copy {headline, summary, why_relevant}. For internal reading only, never sent.';
comment on column hub.digest_items.translation_stale is 'True when the text was edited after the translation was made.';
