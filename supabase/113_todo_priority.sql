-- 113: 할 일 1순위(사용자 요청 12/4 "1순위 할 일을 선택할 수 있게(체크박스로 걸고 끄고). 1순위 할 일은 빨간색 배경에 흰 굵은 글씨며 항상 최상위에
-- 정렬", 사용자 결정 "추천대로" — 끝낸 1순위는 다른 끝낸 일처럼 회색으로 맨 아래, 반복 할 일에도 1순위 체크(그 반복으로 생기는 할 일이 1순위로)).
--
-- 할 일 표(todos)와 반복 할 일 표(todo_rules)에 "1순위" 칸을 하나씩만 추가 — 지금 있는 할 일·반복은 모두 "1순위 아님"(false)으로 시작하고, 다른
-- 칸·자료는 그대로. 권한은 두 표의 규칙 그대로(고치기는 관리자·직원, 조회 전용은 보기만). 예전 백업을 복원해도 이 칸은 기본값(1순위 아님)으로 들어감
-- (복원 함수는 백업 파일에 있는 칸만 넣음 — 096 SQL). 실행 전엔 1순위 체크칸이 안 보이고 나머지는 지금과 같음. 두 번 실행해도 됨.

alter table public.todos add column if not exists priority boolean not null default false;

-- 반복 할 일 표는 112 SQL로 만든 표 — 112를 아직 안 돌렸으면 건너뜀(그 뒤 112를 돌리고 이 SQL을 한 번 더)
do $$
begin
  if to_regclass('public.todo_rules') is not null then
    alter table public.todo_rules add column if not exists priority boolean not null default false;
  end if;
end $$;
