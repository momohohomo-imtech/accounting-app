import { test } from "node:test";
import assert from "node:assert/strict";
import { addQuantities, mergeChecklistHeader, mergeChecklistItems, mergeToolNames, parseMergeIds } from "@/lib/toolChecklistMerge";

// 가짜 자료만 — 공구명세서 합쳐서 새로 작성(12/10)
const it = (tool_id: string | null, tool_name: string, quantity: string, for_access_pass = false) => ({ tool_id, tool_name, quantity, for_access_pass });

test("수량 합치기: 숫자는 더하고 글자가 섞이면 이어 적음, 빈칸은 무시", () => {
  assert.equal(addQuantities("2", "1"), "3");
  assert.equal(addQuantities(" 2 ", "10"), "12");
  assert.equal(addQuantities("2", ""), "2");
  assert.equal(addQuantities("", "3"), "3");
  assert.equal(addQuantities("1세트", "2"), "1세트 + 2");
});

test("이름 합치기: [ ] 메모가 없으면 첫 이름 그대로, 다르면 이어 붙임(겹치는 메모는 한 번)", () => {
  assert.equal(mergeToolNames(["가짜 드릴", "가짜 드릴"]), "가짜 드릴");
  assert.equal(mergeToolNames(["가짜 스패너 [13·17mm]", "가짜 스패너 [19mm]"]), "가짜 스패너 [13·17mm · 19mm]");
  assert.equal(mergeToolNames(["가짜 스패너", "가짜 스패너 [19mm]"]), "가짜 스패너 [19mm]");
  assert.equal(mergeToolNames(["가짜 스패너 [19mm]", "가짜 스패너 [19mm]"]), "가짜 스패너 [19mm]");
});

test("품목 합치기: 같은 공구(마스터)·같은 이름(직접 적은 공구)은 한 줄, 수량 합, 반입반출증은 하나라도 켜지면", () => {
  const a = [it("t1", "가짜 드릴", "2"), it("t2", "가짜 스패너 [13mm]", "1"), it(null, "가짜 사다리", "1"), it("t3", "가짜 망치", "")];
  const b = [it("t1", "가짜 드릴", "1", true), it("t2", "가짜 스패너 [19mm]", "2"), it(null, "가짜 사다리 [3m]", "1", true), it(null, "가짜 줄자", "2")];
  assert.deepEqual(mergeChecklistItems([a, b]), [
    it("t1", "가짜 드릴", "3", true),
    it("t2", "가짜 스패너 [13mm · 19mm]", "3"),
    it(null, "가짜 사다리 [3m]", "2", true),
    it(null, "가짜 줄자", "2"),
  ]);
  assert.deepEqual(mergeChecklistItems([]), []);
});

test("머리 칸: 제목 '첫 제목 외 N건 합산', 프로젝트·출장일·조공은 첫 명세서, 메모는 [제목]과 함께 이어 붙임", () => {
  const h = mergeChecklistHeader([
    { title: "가짜 출장 A", project_id: "p1", trip_date: "2026-12-01", helper_count: 2, memo: "가짜 메모 A" },
    { title: "가짜 출장 B", project_id: "p2", trip_date: "2026-12-05", helper_count: 3, memo: " " },
    { title: "가짜 출장 C", project_id: null, trip_date: null, helper_count: null, memo: "가짜 메모 C" },
  ]);
  assert.deepEqual(h, {
    title: "가짜 출장 A 외 2건 합산",
    projectId: "p1",
    tripDate: "2026-12-01",
    helperCount: "2",
    memo: "[가짜 출장 A] 가짜 메모 A\n[가짜 출장 C] 가짜 메모 C",
  });
  assert.equal(mergeChecklistHeader([]).title, "");
});

test("주소 mergeFrom: 쉼표로 나눈 id, 겹침·빈칸 빼고 최대 20개", () => {
  assert.deepEqual(parseMergeIds("a, b,,a,c"), ["a", "b", "c"]);
  assert.deepEqual(parseMergeIds(undefined), []);
  assert.equal(parseMergeIds(Array.from({ length: 30 }, (_, i) => `id${i}`).join(",")).length, 20);
});
