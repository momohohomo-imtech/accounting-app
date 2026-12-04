-- 114: 세무사 열람 "예상 매출"을 세무사 계정에서도(12/4 사용자 요청 "예상 매출도 확인할 수 있게") — 프로젝트별 대행구매 "합계"만 돌려주는 함수.
--
-- 예상 매출(대시보드 "예상 매출액"과 같은 계산 — 귀속 프로젝트 발주액 − 대행구매액 …)에는 프로젝트마다 대행구매 합계가 필요한데, 세무사 계정은
-- 109 SQL에서 대행구매 표(project_agency_purchases) 읽기를 뺐음(품목·거래처 이름·메모까지 보이는 표라 필요한 화면이 없으면 닫아 둠). 그 읽기 권한은
-- 되돌리지 않고, 프로젝트마다 금액 합계만 돌려주는 함수를 하나 만듦 — 품목·거래처 이름·메모·카테고리는 안 나옴.
-- 부를 수 있는 사람: 관리자·직원·조회 전용·세무사(새 계정 기본 역할 pending은 빈 결과, 로그인 안 한 사람은 부를 수 없음).
-- 표·자료는 하나도 바뀌지 않음. 두 번 실행해도 됨. 실행 전엔 세무사 계정의 세무사 열람에 "예상 매입"만 보임(지금과 같음).

create or replace function public.project_agency_totals(p_project_ids uuid[])
returns table (project_id uuid, amount numeric)
language sql
stable
security definer
set search_path = public
as $$
  select a.project_id, sum(a.amount) as amount
  from public.project_agency_purchases a
  where a.project_id = any(p_project_ids)
    and public.current_user_role() in ('admin', 'staff', 'viewer', 'tax_agent')
  group by a.project_id
$$;

revoke all on function public.project_agency_totals(uuid[]) from public, anon;
grant execute on function public.project_agency_totals(uuid[]) to authenticated;
