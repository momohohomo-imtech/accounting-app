import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultStartPath, isStartPageKey, startPageOptions, startPathFor, START_PAGES } from "@/lib/startPage";

test("시작 화면 목록 — 사용자가 말한 여섯 가지", () => {
  assert.deepEqual(
    START_PAGES.map((p) => p.label),
    ["대시보드", "매입매출", "작업일지", "할 일", "프로젝트", "은행 거래내역"]
  );
  assert.equal(START_PAGES.find((p) => p.key === "todo")?.path, "/worklogs?tab=todo");
});

test("고른 값 → 주소, 모르는 값·빈값은 기본 첫 화면", () => {
  assert.equal(startPathFor("transactions", "admin"), "/transactions");
  assert.equal(startPathFor("todo", "staff"), "/worklogs?tab=todo");
  assert.equal(startPathFor("bank", "viewer"), "/bank");
  assert.equal(startPathFor(undefined, "admin"), "/dashboard");
  assert.equal(startPathFor("https://evil.example", "admin"), "/dashboard");
  assert.equal(startPathFor("/reports", "staff"), "/dashboard");
});

test("세무사 계정은 매입매출만 — 다른 걸 골라 두었으면 매입매출", () => {
  assert.equal(defaultStartPath("tax_agent"), "/transactions");
  assert.equal(startPathFor("dashboard", "tax_agent"), "/transactions");
  assert.equal(startPathFor("todo", "tax_agent"), "/transactions");
  // 12/31 은행 다시 막음 — 예전에 은행을 골라 둔 세무사 기기도 매입매출로
  assert.equal(startPathFor("bank", "tax_agent"), "/transactions");
  assert.equal(startPathFor("transactions", "tax_agent"), "/transactions");
  assert.deepEqual(startPageOptions("tax_agent").map((p) => p.key), ["transactions"]);
  assert.equal(startPageOptions("viewer").length, 6);
});

test("isStartPageKey", () => {
  assert.equal(isStartPageKey("projects"), true);
  assert.equal(isStartPageKey("reports"), false);
  assert.equal(isStartPageKey(undefined), false);
});
