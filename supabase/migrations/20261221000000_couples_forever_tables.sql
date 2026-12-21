-- Couples Forever — Supabase 스키마
-- 이 프로젝트는 다른 앱과 함께 쓰므로 모든 객체에 cf_ 접두사를 붙입니다.
-- 쓰기는 전부 SECURITY DEFINER RPC 로만, 읽기는 RLS 로 보호합니다.

-- ───────────────────────── 테이블 ─────────────────────────
create table public.cf_characters (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  nickname     text not null check (char_length(nickname) between 2 and 12),
  gender       text not null check (gender in ('M','F')),
  skin         text not null check (skin ~ '^#[0-9a-fA-F]{6}$'),
  hair_style   text not null check (hair_style in ('short','long','bob','twin','bun','spiky')),
  hair_color   text not null check (hair_color ~ '^#[0-9a-fA-F]{6}$'),
  top_color    text not null check (top_color ~ '^#[0-9a-fA-F]{6}$'),
  bottom_color text not null check (bottom_color ~ '^#[0-9a-fA-F]{6}$'),
  accessory    text not null default 'none' check (accessory in ('none','cap','ribbon','glasses','beanie','flower','crown')),
  bio          text not null default '' check (char_length(bio) <= 80),
  updated_at   timestamptz not null default now()
);
create unique index cf_characters_nickname_key on public.cf_characters (lower(nickname));

create table public.cf_likes (
  from_id    uuid not null references auth.users(id) on delete cascade,
  to_id      uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id)
);
create index cf_likes_to_idx on public.cf_likes (to_id);

create table public.cf_couple_requests (
  id         bigint generated always as identity primary key,
  from_id    uuid not null references auth.users(id) on delete cascade,
  to_id      uuid not null references auth.users(id) on delete cascade,
  message    text not null default '' check (char_length(message) <= 100),
  status     text not null default 'pending' check (status in ('pending','accepted','declined','cancelled')),
  created_at timestamptz not null default now()
);
create index cf_requests_to_idx on public.cf_couple_requests (to_id, status);
create index cf_requests_from_idx on public.cf_couple_requests (from_id, status);

create table public.cf_couples (
  id              bigint generated always as identity primary key,
  user_a          uuid not null references auth.users(id) on delete cascade,
  user_b          uuid not null references auth.users(id) on delete cascade,
  started_on      date not null,                -- 사귄 날 = D+1
  affection       int  not null default 0,
  checkin_a       date,
  checkin_b       date,
  chat_gain_day   date,
  chat_gain_count int  not null default 0,
  ping_a          timestamptz,                  -- 광장에서 함께 있음 신호
  ping_b          timestamptz,
  together_at     timestamptz,
  hug_at          timestamptz,
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  ended_at        timestamptz
);
create unique index cf_couples_active_a on public.cf_couples (user_a) where active;
create unique index cf_couples_active_b on public.cf_couples (user_b) where active;

create table public.cf_couple_events (
  id         bigint generated always as identity primary key,
  couple_id  bigint not null references public.cf_couples(id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 30),
  date       date not null,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index cf_events_couple_idx on public.cf_couple_events (couple_id);

create table public.cf_posts (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  author_name text not null,
  category    text not null default 'free' check (category in ('free','love','date','question')),
  title       text not null check (char_length(title) between 1 and 60),
  body        text not null check (char_length(body) between 1 and 3000),
  created_at  timestamptz not null default now()
);

create table public.cf_post_likes (
  post_id bigint not null references public.cf_posts(id) on delete cascade,
  user_id uuid   not null references auth.users(id) on delete cascade,
  primary key (post_id, user_id)
);

create table public.cf_comments (
  id         bigint generated always as identity primary key,
  post_id    bigint not null references public.cf_posts(id) on delete cascade,
  user_id    uuid   not null references auth.users(id) on delete cascade,
  body       text   not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index cf_comments_post_idx on public.cf_comments (post_id, id);

create table public.cf_messages (
  id          bigint generated always as identity primary key,
  channel     text not null,                    -- 'plaza' 또는 'dm:<uuid>:<uuid>'
  from_id     uuid references auth.users(id) on delete cascade,  -- null = 시스템 공지
  to_id       uuid references auth.users(id) on delete cascade,
  from_name   text,
  from_gender text,
  body        text not null check (char_length(body) between 1 and 300),
  created_at  timestamptz not null default now()
);
create index cf_messages_channel_idx on public.cf_messages (channel, id);
create index cf_messages_from_idx on public.cf_messages (from_id, created_at);
create index cf_messages_to_idx on public.cf_messages (to_id);

create table public.cf_notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null,
  payload    jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index cf_notifications_user_idx on public.cf_notifications (user_id, id);

-- ───────────────────────── RLS ─────────────────────────
alter table public.cf_characters      enable row level security;
alter table public.cf_likes           enable row level security;
alter table public.cf_couple_requests enable row level security;
alter table public.cf_couples         enable row level security;
alter table public.cf_couple_events   enable row level security;
alter table public.cf_posts           enable row level security;
alter table public.cf_post_likes      enable row level security;
alter table public.cf_comments        enable row level security;
alter table public.cf_messages        enable row level security;
alter table public.cf_notifications   enable row level security;

create policy "cf_characters_read" on public.cf_characters for select to authenticated using (true);
create policy "cf_posts_read" on public.cf_posts for select to authenticated using (true);
create policy "cf_comments_read" on public.cf_comments for select to authenticated using (true);
-- 광장 메시지는 모두, 1:1 메시지는 당사자만
create policy "cf_messages_read" on public.cf_messages for select to authenticated
  using (channel = 'plaza' or from_id = (select auth.uid()) or to_id = (select auth.uid()));
create policy "cf_notifications_read" on public.cf_notifications for select to authenticated
  using (user_id = (select auth.uid()));
-- 나머지 테이블은 정책 없음 = 클라이언트 직접 접근 불가 (RPC 로만)

alter publication supabase_realtime add table public.cf_messages, public.cf_notifications, public.cf_posts, public.cf_comments;

