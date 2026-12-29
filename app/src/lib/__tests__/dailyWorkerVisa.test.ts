import { test } from "node:test";
import assert from "node:assert/strict";
import { isDateString, visaAlertSummary, visaExpiryState, visaLabel, visaSelectOptions, VISA_DOMESTIC, VISA_OPTIONS } from "@/lib/dailyWorkerVisa";

test("visaLabel: 목록 값은 이름까지, 목록 밖 글자는 그대로, 빈칸은 빈 글자", () => {
  assert.equal(visaLabel("E-9"), "E-9 비전문취업");
  assert.equal(visaLabel(VISA_DOMESTIC), "내국인");
  assert.equal(visaLabel(" C-3 "), "C-3");
  assert.equal(visaLabel(null), "");
  assert.equal(visaLabel("  "), "");
});

test("visaExpiryState: 지남(빨강)·30일 안(주황)·여유·없음, 내국인은 표시 안 함", () => {
  const today = "2026-12-29";
  assert.deepEqual(visaExpiryState("E-9", "2026-12-28", today), { kind: "expired", days: 1 });
  assert.deepEqual(visaExpiryState("E-9", "2026-12-29", today), { kind: "soon", days: 0 });
  assert.deepEqual(visaExpiryState("H-2", "2027-01-28", today), { kind: "soon", days: 30 });
  assert.deepEqual(visaExpiryState("H-2", "2027-01-29", today), { kind: "ok", days: 31 });
  assert.deepEqual(visaExpiryState(null, "2026-01-01", today), { kind: "expired", days: 362 });
  assert.deepEqual(visaExpiryState(VISA_DOMESTIC, "2026-01-01", today), { kind: "none" });
  assert.deepEqual(visaExpiryState("E-9", null, today), { kind: "none" });
  assert.deepEqual(visaExpiryState("E-9", "", today), { kind: "none" });
});

test("visaAlertSummary: 근무중만 셈, 없으면 null", () => {
  const today = "2026-12-29";
  const workers = [
    { status: "active", visa_status: "E-9", visa_expiry: "2026-12-01" },
    { status: "active", visa_status: "H-2", visa_expiry: "2027-01-10" },
    { status: "ended", visa_status: "E-9", visa_expiry: "2026-01-01" },
    { status: "active", visa_status: "F-4", visa_expiry: "2028-01-01" },
    { status: "active" },
  ];
  assert.deepEqual(visaAlertSummary(workers, today), { expired: 1, soon: 1 });
  assert.equal(visaAlertSummary(workers.slice(2), today), null);
});

test("visaSelectOptions: 빈칸 맨 앞 + 목록 + 저장된 목록 밖 값(한 번씩, 가나다순) — 고칠 때 저절로 지워지지 않게", () => {
  const opts = visaSelectOptions(["E-9", " C-3 ", null, "C-3", "", "가짜자격"]);
  assert.equal(opts[0].value, "");
  assert.deepEqual(opts.slice(1, 1 + VISA_OPTIONS.length), VISA_OPTIONS);
  // 한국어 가나다순(한글이 영문보다 앞)
  assert.deepEqual(opts.slice(1 + VISA_OPTIONS.length), [
    { value: "가짜자격", label: "가짜자격 (목록에 없음)" },
    { value: "C-3", label: "C-3 (목록에 없음)" },
  ]);
  assert.equal(visaSelectOptions([]).length, 1 + VISA_OPTIONS.length);
});

test("isDateString: 있는 날짜만(2월 30일·13월·한 자리 달은 아님, 윤년 2월 29일은 됨)", () => {
  assert.equal(isDateString("2026-12-29"), true);
  assert.equal(isDateString("2024-02-29"), true);
  assert.equal(isDateString("2025-02-29"), false);
  assert.equal(isDateString("2026-02-30"), false);
  assert.equal(isDateString("2026-13-01"), false);
  assert.equal(isDateString("2026-1-01"), false);
  assert.equal(isDateString(""), false);
});
