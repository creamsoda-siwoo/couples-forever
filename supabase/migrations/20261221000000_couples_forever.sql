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

-- ───────────────────────── 내부 헬퍼 ─────────────────────────
create function public.cf_today() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'Asia/Seoul')::date
$$;

create function public.cf_uid() returns uuid language plpgsql stable set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception '로그인이 필요해요.'; end if;
  return u;
end $$;

create function public.cf_require_char(p_uid uuid) returns public.cf_characters
language plpgsql stable security definer set search_path = '' as $$
declare ch public.cf_characters;
begin
  select * into ch from public.cf_characters where user_id = p_uid;
  if not found then raise exception '먼저 캐릭터를 만들어 주세요.'; end if;
  return ch;
end $$;

create function public.cf_notify(p_user uuid, p_kind text, p_payload jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.cf_notifications (user_id, kind, payload) values (p_user, p_kind, coalesce(p_payload, '{}'));
  if random() < 0.02 then
    delete from public.cf_notifications where created_at < now() - interval '3 days';
  end if;
end $$;

create function public.cf_notify_couple(p_couple bigint, p_reason text, p_gained int) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.cf_couples;
begin
  select * into c from public.cf_couples where id = p_couple;
  if not found then return; end if;
  perform public.cf_notify(c.user_a, 'couple:update', jsonb_build_object('reason', p_reason, 'gained', p_gained));
  perform public.cf_notify(c.user_b, 'couple:update', jsonb_build_object('reason', p_reason, 'gained', p_gained));
end $$;

create function public.cf_profile_json(p_target uuid, p_viewer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare ch public.cf_characters; c public.cf_couples; pid uuid;
begin
  select * into ch from public.cf_characters where user_id = p_target;
  if not found then return null; end if;
  select * into c from public.cf_couples where active and (user_a = p_target or user_b = p_target);
  if found then pid := case when c.user_a = p_target then c.user_b else c.user_a end; end if;
  return jsonb_build_object(
    'id', ch.user_id, 'nickname', ch.nickname, 'gender', ch.gender, 'skin', ch.skin,
    'hair_style', ch.hair_style, 'hair_color', ch.hair_color, 'top_color', ch.top_color,
    'bottom_color', ch.bottom_color, 'accessory', ch.accessory, 'bio', ch.bio,
    'partner', case when pid is null then null else
      jsonb_build_object('id', pid, 'nickname', (select x.nickname from public.cf_characters x where x.user_id = pid)) end,
    'likes', (select count(*) from public.cf_likes l where l.to_id = p_target),
    'likedByMe', exists (select 1 from public.cf_likes l where l.from_id = p_viewer and l.to_id = p_target),
    'likesMe', exists (select 1 from public.cf_likes l where l.from_id = p_target and l.to_id = p_viewer)
  );
end $$;

create function public.cf_request_json(p_id bigint) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'status', r.status, 'message', r.message, 'createdAt', r.created_at,
    'from', jsonb_build_object('id', r.from_id, 'nickname', (select nickname from public.cf_characters where user_id = r.from_id)),
    'to',   jsonb_build_object('id', r.to_id,   'nickname', (select nickname from public.cf_characters where user_id = r.to_id)))
  from public.cf_couple_requests r where r.id = p_id
$$;

create function public.cf_pending_json(p_uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public.cf_request_json(r.id) order by r.id desc), '[]'::jsonb)
  from public.cf_couple_requests r
  where r.status = 'pending' and (r.to_id = p_uid or r.from_id = p_uid)
$$;

create function public.cf_couple_json(p_uid uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare c public.cf_couples; pid uuid; isa boolean; t date := public.cf_today();
begin
  select * into c from public.cf_couples where active and (user_a = p_uid or user_b = p_uid);
  if not found then return null; end if;
  isa := c.user_a = p_uid;
  pid := case when isa then c.user_b else c.user_a end;
  return jsonb_build_object(
    'id', c.id,
    'me', jsonb_build_object('id', p_uid, 'nickname', (select nickname from public.cf_characters where user_id = p_uid)),
    'partner', public.cf_profile_json(pid, p_uid),
    'startedOn', c.started_on,
    'affection', c.affection,
    'checkedInToday', coalesce((case when isa then c.checkin_a else c.checkin_b end) = t, false),
    'partnerCheckedInToday', coalesce((case when isa then c.checkin_b else c.checkin_a end) = t, false),
    'events', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'date', e.date) order by e.date)
                        from public.cf_couple_events e where e.couple_id = c.id), '[]'::jsonb),
    'today', t);
end $$;

create function public.cf_assert_can_couple(p_a uuid, p_b uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
declare a public.cf_characters; b public.cf_characters;
begin
  if p_a = p_b then raise exception '자기 자신에게는 신청할 수 없어요.'; end if;
  select * into a from public.cf_characters where user_id = p_a;
  if not found then raise exception '캐릭터가 있어야 커플이 될 수 있어요.'; end if;
  select * into b from public.cf_characters where user_id = p_b;
  if not found then raise exception '캐릭터가 있어야 커플이 될 수 있어요.'; end if;
  if a.gender = b.gender then raise exception '커플 신청은 이성에게만 할 수 있어요.'; end if;
  if exists (select 1 from public.cf_couples where active and (user_a = p_a or user_b = p_a)) then raise exception '이미 커플이에요.'; end if;
  if exists (select 1 from public.cf_couples where active and (user_a = p_b or user_b = p_b)) then raise exception '상대방은 이미 커플이에요.'; end if;
end $$;

create function public.cf_msg_json(m public.cf_messages) returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('id', m.id, 'channel', m.channel, 'body', m.body, 'createdAt', m.created_at,
    'fromId', m.from_id, 'toId', m.to_id, 'fromName', m.from_name, 'fromGender', m.from_gender)
$$;

-- ───────────────────────── 계정 / 캐릭터 ─────────────────────────
create function public.cf_me() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.cf_uid();
begin
  return jsonb_build_object(
    'user', jsonb_build_object('id', uid),
    'character', public.cf_profile_json(uid, uid),
    'couple', public.cf_couple_json(uid),
    'requests', public.cf_pending_json(uid));
end $$;

create function public.cf_save_character(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); nick text := btrim(coalesce(p->>'nickname', '')); old public.cf_characters;
begin
  if char_length(nick) < 2 or char_length(nick) > 12 then raise exception '닉네임은 2~12자로 입력해 주세요.'; end if;
  if coalesce(p->>'gender', '') not in ('M', 'F') then raise exception '성별을 선택해 주세요.'; end if;
  if exists (select 1 from public.cf_characters where lower(nickname) = lower(nick) and user_id <> uid) then
    raise exception '이미 사용 중인 닉네임이에요.';
  end if;
  select * into old from public.cf_characters where user_id = uid;
  if found and old.gender <> p->>'gender'
     and exists (select 1 from public.cf_couples where active and (user_a = uid or user_b = uid)) then
    raise exception '커플인 상태에서는 성별을 바꿀 수 없어요.';
  end if;
  begin
    insert into public.cf_characters (user_id, nickname, gender, skin, hair_style, hair_color, top_color, bottom_color, accessory, bio, updated_at)
    values (uid, nick, p->>'gender', p->>'skin', p->>'hair_style', p->>'hair_color', p->>'top_color', p->>'bottom_color',
            coalesce(nullif(p->>'accessory', ''), 'none'), left(btrim(coalesce(p->>'bio', '')), 80), now())
    on conflict (user_id) do update set
      nickname = excluded.nickname, gender = excluded.gender, skin = excluded.skin, hair_style = excluded.hair_style,
      hair_color = excluded.hair_color, top_color = excluded.top_color, bottom_color = excluded.bottom_color,
      accessory = excluded.accessory, bio = excluded.bio, updated_at = excluded.updated_at;
  exception
    when check_violation or not_null_violation then raise exception '캐릭터 정보가 올바르지 않아요.';
    when unique_violation then raise exception '이미 사용 중인 닉네임이에요.';
  end;
  return public.cf_profile_json(uid, uid);
end $$;

create function public.cf_profile(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); r jsonb;
begin
  r := public.cf_profile_json(p_id, uid);
  if r is null then raise exception '사용자를 찾을 수 없어요.'; end if;
  return r;
end $$;

create function public.cf_toggle_like(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); me public.cf_characters; liked boolean; mutual boolean := false;
begin
  me := public.cf_require_char(uid);
  if p_id = uid then raise exception '자기 자신에게는 호감을 보낼 수 없어요.'; end if;
  if not exists (select 1 from public.cf_characters where user_id = p_id) then raise exception '존재하지 않는 사용자예요.'; end if;
  if exists (select 1 from public.cf_likes where from_id = uid and to_id = p_id) then
    delete from public.cf_likes where from_id = uid and to_id = p_id;
    liked := false;
  else
    insert into public.cf_likes (from_id, to_id) values (uid, p_id);
    liked := true;
    mutual := exists (select 1 from public.cf_likes where from_id = p_id and to_id = uid);
    perform public.cf_notify(p_id, 'like', jsonb_build_object('from', jsonb_build_object('id', uid, 'nickname', me.nickname), 'mutual', mutual));
  end if;
  return jsonb_build_object('liked', liked, 'mutual', mutual);
end $$;

-- ───────────────────────── 커플 신청 / 승인 ─────────────────────────
create function public.cf_request_couple(p_to uuid, p_message text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); rid bigint; v jsonb;
begin
  perform public.cf_assert_can_couple(uid, p_to);
  if exists (select 1 from public.cf_couple_requests where status = 'pending'
             and ((from_id = uid and to_id = p_to) or (from_id = p_to and to_id = uid))) then
    raise exception '이미 진행 중인 커플 신청이 있어요.';
  end if;
  insert into public.cf_couple_requests (from_id, to_id, message)
  values (uid, p_to, left(btrim(coalesce(p_message, '')), 100)) returning id into rid;
  v := public.cf_request_json(rid);
  perform public.cf_notify(p_to, 'couple:request', v);
  return v;
end $$;

create function public.cf_respond_request(p_id bigint, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); r public.cf_couple_requests; cid bigint; v jsonb; na text; nb text;
begin
  perform pg_advisory_xact_lock(hashtext('cf_couples'));
  select * into r from public.cf_couple_requests where id = p_id for update;
  if not found or r.to_id <> uid then raise exception '커플 신청을 찾을 수 없어요.'; end if;
  if r.status <> 'pending' then raise exception '이미 처리된 신청이에요.'; end if;
  if not p_accept then
    update public.cf_couple_requests set status = 'declined' where id = p_id;
    v := public.cf_request_json(p_id);
    perform public.cf_notify(r.from_id, 'couple:response', jsonb_build_object('accepted', false, 'request', v));
    return jsonb_build_object('accepted', false, 'request', v);
  end if;
  perform public.cf_assert_can_couple(r.from_id, r.to_id);
  update public.cf_couple_requests set status = 'accepted' where id = p_id;
  update public.cf_couple_requests set status = 'cancelled'
   where status = 'pending' and (from_id in (r.from_id, r.to_id) or to_id in (r.from_id, r.to_id));
  insert into public.cf_couples (user_a, user_b, started_on) values (r.from_id, r.to_id, public.cf_today()) returning id into cid;
  v := public.cf_request_json(p_id);
  perform public.cf_notify(r.from_id, 'couple:response', jsonb_build_object('accepted', true, 'request', v));
  perform public.cf_notify_couple(cid, 'formed', 0);
  select nickname into na from public.cf_characters where user_id = r.from_id;
  select nickname into nb from public.cf_characters where user_id = r.to_id;
  insert into public.cf_messages (channel, body) values ('plaza', '💘 ' || na || ' ♥ ' || nb || ' 커플 탄생! 모두 축하해 주세요!');
  return jsonb_build_object('accepted', true, 'request', v, 'coupleId', cid);
end $$;

create function public.cf_cancel_request(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); r public.cf_couple_requests; v jsonb;
begin
  select * into r from public.cf_couple_requests where id = p_id for update;
  if not found or r.from_id <> uid or r.status <> 'pending' then raise exception '취소할 신청이 없어요.'; end if;
  update public.cf_couple_requests set status = 'cancelled' where id = p_id;
  v := public.cf_request_json(p_id);
  perform public.cf_notify(r.to_id, 'couple:cancelled', v);
  return v;
end $$;

-- ───────────────────────── 커플 / 호감도 / 디데이 ─────────────────────────
create function public.cf_couple() returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.cf_couple_json(public.cf_uid())
$$;

create function public.cf_checkin() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); c public.cf_couples; t date := public.cf_today(); isa boolean; both_today boolean; gained int;
begin
  select * into c from public.cf_couples where active and (user_a = uid or user_b = uid) for update;
  if not found then raise exception '커플만 출석할 수 있어요.'; end if;
  isa := c.user_a = uid;
  if coalesce((case when isa then c.checkin_a else c.checkin_b end) = t, false) then raise exception '오늘은 이미 출석했어요.'; end if;
  both_today := coalesce((case when isa then c.checkin_b else c.checkin_a end) = t, false);
  gained := 5 + case when both_today then 5 else 0 end;
  update public.cf_couples set
    checkin_a = case when isa then t else checkin_a end,
    checkin_b = case when isa then checkin_b else t end,
    affection = affection + gained
  where id = c.id;
  perform public.cf_notify_couple(c.id, 'checkin', gained);
  return jsonb_build_object('gained', gained, 'bothToday', both_today);
end $$;

create function public.cf_set_start(p_date date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); c public.cf_couples;
begin
  select * into c from public.cf_couples where active and (user_a = uid or user_b = uid);
  if not found then raise exception '커플이 아니에요.'; end if;
  if p_date is null or p_date < date '1950-01-01' then raise exception '날짜가 올바르지 않아요.'; end if;
  if p_date > public.cf_today() then raise exception '미래 날짜로는 설정할 수 없어요.'; end if;
  update public.cf_couples set started_on = p_date where id = c.id;
  perform public.cf_notify_couple(c.id, 'start', 0);
  return public.cf_couple_json(uid);
end $$;

create function public.cf_add_event(p_title text, p_date date) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); c public.cf_couples; t text := btrim(coalesce(p_title, ''));
begin
  select * into c from public.cf_couples where active and (user_a = uid or user_b = uid);
  if not found then raise exception '커플이 아니에요.'; end if;
  if char_length(t) < 1 or char_length(t) > 30 then raise exception '일정 이름은 1~30자로 입력해 주세요.'; end if;
  if p_date is null then raise exception '날짜를 골라 주세요.'; end if;
  if (select count(*) from public.cf_couple_events where couple_id = c.id) >= 30 then raise exception '디데이는 최대 30개까지 등록할 수 있어요.'; end if;
  insert into public.cf_couple_events (couple_id, title, date, created_by) values (c.id, t, p_date, uid);
  perform public.cf_notify_couple(c.id, 'event', 0);
  return public.cf_couple_json(uid);
end $$;

create function public.cf_delete_event(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); c public.cf_couples;
begin
  select * into c from public.cf_couples where active and (user_a = uid or user_b = uid);
  if not found then raise exception '커플이 아니에요.'; end if;
  delete from public.cf_couple_events where id = p_id and couple_id = c.id;
  if not found then raise exception '일정을 찾을 수 없어요.'; end if;
  perform public.cf_notify_couple(c.id, 'event', 0);
  return public.cf_couple_json(uid);
end $$;

create function public.cf_break_up() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); c public.cf_couples; pid uuid;
begin
  select * into c from public.cf_couples where active and (user_a = uid or user_b = uid) for update;
  if not found then raise exception '커플이 아니에요.'; end if;
  pid := case when c.user_a = uid then c.user_b else c.user_a end;
  update public.cf_couples set active = false, ended_at = now() where id = c.id;
  perform public.cf_notify(pid, 'couple:ended', jsonb_build_object('by', (select nickname from public.cf_characters where user_id = uid)));
  perform public.cf_notify_couple(c.id, 'ended', 0);
  return jsonb_build_object('partnerId', pid);
end $$;

-- 광장에서 함께 있음: 두 사람 모두 90초 안에 신호를 보내면 1분마다 +1
create function public.cf_together_tick() returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); c public.cf_couples; isa boolean; other timestamptz;
begin
  select * into c from public.cf_couples where active and (user_a = uid or user_b = uid) for update;
  if not found then return false; end if;
  isa := c.user_a = uid;
  update public.cf_couples set ping_a = case when isa then now() else ping_a end,
                               ping_b = case when isa then ping_b else now() end where id = c.id;
  other := case when isa then c.ping_b else c.ping_a end;
  if other is not null and other > now() - interval '90 seconds'
     and (c.together_at is null or c.together_at < now() - interval '55 seconds') then
    update public.cf_couples set affection = affection + 1, together_at = now() where id = c.id;
    perform public.cf_notify_couple(c.id, 'together', 1);
    return true;
  end if;
  return false;
end $$;

-- 포옹 이모트: 5분에 한 번 +3
create function public.cf_hug() returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); c public.cf_couples;
begin
  select * into c from public.cf_couples where active and (user_a = uid or user_b = uid) for update;
  if not found then return false; end if;
  if c.hug_at is not null and c.hug_at > now() - interval '5 minutes' then return false; end if;
  update public.cf_couples set affection = affection + 3, hug_at = now() where id = c.id;
  perform public.cf_notify_couple(c.id, 'hug', 3);
  return true;
end $$;

-- ───────────────────────── 채팅 ─────────────────────────
create function public.cf_send_message(p_to uuid, p_body text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); me public.cf_characters; b text := btrim(coalesce(p_body, '')); ch text; mid bigint;
        c public.cf_couples; t date := public.cf_today(); cnt int;
begin
  me := public.cf_require_char(uid);
  if char_length(b) < 1 or char_length(b) > 300 then raise exception '메시지는 1~300자로 입력해 주세요.'; end if;
  if exists (select 1 from public.cf_messages where from_id = uid and created_at > now() - interval '400 milliseconds') then
    raise exception '너무 빨라요! 잠시 후 다시 보내 주세요.';
  end if;
  if p_to is null then
    ch := 'plaza';
  else
    if p_to = uid or not exists (select 1 from public.cf_characters where user_id = p_to) then raise exception '받는 사람이 올바르지 않아요.'; end if;
    ch := 'dm:' || least(uid::text, p_to::text) || ':' || greatest(uid::text, p_to::text);
  end if;
  insert into public.cf_messages (channel, from_id, to_id, from_name, from_gender, body)
  values (ch, uid, p_to, me.nickname, me.gender, b) returning id into mid;

  if p_to is not null then
    select * into c from public.cf_couples
     where active and ((user_a = uid and user_b = p_to) or (user_a = p_to and user_b = uid)) for update;
    if found then
      cnt := case when c.chat_gain_day = t then c.chat_gain_count else 0 end;
      if cnt < 20 then
        update public.cf_couples set chat_gain_day = t, chat_gain_count = cnt + 1, affection = affection + 1 where id = c.id;
        perform public.cf_notify_couple(c.id, 'chat', 1);
      end if;
    end if;
  end if;
  return mid;
end $$;

create function public.cf_plaza_history() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public.cf_msg_json(m) order by m.id), '[]'::jsonb)
  from public.cf_messages m
  where public.cf_uid() is not null
    and m.id in (select id from public.cf_messages where channel = 'plaza' order by id desc limit 50)
$$;

create function public.cf_dm_history(p_other uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.cf_uid();
        ch text := 'dm:' || least(uid::text, p_other::text) || ':' || greatest(uid::text, p_other::text);
begin
  return (select coalesce(jsonb_agg(public.cf_msg_json(m) order by m.id), '[]'::jsonb)
          from public.cf_messages m
          where m.id in (select id from public.cf_messages where channel = ch order by id desc limit 50));
end $$;

create function public.cf_conversations() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.cf_uid();
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'userId', x.other, 'nickname', coalesce((select nickname from public.cf_characters where user_id = x.other), '?'),
      'gender', (select gender from public.cf_characters where user_id = x.other),
      'last', jsonb_build_object('body', x.body, 'createdAt', x.created_at)) order by x.id desc), '[]'::jsonb)
    from (
      select distinct on (m.channel) m.id, m.body, m.created_at,
             case when m.from_id = uid then m.to_id else m.from_id end as other
      from public.cf_messages m
      where m.channel like 'dm:%' and (m.from_id = uid or m.to_id = uid)
      order by m.channel, m.id desc
    ) x
  );
end $$;

-- ───────────────────────── 게시판 ─────────────────────────
create function public.cf_post_json(p public.cf_posts, p_viewer uuid, p_full boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'category', p.category, 'title', p.title,
    'body', case when p_full then p.body else left(p.body, 120) end,
    'createdAt', p.created_at, 'authorId', p.user_id,
    'author', coalesce((select nickname from public.cf_characters where user_id = p.user_id), p.author_name),
    'authorGender', (select gender from public.cf_characters where user_id = p.user_id),
    'likes', (select count(*) from public.cf_post_likes l where l.post_id = p.id),
    'comments', (select count(*) from public.cf_comments m where m.post_id = p.id),
    'likedByMe', exists (select 1 from public.cf_post_likes l where l.post_id = p.id and l.user_id = p_viewer))
$$;

create function public.cf_list_posts(p_category text default null, p_page int default 1, p_q text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); size int := 15; pg int := greatest(1, coalesce(p_page, 1)); total int; q text := nullif(btrim(coalesce(p_q, '')), '');
        cat text := case when p_category in ('free','love','date','question') then p_category end;
begin
  select count(*) into total from public.cf_posts p
   where (cat is null or p.category = cat)
     and (q is null or p.title ilike '%' || q || '%' or p.body ilike '%' || q || '%');
  return jsonb_build_object(
    'items', coalesce((select jsonb_agg(public.cf_post_json(p, uid, false) order by p.id desc)
       from public.cf_posts p where p.id in (
         select x.id from public.cf_posts x
          where (cat is null or x.category = cat)
            and (q is null or x.title ilike '%' || q || '%' or x.body ilike '%' || q || '%')
          order by x.id desc limit size offset (pg - 1) * size)), '[]'::jsonb),
    'page', pg, 'pages', greatest(1, ceil(total::numeric / size)::int), 'total', total);
end $$;

create function public.cf_get_post(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); p public.cf_posts;
begin
  select * into p from public.cf_posts where id = p_id;
  if not found then raise exception '글을 찾을 수 없어요.'; end if;
  return public.cf_post_json(p, uid, true) || jsonb_build_object('commentList', coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'body', c.body, 'createdAt', c.created_at, 'authorId', c.user_id,
      'author', ch.nickname, 'authorGender', ch.gender) order by c.id)
    from public.cf_comments c left join public.cf_characters ch on ch.user_id = c.user_id
    where c.post_id = p_id), '[]'::jsonb));
end $$;

create function public.cf_create_post(p_category text, p_title text, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); me public.cf_characters; t text := btrim(coalesce(p_title, '')); b text := btrim(coalesce(p_body, '')); pid bigint;
begin
  me := public.cf_require_char(uid);
  if char_length(t) < 1 or char_length(t) > 60 then raise exception '제목은 1~60자로 입력해 주세요.'; end if;
  if char_length(b) < 1 or char_length(b) > 3000 then raise exception '내용은 1~3000자로 입력해 주세요.'; end if;
  insert into public.cf_posts (user_id, author_name, category, title, body)
  values (uid, me.nickname, case when p_category in ('free','love','date','question') then p_category else 'free' end, t, b)
  returning id into pid;
  return public.cf_get_post(pid);
end $$;

create function public.cf_delete_post(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.cf_posts where id = p_id and user_id = public.cf_uid();
  if not found then raise exception '삭제할 수 있는 글이 아니에요.'; end if;
end $$;

create function public.cf_toggle_post_like(p_id bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); liked boolean;
begin
  if not exists (select 1 from public.cf_posts where id = p_id) then raise exception '글을 찾을 수 없어요.'; end if;
  if exists (select 1 from public.cf_post_likes where post_id = p_id and user_id = uid) then
    delete from public.cf_post_likes where post_id = p_id and user_id = uid; liked := false;
  else
    insert into public.cf_post_likes (post_id, user_id) values (p_id, uid); liked := true;
  end if;
  return jsonb_build_object('liked', liked, 'likes', (select count(*) from public.cf_post_likes where post_id = p_id));
end $$;

create function public.cf_add_comment(p_post bigint, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); b text := btrim(coalesce(p_body, ''));
begin
  perform public.cf_require_char(uid);
  if char_length(b) < 1 or char_length(b) > 500 then raise exception '댓글은 1~500자로 입력해 주세요.'; end if;
  if not exists (select 1 from public.cf_posts where id = p_post) then raise exception '글을 찾을 수 없어요.'; end if;
  insert into public.cf_comments (post_id, user_id, body) values (p_post, uid, b);
  return public.cf_get_post(p_post);
end $$;

create function public.cf_delete_comment(p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.cf_comments where id = p_id and user_id = public.cf_uid();
  if not found then raise exception '삭제할 수 있는 댓글이 아니에요.'; end if;
end $$;

-- ───────────────────────── 권한 ─────────────────────────
-- 이 앱의 함수만 대상으로 (다른 앱 함수는 건드리지 않음)
do $$
declare f record;
  internal text[] := array['cf_require_char','cf_notify','cf_notify_couple','cf_profile_json','cf_request_json',
                           'cf_pending_json','cf_couple_json','cf_assert_can_couple','cf_msg_json','cf_post_json'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'cf\_%' loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if f.proname = any(internal) then
      execute format('revoke all on function %s from authenticated', f.sig);
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;
