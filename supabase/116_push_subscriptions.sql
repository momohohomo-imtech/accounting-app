-- 116: 휴대폰 알림 받을 기기 목록(12/12 사용자 요청 "알림 보내기 진행" — 특정 계정에게 메시지 보내기).
--
-- 새 표 하나만 만듦 — 지금 있는 표·자료는 하나도 바뀌지 않음. 두 번 실행해도 됨.
-- 기기(휴대폰·PC 브라우저)에서 "알림 받기"를 누르면 그 기기의 알림 주소(endpoint)와 암호화 열쇠(p256dh·auth)가 그 계정 줄로 저장됨.
-- 알림 내용은 이 열쇠로 암호화돼 구글·애플 알림 서버를 거치므로 그 서버들은 내용을 못 읽음.
--
-- 권한(RLS):
--  · 읽기·지우기 = 본인 기기 + 관리자(알림 보낼 때 받는 사람의 기기를 읽고, 없어진 기기를 정리)
--  · 넣기·바꾸기는 표에 직접 못 함 — 아래 함수 register_push_subscription으로만(로그인한 본인 계정으로만 저장, 역할 있는 계정만).
--    한 기기에서 다른 계정으로 로그인해 "알림 받기"를 누르면 그 기기는 나중 계정으로 옮겨짐(같은 기기가 두 계정에 알림을 받지 않게).
--  · 계정이 지워지면 그 계정 기기도 같이 지워짐.
-- 백업에는 넣지 않음(기기 열쇠라 백업 파일에 남기지 않음 — 복원 뒤엔 기기에서 "알림 받기"를 다시 누르면 됨).

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_id_idx on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "own or admin read push_subscriptions" on public.push_subscriptions;
create policy "own or admin read push_subscriptions" on public.push_subscriptions
  for select using (user_id = auth.uid() or public.current_user_role() = 'admin');

drop policy if exists "own or admin delete push_subscriptions" on public.push_subscriptions;
create policy "own or admin delete push_subscriptions" on public.push_subscriptions
  for delete using (user_id = auth.uid() or public.current_user_role() = 'admin');

create or replace function public.register_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_device text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or coalesce(public.current_user_role(), '') not in ('admin', 'staff', 'tax_agent', 'viewer') then
    raise exception 'push subscription not allowed' using errcode = '42501';
  end if;
  if p_endpoint is null or p_endpoint not like 'https://%' or length(p_endpoint) > 1000
     or coalesce(length(p_p256dh), 0) not between 20 and 200
     or coalesce(length(p_auth), 0) not between 8 and 100 then
    raise exception 'invalid push subscription' using errcode = '22023';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, device)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_device, 60))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device, updated_at = now();
end;
$$;

revoke all on function public.register_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.register_push_subscription(text, text, text, text) to authenticated;
