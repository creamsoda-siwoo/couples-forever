-- 💗 황금 하트 줍기 미니게임
create table if not exists public.cf_heart_daily (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  count int not null default 0,
  last_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.cf_heart_daily enable row level security;
revoke all on table public.cf_heart_daily from anon, authenticated;

-- 하트 하나 줍기: 하루 60개까지, 커플이면 하루 10개까지 호감도 +1
create or replace function public.cf_collect_heart(p_slot bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := public.cf_uid(); t date := public.cf_today(); d public.cf_heart_daily;
        cur bigint := floor(extract(epoch from now()) / 20); c public.cf_couples; gained int := 0;
begin
  perform public.cf_require_char(uid);
  if p_slot is null or p_slot < cur - 3 or p_slot > cur + 1 then raise exception '이미 사라진 하트예요.'; end if;
  insert into public.cf_heart_daily (user_id, day, count, last_at) values (uid, t, 0, now() - interval '1 minute')
  on conflict (user_id, day) do nothing;
  select * into d from public.cf_heart_daily where user_id = uid and day = t for update;
  if d.last_at > now() - interval '1 second' then raise exception '천천히 주워요!'; end if;
  if d.count >= 60 then raise exception '오늘은 하트를 충분히 모았어요! 내일 또 만나요 💗'; end if;
  update public.cf_heart_daily set count = count + 1, last_at = now() where user_id = uid and day = t;
  if d.count + 1 <= 10 then
    select * into c from public.cf_couples where active and (user_a = uid or user_b = uid) for update;
    if found then
      update public.cf_couples set affection = affection + 1 where id = c.id;
      perform public.cf_notify_couple(c.id, 'heart', 1);
      gained := 1;
    end if;
  end if;
  return jsonb_build_object('count', d.count + 1, 'gained', gained);
end $$;

-- 오늘의 하트왕 (상위 10명) + 내 기록
create or replace function public.cf_heart_ranking() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'top', coalesce((select jsonb_agg(jsonb_build_object('id', ch.user_id, 'nickname', ch.nickname, 'gender', ch.gender, 'count', d.count) order by d.count desc, d.last_at)
              from (select * from public.cf_heart_daily where day = public.cf_today() and count > 0 order by count desc, last_at limit 10) d
              join public.cf_characters ch on ch.user_id = d.user_id), '[]'::jsonb),
    'mine', coalesce((select count from public.cf_heart_daily where user_id = public.cf_uid() and day = public.cf_today()), 0));
$$;

revoke all on function public.cf_collect_heart(bigint) from public, anon;
revoke all on function public.cf_heart_ranking() from public, anon;
grant execute on function public.cf_collect_heart(bigint) to authenticated;
grant execute on function public.cf_heart_ranking() to authenticated;
