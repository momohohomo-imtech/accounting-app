import { test } from "node:test";
import assert from "node:assert/strict";
import { pickRosterWorkers, rosterSummary, rosterTable, rosterTitle } from "@/lib/dailyWorkerRoster";

const workers = [
  { name: " 가짜 일용 ", status: "active", resident_id: "000000-0000000", bank_name: "가짜은행", account_number: "000-00", phone: "010-0000-0000", daily_worker_offices: { name: "가짜 인력" }, registered_at: "2026-01-01" },
  { name: "가짜 둘", status: "ended", grade: "불량", daily_worker_offices: null, memo: "가짜 메모" },
];

test("명단 — 기본은 주민번호·은행·계좌번호 칸을 아예 뺌, 번호는 1부터, 빈칸은 빈 글자", () => {
  const t = rosterTable(workers, false);
  assert.ok(!t.headers.includes("주민번호") && !t.headers.includes("은행") && !t.headers.includes("계좌번호"));
  assert.equal(t.headers[0], "번호");
  assert.equal(t.headers.length, 13);
  assert.deepEqual(t.rows[0].slice(0, 3), ["1", "가짜 인력", "가짜 일용"]);
  assert.ok(!t.rows.flat().includes("000000-0000000"));
  assert.ok(!t.rows.flat().includes("000-00"));
  assert.deepEqual(t.rows[1].slice(0, 4), ["2", "", "가짜 둘", "불량"]);
  assert.equal(t.rows[1][t.headers.indexOf("상태")], "종료");
  assert.equal(t.wide[t.headers.indexOf("메모")], true);
});

test("명단 — 포함을 켜면 주민번호·은행·계좌번호까지", () => {
  const t = rosterTable(workers, true);
  assert.equal(t.headers.length, 16);
  assert.equal(t.rows[0][t.headers.indexOf("주민번호")], "000000-0000000");
  assert.equal(t.rows[0][t.headers.indexOf("계좌번호")], "000-00");
  assert.equal(t.rows[0][t.headers.indexOf("상태")], "근무중");
});

test("제목·요약", () => {
  assert.equal(rosterTitle(null, "2026-12-29"), "일용직 근로자 명단_2026-12-29");
  assert.equal(rosterTitle("가짜 인력", "2026-12-29"), "일용직 근로자 명단(가짜 인력)_2026-12-29");
  assert.equal(rosterSummary([{ status: "active" }, { status: "ended" }, { status: "active" }]), "총 3명 (근무중 2 · 종료 1)");
  assert.equal(rosterSummary([]), "총 0명 (근무중 0 · 종료 0)");
});

test("체류자격·체류 만료일 칸: 119 뒤(visa)에만, 국적 바로 뒤", () => {
  const w = [{ name: "가짜 일", nationality: "가짜나라", visa_status: "E-9", visa_expiry: "2027-03-31", status: "active" }];
  const without = rosterTable(w, false);
  assert.equal(without.headers.includes("체류자격"), false);
  const withVisa = rosterTable(w, false, true);
  const i = withVisa.headers.indexOf("국적");
  assert.deepEqual(withVisa.headers.slice(i, i + 3), ["국적", "체류자격", "체류 만료일"]);
  assert.deepEqual(withVisa.rows[0].slice(i, i + 3), ["가짜나라", "E-9 비전문취업", "2027-03-31"]);
});

test("pickRosterWorkers: 체크한 사람만 화면 순서대로, 없으면 전부", () => {
  const list = [{ id: "a", name: "가" }, { id: "b", name: "나" }, { id: "c", name: "다" }];
  assert.deepEqual(pickRosterWorkers(list, []).map((w) => w.id), ["a", "b", "c"]);
  assert.deepEqual(pickRosterWorkers(list, ["c", "a"]).map((w) => w.id), ["a", "c"]);
  assert.deepEqual(pickRosterWorkers(list, ["x"]).map((w) => w.id), []);
});

test("rosterTitle: 선택하면 (선택 N명)", () => {
  assert.equal(rosterTitle(null, "2026-12-29"), "일용직 근로자 명단_2026-12-29");
  assert.equal(rosterTitle("가짜사무소", "2026-12-29", 2), "일용직 근로자 명단(가짜사무소)(선택 2명)_2026-12-29");
});
