-- 115: 세무사 계정도 은행 거래내역을 볼 수 있게(12/10 사용자 요청 "세무사 계정이 은행 거래 내역도 열람할 수 있게",
-- 사용자 결정: 통장 메모는 화면에서 숨김·계좌번호는 보여도 됨).
--
-- 은행 계좌(bank_accounts)·은행 거래(bank_transactions) 표에 세무사(tax_agent) "읽기" 규칙만 더함 — 저장·수정·삭제 규칙은 만들지 않아
-- 세무사 계정은 아무것도 바꿀 수 없음(DB가 거절). 통장 잔액 확인 기록(bank_balance_checks)은 열지 않음(화면에도 안 보임).
-- 표·자료는 하나도 바뀌지 않음. 두 번 실행해도 됨. 실행 전엔 세무사 메뉴에 은행 거래내역이 안 보임(지금과 같음).

drop policy if exists "tax_agent read bank_accounts" on public.bank_accounts;
create policy "tax_agent read bank_accounts" on public.bank_accounts
  for select using (public.current_user_role() = 'tax_agent');

drop policy if exists "tax_agent read bank_transactions" on public.bank_transactions;
create policy "tax_agent read bank_transactions" on public.bank_transactions
  for select using (public.current_user_role() = 'tax_agent');
