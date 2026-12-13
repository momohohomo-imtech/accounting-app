import { test } from "node:test";
import assert from "node:assert/strict";
import { ledgerEditHref } from "@/lib/ledgerLinks";

test("수정 팝업 주소: 지금 목록 그대로 + editTx, 글자 검색이 있으면 q도", () => {
  const base = { year: 2026, month: "current", type: "", project_id: "" };
  assert.equal(ledgerEditHref(base, "t1"), "/transactions?year=2026&month=current&type=&project_id=&editTx=t1");
  const url = new URL(ledgerEditHref({ ...base, month: "11", type: "매입", q: "가짜 볼트" }, "t2"), "http://x");
  assert.equal(url.pathname, "/transactions");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    year: "2026",
    month: "11",
    type: "매입",
    project_id: "",
    editTx: "t2",
    q: "가짜 볼트",
  });
});

test("수정 팝업 주소 — 출장 거르기·고른 출장 묶음도 그대로(12/13)", () => {
  const href = ledgerEditHref({ year: 2026, month: "12", type: "", project_id: "", trip: "days", tripRun: "2026-12-03_2026-12-05" }, "t1");
  assert.match(href, /trip=days/);
  assert.match(href, /tripRun=2026-12-03_2026-12-05/);
  assert.doesNotMatch(ledgerEditHref({ year: 2026, month: "12", type: "", project_id: "" }, "t1"), /trip/);
});
