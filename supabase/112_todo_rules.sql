-- 112: 반복 할 일(사용자 요청 11/30 "할 일에 고정적으로 매달 혹은 매주 특정 요일에 할 일 추가", 사용자 결정 "추천대로" — 매주 요일 여러 개 ·
-- 매달 날짜(그 달에 없는 날은 말일) · 매달 몇째 주 무슨 요일(마지막 주 포함), 그날이 되면 보통 할 일로 들어가고 달력엔 앞으로 올 것을 흐리게 "예정").
--
-- 새 표 1개(todo_rules) + 할 일 표(todos)에 빈 칸 1개(rule_id — 어느 반복에서 생긴 할 일인지). 기존 할 일·자료는 바뀌지 않음(새 칸은 비어 있음).
-- 권한은 할 일 표와 같게(관리자·직원은 추가·수정·삭제, 조회 전용은 보기만, 세무사·권한 없는 계정은 못 봄). 실행 전엔 "반복 할 일" 칸이 안 보임.
-- 두 번 실행해도 문제없음.

create table if not exists public.todo_rules (
  id               uuid primary key default gen_random_uuid(),
  content          text not null check (char_length(btrim(content)) > 0 and char_length(content) <= 1000),
  -- weekly: 매주 weekdays(0 = 일 ~ 6 = 토, 여러 개) / monthly_day: 매달 month_day일(그 달에 없는 날은 말일 — 31 = 말일)
  -- monthly_nth: 매달 nth째 주 nth_weekday요일(nth 5 = 마지막 주)
  repeat_kind      text not null check (repeat_kind in ('weekly', 'monthly_day', 'monthly_nth')),
  weekdays         smallint[] not null default '{}',
  month_day        smallint check (month_day between 1 and 31),
  nth              smallint check (nth between 1 and 5),
  nth_weekday      smallint check (nth_weekday between 0 and 6),
  -- 이 날부터(만든 날보다 앞 날짜는 안 만듦), 이 날까지(비우면 계속)
  start_date       date not null,
  end_date         date,
  paused           boolean not null default false,
  -- 이 날짜까지는 할 일을 만들어 둠(다음엔 그다음 날부터) — 만든 할 일을 지워도 다시 안 생김
  generated_until  date,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (end_date is null or end_date >= start_date),
  check (
    (repeat_kind = 'weekly' and cardinality(weekdays) > 0 and weekdays <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[])
    or (repeat_kind = 'monthly_day' and month_day is not null)
    or (repeat_kind = 'monthly_nth' and nth is not null and nth_weekday is not null)
  )
);

-- 어느 반복에서 생긴 할 일인지(반복을 지우면 빈칸 — 이미 생긴 할 일은 그대로). 같은 반복·같은 날은 한 번만(두 화면에서 동시에 열어도) —
-- 반복이 아닌 할 일(빈칸)끼리는 겹쳐도 됨(빈칸은 서로 다른 값으로 봄).
alter table public.todos add column if not exists rule_id uuid references public.todo_rules(id) on delete set null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'todos_rule_date_key') then
    alter table public.todos add constraint todos_rule_date_key unique (rule_id, todo_date);
  end if;
end $$;

alter table public.todo_rules enable row level security;
drop policy if exists "admin_staff all todo_rules" on public.todo_rules;
create policy "admin_staff all todo_rules" on public.todo_rules
  for all using (public.current_user_role() in ('admin', 'staff'))
  with check (public.current_user_role() in ('admin', 'staff'));
drop policy if exists "viewer read todo_rules" on public.todo_rules;
create policy "viewer read todo_rules" on public.todo_rules
  for select using (public.current_user_role() = 'viewer');

-- 백업 복원 표 목록 — 111 목록 + 반복 할 일 ------------------------------------------------------------------------------------
create or replace function public.restore_allowed_tables()
returns text[]
language sql
immutable
as $$
  select array[
    'clients', 'sites', 'projects', 'payment_methods', 'expense_categories', 'transactions', 'credit_payments',
    'work_logs', 'employees', 'payroll', 'daily_worker_offices', 'daily_workers', 'daily_worker_usage_logs',
    'access_lists', 'access_list_workers', 'bank_accounts', 'bank_transactions', 'memos', 'business_trip_logs',
    'project_agency_purchases', 'attachments', 'quotes', 'quote_items', 'trip_logs', 'trip_log_days',
    'construction_memos', 'construction_stages', 'quality_checklist_items', 'tools', 'tool_checklists',
    'tool_checklist_items', 'purchase_orders', 'purchase_order_items', 'know_how_notes', 'vat_prepayment_notices',
    'half_year_settlements', 'work_log_summary_checks', 'dashboard_page_memo', 'transactions_page_memo',
    'projects_page_memo', 'bank_balance_checks', 'work_sequences', 'work_sequence_steps', 'memo_categories',
    'transaction_watch', 'duplicate_dismissals', 'recurring_expenses', 'recurring_expense_posts', 'todo_rules', 'todos'
  ]::text[]
$$;

-- PostgREST(Supabase API 레이어)가 새 표·칸을 바로 알도록 스키마를 다시 읽게 함.
notify pgrst, 'reload schema';
