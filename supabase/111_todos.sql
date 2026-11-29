-- 111: 할 일 달력(사용자 요청 11/29 "작업일지처럼 달력에 TODO 달력 — 체크박스를 만들어서 진행한 일은 체크, 달력 위에는 오늘 할 일이
-- 기본으로 보이고, 날짜를 고르면 그날 내용을 자세히 보거나 수정", 사용자 결정 "작업일지 · 할 일 · 출장일지 순으로").
--
-- 새 표 1개만 만듦 — 기존 표·자료는 바꾸지 않음. 모든 계정이 같이 보는 목록(관리자·직원은 추가·수정·체크·삭제, 조회 전용은 보기만,
-- 세무사는 작업일지 화면에 못 들어감). 실행 전엔 작업일지의 "할 일" 탭과 대시보드 한 줄이 안 보임. 두 번 실행해도 문제없음.

create table if not exists public.todos (
  id          uuid primary key default gen_random_uuid(),
  -- 할 날짜(한국 날짜) — 다른 날로 옮기면 이 칸만 바뀜
  todo_date   date not null,
  -- 내용(여러 줄 가능, 줄바꿈은 "\n")
  content     text not null check (char_length(btrim(content)) > 0 and char_length(content) <= 1000),
  done        boolean not null default false,
  -- 체크한 시각(체크를 끄면 비움)
  done_at     timestamptz,
  -- 같은 날 안 순서(지금은 모두 0 — 등록한 순서로 보임, 나중에 순서 바꾸기를 넣을 자리)
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists idx_todos_date on public.todos(todo_date);
-- 지난 날 안 끝낸 일(화면 맨 위 "지난 일")·대시보드 "남은 할 일" 조회용
create index if not exists idx_todos_undone_date on public.todos(todo_date) where not done;

alter table public.todos enable row level security;
drop policy if exists "admin_staff all todos" on public.todos;
create policy "admin_staff all todos" on public.todos
  for all using (public.current_user_role() in ('admin', 'staff'))
  with check (public.current_user_role() in ('admin', 'staff'));
drop policy if exists "viewer read todos" on public.todos;
create policy "viewer read todos" on public.todos
  for select using (public.current_user_role() = 'viewer');

-- 백업 복원 표 목록 — 108 목록 + 할 일 ------------------------------------------------------------------------------------------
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
    'transaction_watch', 'duplicate_dismissals', 'recurring_expenses', 'recurring_expense_posts', 'todos'
  ]::text[]
$$;

-- PostgREST(Supabase API 레이어)가 새 표를 바로 알도록 스키마를 다시 읽게 함.
notify pgrst, 'reload schema';
