-- 119: 일용직 근로자 체류자격·체류 만료일(12/29 사용자 요청 "일용직 내역서에 체류자격 항 만들어 줘요", 사용자 결정 "목록에서 고르기" +
-- "만료일도 넣기" + 세무사 제출용 사용내역서에도 체류자격).
--
-- 일용직 표에 칸 두 개만 새로 만듦(처음엔 모두 빈칸) — 지금 있는 근로자 자료는 하나도 바뀌지 않음. 두 번 실행해도 됨.
-- 체류자격은 앱이 목록(lib/dailyWorkerVisa.ts — 내국인·E-9·H-2·F-4 …)에서 고른 글자를 그대로 저장(목록이 바뀌어도 SQL이 필요 없게
-- DB 제약은 두지 않음). 읽기·쓰기는 기존 일용직 표 규칙 그대로(관리자·직원 — 조회 전용·세무사는 일용직 표를 못 읽음).
-- 백업에도 그대로 담김(예전 백업을 복원하면 빈칸으로 들어감).
alter table public.daily_workers add column if not exists visa_status text;
alter table public.daily_workers add column if not exists visa_expiry date;
