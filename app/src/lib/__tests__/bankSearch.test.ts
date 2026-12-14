import { test } from "node:test";
import assert from "node:assert/strict";
import {
  amountMatchesTerm,
  applyBankSearch,
  bankListHref,
  bankMonthIndex,
  bankScopeLabel,
  bankSearchTerms,
  bankSummary,
  matchBankSearch,
  parseAmountRange,
  parseAmountTerm,
  type BankSearchRow,
} from "@/lib/bankSearch";

// 가짜 자료만 — 은행 거래내역 검색(12/10)
const row = (over: Partial<BankSearchRow> & { id: string }): BankSearchRow => ({
  trans_date: "2026-03-05",
  direction: "출금",
  description: null,
  amount: 0,
  matched_client_name_raw: null,
  transfer_group_id: null,
  clients: null,
  ...over,
});

const rows: BankSearchRow[] = [
  row({ id: "a", description: "가짜상사 대금", amount: 150000, clients: { name: "가짜 상사" } }),
  row({ id: "b", description: "급여 12월", amount: 2500000, direction: "출금" }),
  row({ id: "c", description: "입금 테스트기계", amount: 330000, direction: "입금", matched_client_name_raw: "테스트 기계" }),
  row({ id: "d", description: "계좌 이체", amount: 150000, direction: "입금", transfer_group_id: "g1", trans_date: "2025-12-31" }),
];

test("은행 검색 낱말: 띄어 쓴 낱말은 나누고, 숫자 뒤 단위·물결표 옆 빈칸은 붙임", () => {
  assert.deepEqual(bankSearchTerms("  가짜 상사  "), ["가짜", "상사"]);
  assert.deepEqual(bankSearchTerms("15만 원"), ["15만원"]);
  assert.deepEqual(bankSearchTerms("150,000 원"), ["150,000원"]);
  assert.deepEqual(bankSearchTerms("10만 ~ 20만"), ["10만~20만"]);
  assert.deepEqual(bankSearchTerms("10만～20만"), ["10만~20만"]);
  assert.deepEqual(bankSearchTerms("2 원주"), ["2", "원주"], "숫자 뒤 '원'으로 시작하는 낱말은 그대로");
  assert.deepEqual(bankSearchTerms(""), []);
  assert.deepEqual(bankSearchTerms(null), []);
  assert.equal(bankSearchTerms("가".repeat(150)).join("").length, 100, "너무 긴 검색어는 앞 100글자만");
});

test("금액 낱말: 쉼표·원·만 단위, 범위(이상·이하)", () => {
  assert.equal(parseAmountTerm("150,000"), 150000);
  assert.equal(parseAmountTerm("150000원"), 150000);
  assert.equal(parseAmountTerm("15만"), 150000);
  assert.equal(parseAmountTerm("15만원"), 150000);
  assert.equal(parseAmountTerm("1.5만"), 15000);
  assert.equal(parseAmountTerm("1.5"), null, "원 단위는 정수만");
  assert.equal(parseAmountTerm("가짜"), null);
  assert.equal(parseAmountTerm("12월"), null);
  assert.deepEqual(parseAmountRange("10만~20만"), { min: 100000, max: 200000 });
  assert.deepEqual(parseAmountRange("20만~10만"), { min: 100000, max: 200000 }, "거꾸로 적어도");
  assert.deepEqual(parseAmountRange("~5만"), { min: 0, max: 50000 });
  assert.deepEqual(parseAmountRange("5만~"), { min: 50000, max: Infinity });
  assert.equal(parseAmountRange("~"), null);
  assert.equal(parseAmountRange("가~나"), null);
  assert.equal(parseAmountRange("15만"), null);
  assert.equal(amountMatchesTerm(150000, "15만"), true);
  assert.equal(amountMatchesTerm(150000, "10만~20만"), true);
  assert.equal(amountMatchesTerm(250000, "10만~20만"), false);
  assert.equal(amountMatchesTerm(150000, "가짜"), false);
});

test("은행 검색: 내용·매칭 거래처(등록·직접 입력) 글자, 띄어쓰기·대소문자 무시, 낱말은 모두", () => {
  const ids = (q: string) => applyBankSearch(rows, q).map((r) => r.id);
  assert.deepEqual(ids("가짜상사"), ["a"]);
  assert.deepEqual(ids("가짜 상사"), ["a"], "띄어 써도 같은 거래");
  assert.deepEqual(ids("테스트기계"), ["c"], "직접 적은 거래처 이름·내용");
  assert.deepEqual(ids("가짜 대금"), ["a"]);
  assert.deepEqual(ids("가짜 급여"), [], "낱말은 모두 들어 있어야");
  assert.deepEqual(ids(""), ["a", "b", "c", "d"], "검색어가 없으면 그대로");
  assert.deepEqual(ids("12"), ["b"], "숫자가 글자에 있으면 글자로도");
});

test("은행 검색: 금액(같은 금액·만 단위·범위) — 금액으로 맞으면 금액 칸 강조 표시", () => {
  const ids = (q: string) => applyBankSearch(rows, q).map((r) => r.id);
  assert.deepEqual(ids("150,000"), ["a", "d"]);
  assert.deepEqual(ids("15만원"), ["a", "d"]);
  assert.deepEqual(ids("30만~40만"), ["c"]);
  assert.deepEqual(ids("가짜 15만"), ["a"], "글자와 금액을 같이");
  assert.deepEqual(ids("100만~"), ["b"]);
  assert.deepEqual(matchBankSearch(rows[0], bankSearchTerms("15만")), { hit: true, amount: true });
  assert.deepEqual(matchBankSearch(rows[0], bankSearchTerms("가짜")), { hit: true, amount: false });
  assert.deepEqual(matchBankSearch(rows[1], bankSearchTerms("15만")), { hit: false, amount: false });
});

test("은행 검색 합계·연·월별 색인: 건수·입금·출금(이체 몇 건 포함), 두 달 이상일 때만 색인(해는 최근 먼저·달은 1월부터)", () => {
  assert.deepEqual(bankSummary(rows), { count: 4, deposit: 480000, withdrawal: 2650000, transfers: 1 });
  assert.deepEqual(bankSummary([]), { count: 0, deposit: 0, withdrawal: 0, transfers: 0 });
  const index = bankMonthIndex([
    ...rows,
    row({ id: "e", trans_date: "2026-01-20" }),
    row({ id: "f", trans_date: "2026-03-28" }),
  ]);
  assert.deepEqual(index, [
    { year: 2026, count: 5, months: [{ month: 1, count: 1 }, { month: 3, count: 4 }] },
    { year: 2025, count: 1, months: [{ month: 12, count: 1 }] },
  ]);
  assert.deepEqual(bankMonthIndex(rows.slice(0, 3)), [], "한 달뿐이면 색인 없음");
  assert.deepEqual(bankMonthIndex([]), []);
});

test("은행 거래내역 주소·범위 글자: 필터를 바꿔도 검색어가 남고, 연도 전체면 기간도 전체", () => {
  const base = { year: 2026 as const, period: "5", deposit: true, withdrawal: true, excludedAccountIds: [] as string[] };
  assert.equal(bankListHref(base), "/bank?year=2026&period=5");
  assert.equal(
    bankListHref({ ...base, deposit: false, excludedAccountIds: ["x1", "x2"], q: " 가짜 상사 " }),
    "/bank?year=2026&period=5&deposit=0&excludeAccounts=x1%2Cx2&q=%EA%B0%80%EC%A7%9C+%EC%83%81%EC%82%AC"
  );
  assert.equal(bankListHref({ ...base, year: "all", q: "15만" }), "/bank?year=all&period=all&q=15%EB%A7%8C");
  assert.equal(bankScopeLabel("all", "all"), "모든 연도");
  assert.equal(bankScopeLabel(2026, "all"), "2026년 전체");
  assert.equal(bankScopeLabel(2026, "q2"), "2026년 2분기");
  assert.equal(bankScopeLabel(2026, "11"), "2026년 11월");
});

test("은행 주소 — 체크한 것만(?flag=1, 12/14)도 그대로", () => {
  const base = { year: 2026 as const, period: "12", deposit: true, withdrawal: true, excludedAccountIds: [], q: "가짜" };
  assert.match(bankListHref({ ...base, flaggedOnly: true }), /flag=1/);
  assert.doesNotMatch(bankListHref(base), /flag=/);
  assert.match(bankListHref({ ...base, year: "all", flaggedOnly: true }), /year=all&period=all.*flag=1/);
});
