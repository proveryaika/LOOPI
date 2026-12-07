create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (char_length(username) between 3 and 24),
  display_name text not null default 'Пользователь' check (char_length(display_name) between 1 and 40),
  avatar_url text,
  created_at timestamptz not null default now()
);
create table public.videos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  caption text not null default '' check (char_length(caption) <= 180),
  storage_path text not null unique,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now()
);
create index videos_feed_idx on public.videos(status, created_at desc);
create index videos_user_idx on public.videos(user_id, created_at desc);
create table public.video_likes (
  video_id uuid not null references public.videos(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (video_id, user_id)
);
create table public.saved_videos (
  video_id uuid not null references public.videos(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (video_id, user_id)
);
create table public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);
alter table public.profiles enable row level security;
alter table public.videos enable row level security;
alter table public.video_likes enable row level security;
alter table public.saved_videos enable row level security;
alter table public.follows enable row level security;
create policy "Profiles are visible to signed-in viewers" on public.profiles for select to authenticated using (true);
create policy "Users create their own profile" on public.profiles for insert to authenticated with check ((select auth.uid()) = id);
create policy "Users update their own profile" on public.profiles for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);
create policy "Approved videos and own submissions are visible" on public.videos for select to authenticated using (status = 'approved' or user_id = (select auth.uid()));
create policy "Signed-in users submit videos for review" on public.videos for insert to authenticated with check (user_id = (select auth.uid()) and status = 'pending' and coalesce((auth.jwt()->>'is_anonymous')::boolean, false) = false);
create policy "Users delete their own videos" on public.videos for delete to authenticated using (user_id = (select auth.uid()));
create policy "Likes are visible to signed-in viewers" on public.video_likes for select to authenticated using (true);
create policy "Users like as themselves" on public.video_likes for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Users remove their own likes" on public.video_likes for delete to authenticated using (user_id = (select auth.uid()));
create policy "Users read their saved videos" on public.saved_videos for select to authenticated using (user_id = (select auth.uid()));
create policy "Users save videos as themselves" on public.saved_videos for insert to authenticated with check (user_id = (select auth.uid()));
create policy "Users remove their saved videos" on public.saved_videos for delete to authenticated using (user_id = (select auth.uid()));
create policy "Follows are visible to signed-in viewers" on public.follows for select to authenticated using (true);
create policy "Users follow as themselves" on public.follows for insert to authenticated with check (follower_id = (select auth.uid()) and follower_id <> following_id);
create policy "Users unfollow themselves" on public.follows for delete to authenticated using (follower_id = (select auth.uid()));
grant select, insert, update on public.profiles to authenticated;
grant select, insert, delete on public.videos to authenticated;
grant select, insert, delete on public.video_likes to authenticated;
grant select, insert, delete on public.saved_videos to authenticated;
grant select, insert, delete on public.follows to authenticated;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('loopi-videos', 'loopi-videos', false, 104857600, array['video/mp4','video/webm','video/quicktime']) on conflict (id) do nothing;
create policy "View approved videos or own uploads" on storage.objects for select to authenticated using (bucket_id = 'loopi-videos' and exists (select 1 from public.videos v where v.storage_path = name and (v.status = 'approved' or v.user_id = (select auth.uid()))));
create policy "Registered users upload their own videos" on storage.objects for insert to authenticated with check (bucket_id = 'loopi-videos' and (storage.foldername(name))[1] = (select auth.uid())::text and coalesce((auth.jwt()->>'is_anonymous')::boolean, false) = false);
create policy "Owners delete their own video files" on storage.objects for delete to authenticated using (bucket_id = 'loopi-videos' and (storage.foldername(name))[1] = (select auth.uid())::text);
