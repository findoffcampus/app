-- ============================================================================
-- 0022 — editable links
--
-- The guide's "Watch Video Guide" button had its YouTube URL written into the
-- JavaScript. Publishing a new video would then mean a code change and a
-- deploy, for something that is not code — and the person who wants to change
-- it is the person holding a phone, not a laptop.
--
-- A key/value table rather than another column on `platform_config`, because
-- there will be more of these: a WhatsApp community, an Instagram page, a
-- support number. One row each, edited in the dashboard, live immediately.
--
-- `label` is here too. When the video changes the button often should as well
-- ("Watch the 2-minute tour" reads better than a generic label), and having to
-- ship code to change the words would defeat the point.
-- ============================================================================

create table if not exists public.app_links (
  key         text primary key check (key = lower(trim(key)) and length(key) between 2 and 40),
  url         text not null check (url ~ '^https?://'),
  label       text not null default 'Open' check (length(trim(label)) between 1 and 40),

  -- Turn a link off without deleting the row, so the previous URL is still
  -- there to put back.
  active      boolean not null default true,

  note        text,
  updated_at  timestamptz not null default now()
);

comment on table public.app_links is
  'Outbound links the app shows. Edited in the dashboard; no deploy needed.';

insert into public.app_links (key, url, label, note) values
  ('guide_video',
   'https://youtu.be/9HurafRKLso?si=2eKtIsrLFUeZmyhc',
   'Watch Video Guide',
   'Shown on the "How this works" screen. Replace the URL when a new walkthrough goes up.')
on conflict (key) do nothing;

alter table public.app_links enable row level security;

-- Everyone reads. These are public links by definition — the whole point is
-- that they are shown to people who are not signed in.
drop policy if exists app_links_read on public.app_links;
create policy app_links_read on public.app_links
  for select using (active);

drop policy if exists app_links_admin on public.app_links;
create policy app_links_admin on public.app_links
  for all
  using (public.has_role('admin'))
  with check (public.has_role('admin'));
