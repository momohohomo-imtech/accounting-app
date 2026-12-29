import { test } from "node:test";
import assert from "node:assert/strict";
import { isTitleRow, xlsxColumnWidths } from "@/lib/xlsxColumnWidths";

test("isTitleRow: 한 칸만 적힌 줄만 제목 줄(빈 줄·항목+값 줄은 아님)", () => {
  assert.equal(isTitleRow(["가짜 명단 · 2026-12-29"]), true);
  assert.equal(isTitleRow(["", "", "합계 1,000원"]), true);
  assert.equal(isTitleRow([]), false);
  assert.equal(isTitleRow(["", null, undefined]), false);
  assert.equal(isTitleRow(["프로젝트", "가짜 현장"]), false);
  assert.equal(isTitleRow([0]), true);
});

test("xlsxColumnWidths: 긴 제목 줄은 첫 칸 너비에 안 셈, 항목+값 줄·머리글·내용은 셈(10~40칸)", () => {
  const title = "일용직 근로자 명단 · 2026-12-29 (선택 2명)";
  assert.deepEqual(xlsxColumnWidths(["번호", "이름"], [[1, "가짜 둘"], [2, "가짜 셋"]], [[title], ["총 2명"], []]), [10, 10]);
  // 예전 계산(제목 포함)이면 첫 칸이 제목 길이 + 2
  assert.ok(title.length + 2 > 25);
  // 항목+값 줄(출장일지·견적서 정보 줄)은 표처럼 셈
  assert.deepEqual(xlsxColumnWidths(["날짜", "내용"], [["2026-12-02", "가짜"]], [["프로젝트", "가짜 이름"]]), [12, 11]);
  // 상한 40·하한 10, 머리글보다 칸 많은 줄도
  assert.deepEqual(xlsxColumnWidths(["a"], [["x".repeat(60), "y"]]), [40, 10]);
  assert.deepEqual(xlsxColumnWidths([], []), [10]);
});

test("xlsxColumnWidths: 한글은 숫자·영문 두 글자 폭으로 셈(한글 많은 칸이 옆 칸에 잘리지 않게)", () => {
  // "E-9 " 4 + 한글 5자 × 2 = 14 → 여백 2 = 16
  assert.deepEqual(xlsxColumnWidths(["체류자격"], [["E-9 비전문취업"]]), [16]);
  assert.deepEqual(xlsxColumnWidths(["금액"], [[1234567]]), [10]);
  // 한글 긴 글자는 40에서 멈춤
  assert.deepEqual(xlsxColumnWidths(["품목"], [["가".repeat(30)]]), [40]);
});
