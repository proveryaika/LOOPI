-- LOOPI community features: private messaging, notifications, reports and blocking.
create table if not exists public.blocks (
  blocker_id uuid not null references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint blocks_no_self check (blocker_id <> blocked_id)
);
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('like','comment','follow')),
  video_id uuid references public.videos(id) on delete cascade,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  check (user_id <> actor_id)
);
create index if not exists notifications_user_created_idx on public.notifications(user_id, created_at desc);
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  target_type text not null check (target_type in ('video','profile','comment')),
  target_id uuid not null,
  reason text not null check (reason in ('spam','harassment','hate','dangerous','sexual','copyright','other')),
  details text not null default '' check (char_length(details) <= 1000),
  status text not null default 'pending' check (status in ('pending','reviewed','actioned','dismissed')),
  created_at timestamptz not null default now()
);
create index if not exists reports_status_created_idx on public.reports(status, created_at);
create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender_id <> recipient_id)
);
create index if not exists direct_messages_pair_created_idx on public.direct_messages(sender_id, recipient_id, created_at desc);
create index if not exists direct_messages_recipient_created_idx on public.direct_messages(recipient_id, created_at desc);

alter table public.blocks enable row level security;
alter table public.notifications enable row level security;
alter table public.reports enable row level security;
alter table public.direct_messages enable row level security;

create policy "Users read their own blocks" on public.blocks for select to authenticated using ((select auth.uid()) = blocker_id);
create policy "Users block as themselves" on public.blocks for insert to authenticated with check ((select auth.uid()) = blocker_id);
create policy "Users unblock themselves" on public.blocks for delete to authenticated using ((select auth.uid()) = blocker_id);

create policy "Users read their notifications" on public.notifications for select to authenticated using ((select auth.uid()) = user_id);
create policy "Users mark own notifications read" on public.notifications for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Users delete own notifications" on public.notifications for delete to authenticated using ((select auth.uid()) = user_id);

create policy "Users submit reports" on public.reports for insert to authenticated with check ((select auth.uid()) = reporter_id);
create policy "Users read own reports" on public.reports for select to authenticated using ((select auth.uid()) = reporter_id);

create policy "Message participants can read" on public.direct_messages for select to authenticated using ((select auth.uid()) = sender_id or (select auth.uid()) = recipient_id);
create policy "Recipients mark messages read" on public.direct_messages for update to authenticated using ((select auth.uid()) = recipient_id) with check ((select auth.uid()) = recipient_id);
create policy "Senders delete their messages" on public.direct_messages for delete to authenticated using ((select auth.uid()) = sender_id);

grant select, insert, delete on public.blocks to authenticated;
grant select, insert, update, delete on public.notifications to authenticated;
grant select, insert on public.reports to authenticated;
grant select, insert, delete on public.direct_messages to authenticated;
grant update (is_read) on public.notifications to authenticated;
grant update (read_at) on public.direct_messages to authenticated;

create schema if not exists private;
create or replace function private.are_blocked(p_a uuid, p_b uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select case when auth.uid() is null or auth.uid() not in (p_a, p_b) then true
    else exists (select 1 from public.blocks b
      where (b.blocker_id = p_a and b.blocked_id = p_b)
         or (b.blocker_id = p_b and b.blocked_id = p_a))
  end;
$$;
revoke all on function private.are_blocked(uuid, uuid) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.are_blocked(uuid, uuid) to authenticated;

create policy "Notifications must match a real interaction" on public.notifications
for insert to authenticated with check (
  (select auth.uid()) = actor_id and user_id <> actor_id
  and not private.are_blocked(actor_id, user_id)
  and (
    (type = 'follow' and exists (select 1 from public.follows f where f.follower_id = actor_id and f.following_id = user_id))
    or (type = 'like' and video_id is not null and exists (
      select 1 from public.video_likes l join public.videos v on v.id = l.video_id
      where l.video_id = notifications.video_id and l.user_id = actor_id and v.user_id = notifications.user_id))
    or (type = 'comment' and video_id is not null and exists (
      select 1 from public.comments c join public.videos v on v.id = c.video_id
      where c.video_id = notifications.video_id and c.user_id = actor_id and v.user_id = notifications.user_id))
  )
);

create policy "Mutual followers can message unless blocked" on public.direct_messages
for insert to authenticated with check (
  (select auth.uid()) = sender_id
  and exists (select 1 from public.follows f where f.follower_id = sender_id and f.following_id = recipient_id)
  and exists (select 1 from public.follows f where f.follower_id = recipient_id and f.following_id = sender_id)
  and not private.are_blocked(sender_id, recipient_id)
);

drop policy if exists "Users follow as themselves" on public.follows;
create policy "Users follow as themselves" on public.follows
for insert to authenticated with check ((select auth.uid()) = follower_id and not private.are_blocked(follower_id, following_id));

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='direct_messages') then
    alter publication supabase_realtime add table public.direct_messages;
  end if;
end $$;
