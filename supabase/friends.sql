-- FRAGLINE friends (run once in Supabase → SQL Editor; safe to run again).
-- Friend requests + friend list. Online status and lobby invites go through Realtime (no tables needed).
create table if not exists public.friendships (
  user_id uuid not null references public.profiles(id) on delete cascade,   -- who sent the request
  friend_id uuid not null references public.profiles(id) on delete cascade, -- who received it
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);
create index if not exists friendships_friend_idx on public.friendships(friend_id);
alter table public.friendships enable row level security;
drop policy if exists "friendships: see own" on public.friendships;
create policy "friendships: see own" on public.friendships for select to authenticated using (auth.uid() = user_id or auth.uid() = friend_id);
revoke insert, update, delete on public.friendships from anon, authenticated;
grant select on public.friendships to authenticated;

create or replace function public.send_friend_request(p_username text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); other uuid; st text;
begin
  if me is null then raise exception 'Not signed in'; end if;
  select id into other from profiles where lower(username) = lower(trim(p_username));
  if other is null then raise exception 'No player called "%"', trim(p_username); end if;
  if other = me then raise exception 'That is you'; end if;
  select status into st from friendships where user_id = me and friend_id = other;
  if st = 'accepted' then return 'already'; end if;
  if st = 'pending' then return 'pending'; end if;
  select status into st from friendships where user_id = other and friend_id = me;
  if st = 'accepted' then return 'already'; end if;
  if st = 'pending' then update friendships set status = 'accepted' where user_id = other and friend_id = me; return 'accepted'; end if;
  if (select count(*) from friendships where user_id = me or friend_id = me) >= 200 then raise exception 'Friend list is full (200)'; end if;
  insert into friendships(user_id, friend_id) values (me, other);
  return 'sent';
end $$;

create or replace function public.respond_friend_request(p_from uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in'; end if;
  if p_accept then update friendships set status = 'accepted' where user_id = p_from and friend_id = me and status = 'pending';
  else delete from friendships where user_id = p_from and friend_id = me and status = 'pending'; end if;
end $$;

create or replace function public.remove_friend(p_other uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Not signed in'; end if;
  delete from friendships where (user_id = me and friend_id = p_other) or (user_id = p_other and friend_id = me);
end $$;

create or replace function public.list_friends() returns table(id uuid, username text, level int, title text, badge text, state text)
language sql security definer stable set search_path = public as $$
  select p.id, p.username, p.level, p.title, p.badge,
         case when f.status = 'accepted' then 'friend' when f.user_id = auth.uid() then 'outgoing' else 'incoming' end
  from friendships f
  join profiles p on p.id = case when f.user_id = auth.uid() then f.friend_id else f.user_id end
  where f.user_id = auth.uid() or f.friend_id = auth.uid()
  order by p.username;
$$;

revoke all on function public.send_friend_request(text), public.respond_friend_request(uuid, boolean), public.remove_friend(uuid), public.list_friends() from public, anon;
grant execute on function public.send_friend_request(text), public.respond_friend_request(uuid, boolean), public.remove_friend(uuid), public.list_friends() to authenticated;
