-- 121: 세무사 계정의 은행 거래내역 열람을 다시 막음(12/31 사용자 요청 "은행거래 막아줘요").
--
-- 115에서 더한 세무사(tax_agent) 읽기 규칙 둘(은행 계좌 bank_accounts·은행 거래 bank_transactions)만 지움 — 115 전과 같은 상태.
-- 관리자·직원·조회 전용 규칙은 그대로. 표·자료는 하나도 바뀌지 않음. 두 번 실행해도 됨.
-- 앱은 배포만으로 세무사 메뉴·주소(/bank)·시작 화면에서 은행을 뺌 — 이 SQL은 DB에서도 읽지 못하게 막음.

drop policy if exists "tax_agent read bank_accounts" on public.bank_accounts;
drop policy if exists "tax_agent read bank_transactions" on public.bank_transactions;
