import { test } from "node:test";
import assert from "node:assert/strict";
import { isUnderConstruction, PROJECT_STATUS_OPTIONS, PROJECT_STATUS_PREPAID, projectStatusLabel } from "@/lib/projectStatus";
import { RECEIVABLE_STATUSES, receivableOf } from "@/lib/expectedReceivable";
import { UNBILLED_STATUSES, unbilledRemainingByGroup } from "@/lib/projectProfit";

// 선지급 공사(12/31 사용자 결정: 수금 예정액·미수 금액엔 안 넣고, 미발행·예상 이익·프로젝트 고르기는 진행중과 같게)
test("선지급 공사: 진행중 다음·공사 완료 앞, 이름·공사 중 판단", () => {
  const values = PROJECT_STATUS_OPTIONS.map((o) => o.value);
  assert.equal(values.indexOf(PROJECT_STATUS_PREPAID), values.indexOf("ongoing") + 1);
  assert.equal(values.indexOf("done"), values.indexOf(PROJECT_STATUS_PREPAID) + 1);
  assert.equal(projectStatusLabel("prepaid"), "선지급 공사");
  assert.equal(isUnderConstruction("prepaid"), true);
  assert.equal(isUnderConstruction("ongoing"), true);
  assert.equal(isUnderConstruction("done"), false);
  assert.equal(isUnderConstruction(null), false);
});

test("선지급 공사: 수금 예정액(미수 금액)엔 없고, 미발행(연말 점검·1월 부가세 예상)엔 있음", () => {
  assert.equal((RECEIVABLE_STATUSES as readonly string[]).includes("prepaid"), false);
  assert.equal(UNBILLED_STATUSES.includes("prepaid"), true);
  const projects = [{ id: "P", name: "가짜 선지급", status: "prepaid", quote_amount: 10_000_000 }];
  assert.equal(receivableOf(projects, new Map(), new Map()), null);
  const unbilled = unbilledRemainingByGroup(projects, [], new Map());
  assert.equal(unbilled.length, 1);
  assert.equal(unbilled[0].remaining, 10_000_000);
  // 귀속 하위는 어미(선지급) 상태를 따라감
  const withChild = [...projects, { id: "C", name: "가짜 하위", status: "merged", quote_amount: 2_000_000, parent_project_id: "P" }];
  assert.equal(receivableOf(withChild, new Map(), new Map()), null);
  assert.equal(unbilledRemainingByGroup(withChild, [], new Map())[0].remaining, 12_000_000);
});
