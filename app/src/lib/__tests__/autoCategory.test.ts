import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NO_AUTO_MARK,
  autoCategoryKey,
  carryAutoMarks,
  categorySuggestion,
  clearAutoMark,
  initialAutoMark,
  isAutoPicked,
  stepAutoCategory,
  type AutoCategoryMark,
  type CategorySuggestion,
} from "@/lib/autoCategory";

// 가짜 카테고리 id만
const valid = new Set(["k-자재", "k-식비", "k-공구", "k-매출"]);
const last = { 매입: "k-자재", 매출: "k-매출" };

test("고를 카테고리: 기본 카테고리 먼저 → 같은 구분 최근 거래 카테고리, 목록에 없는 id는 안 씀", () => {
  assert.deepEqual(categorySuggestion({ clientKey: "id:c1", type: "매입", clientDefault: "k-식비", last, validIds: valid }), {
    id: "k-식비",
    from: "default",
  });
  // 기본 카테고리는 불러오기를 기다리지 않음
  assert.deepEqual(categorySuggestion({ clientKey: "id:c1", type: "매입", clientDefault: "k-식비", validIds: valid }), {
    id: "k-식비",
    from: "default",
  });
  assert.deepEqual(categorySuggestion({ clientKey: "id:c1", type: "매입", clientDefault: null, last, validIds: valid }), {
    id: "k-자재",
    from: "last",
  });
  assert.deepEqual(categorySuggestion({ clientKey: "name:가짜 업체", type: "매출", last, validIds: valid }), { id: "k-매출", from: "last" });
  // 아직 불러오는 중 / 없음 / 거래처 없음
  assert.equal(categorySuggestion({ clientKey: "name:가짜 업체", type: "매입", validIds: valid }), undefined);
  assert.equal(categorySuggestion({ clientKey: "name:가짜 업체", type: "매입", last: { 매입: null, 매출: "k-매출" }, validIds: valid }), null);
  assert.equal(categorySuggestion({ clientKey: null, type: "매입", last, validIds: valid }), null);
  // 지운 카테고리(목록에 없음)는 안 씀 — 기본 카테고리가 목록에 없으면 최근 거래로
  assert.equal(categorySuggestion({ clientKey: "id:c1", type: "매입", last: { 매입: "k-지움", 매출: null }, validIds: valid }), null);
  assert.deepEqual(categorySuggestion({ clientKey: "id:c1", type: "매입", clientDefault: "k-지움", last, validIds: valid }), {
    id: "k-자재",
    from: "last",
  });
});

test("열쇠: 구분 + 거래처, 거래처가 없으면 null", () => {
  assert.equal(autoCategoryKey("매입", "id:c1"), "매입|id:c1");
  assert.equal(autoCategoryKey("매출", "name:가짜 업체"), "매출|name:가짜 업체");
  assert.equal(autoCategoryKey("매입", null), null);
});

const pick = (id: string, from: "default" | "last" = "last"): CategorySuggestion => ({ id, from });

test("빈 칸이면 자동으로 고르고 표시, 같은 거래처면 다시 안 바꿈", () => {
  const key = autoCategoryKey("매입", "id:c1");
  const r = stepAutoCategory(NO_AUTO_MARK, key, pick("k-자재"), "");
  assert.deepEqual(r, { category: "k-자재", mark: { seen: key, auto: "k-자재", from: "last" } });
  assert.equal(isAutoPicked(r!.mark, "k-자재"), true);
  assert.equal(stepAutoCategory(r!.mark, key, pick("k-자재"), "k-자재"), null);
});

test("직접 고른 카테고리는 거래처를 바꿔도 그대로(빨간 바탕 없음)", () => {
  const r = stepAutoCategory(NO_AUTO_MARK, "매입|id:c2", pick("k-자재"), "k-공구");
  assert.deepEqual(r, { category: "k-공구", mark: { seen: "매입|id:c2", auto: null, from: null } });
  assert.equal(isAutoPicked(r!.mark, "k-공구"), false);
});

test("직접 바꾸면 보통 색, 같은 거래처에선 직접 비운 칸도 다시 안 채움", () => {
  const auto: AutoCategoryMark = { seen: "매입|id:c1", auto: "k-자재", from: "last" };
  const cleared = clearAutoMark(auto);
  assert.deepEqual(cleared, { seen: "매입|id:c1", auto: null, from: null });
  assert.equal(isAutoPicked(cleared, "k-자재"), false);
  assert.equal(stepAutoCategory(cleared, "매입|id:c1", pick("k-자재"), ""), null);
  // 직접 같은 값을 다시 골라도(표시를 지웠으니) 보통 색
  assert.equal(isAutoPicked(cleared, "k-자재"), false);
});

test("거래처가 바뀌면 자동으로 고른 값만 새 거래처 것으로", () => {
  const auto: AutoCategoryMark = { seen: "매입|id:c1", auto: "k-자재", from: "last" };
  assert.deepEqual(stepAutoCategory(auto, "매입|id:c2", pick("k-식비", "default"), "k-자재"), {
    category: "k-식비",
    mark: { seen: "매입|id:c2", auto: "k-식비", from: "default" },
  });
  // 새 거래처에 카테고리가 없으면 자동 값을 뺌(빈칸)
  assert.deepEqual(stepAutoCategory(auto, "매입|name:가짜 새 업체", null, "k-자재"), {
    category: "",
    mark: { seen: "매입|name:가짜 새 업체", auto: null, from: null },
  });
  // 거래처를 지우면 자동 값도 뺌
  assert.deepEqual(stepAutoCategory(auto, null, null, "k-자재"), { category: "", mark: { seen: null, auto: null, from: null } });
  // 구분이 바뀌면 그 구분의 최근 거래 카테고리로
  assert.deepEqual(stepAutoCategory(auto, "매출|id:c1", pick("k-매출"), "k-자재"), {
    category: "k-매출",
    mark: { seen: "매출|id:c1", auto: "k-매출", from: "last" },
  });
});

test("불러오는 중: 예전 자동 값만 빼고 기다림 → 불러오면 빈칸에 고름, 그사이 직접 고르면 그대로", () => {
  const auto: AutoCategoryMark = { seen: "매입|name:가짜", auto: "k-자재", from: "last" };
  const waiting = stepAutoCategory(auto, "매입|name:가짜 업체", undefined, "k-자재");
  assert.deepEqual(waiting, { category: "", mark: NO_AUTO_MARK });
  // 기다리는 동안 다시 살펴도 바꿀 것 없음(반복 안 함)
  assert.equal(stepAutoCategory(waiting!.mark, "매입|name:가짜 업체", undefined, ""), null);
  assert.deepEqual(stepAutoCategory(waiting!.mark, "매입|name:가짜 업체", pick("k-공구"), ""), {
    category: "k-공구",
    mark: { seen: "매입|name:가짜 업체", auto: "k-공구", from: "last" },
  });
  assert.deepEqual(stepAutoCategory(waiting!.mark, "매입|name:가짜 업체", pick("k-공구"), "k-식비"), {
    category: "k-식비",
    mark: { seen: "매입|name:가짜 업체", auto: null, from: null },
  });
  // 빼 두었다가 원래 거래처로 돌아오면 다시 고름
  assert.deepEqual(stepAutoCategory(waiting!.mark, "매입|name:가짜", pick("k-자재"), ""), {
    category: "k-자재",
    mark: { seen: "매입|name:가짜", auto: "k-자재", from: "last" },
  });
});

test("화면을 열 때는 지금 거래처를 살펴본 것으로 — 수정 화면에서 빈 카테고리도 열자마자 안 채움", () => {
  const mark = initialAutoMark("매입|id:c1");
  assert.equal(stepAutoCategory(mark, "매입|id:c1", pick("k-자재"), ""), null);
  assert.equal(stepAutoCategory(initialAutoMark(null), null, null, ""), null);
  // 열고 나서 거래처를 바꾸면 그때 고름
  assert.deepEqual(stepAutoCategory(mark, "매입|id:c2", pick("k-식비"), ""), {
    category: "k-식비",
    mark: { seen: "매입|id:c2", auto: "k-식비", from: "last" },
  });
});

// 가짜 품목 줄
const ln = (category_id = "", client_id = "", client_name_raw = "", cat_mark?: AutoCategoryMark) => ({
  item_name: "가짜 품목",
  category_id,
  client_id,
  client_name_raw,
  ...(cat_mark ? { cat_mark } : {}),
});

const topClient = { client_id: "c1", client_name_raw: "" };

test("1줄 → 여러 줄: 위쪽 카테고리를 받은 줄은 위쪽 자동 표시도(다른 거래처 줄은 다시 살핌)", () => {
  const topMark: AutoCategoryMark = { seen: "매입|id:c1", auto: "k-자재", from: "last" };
  // splitLineCommons가 빈 칸에 위쪽 값을 옮긴 결과(두 번째 줄은 줄 추가 때 위쪽 표시를 받아 둠)
  const next = [ln(), ln("k-자재", "c1", "", topMark), ln("", "", "가짜 직접")];
  const split = {
    lines: [ln("k-자재", "c1"), ln("k-자재", "c1", "", topMark), ln("k-자재", "", "가짜 직접")],
    common: { category_id: "" },
  };
  const r = carryAutoMarks({ wasPerLine: false, next, common: topClient, commonMark: topMark, split });
  assert.deepEqual(r.commonMark, NO_AUTO_MARK);
  assert.deepEqual(r.lines[0].cat_mark, topMark);
  assert.deepEqual(r.lines[1].cat_mark, topMark);
  assert.deepEqual(r.lines[2].cat_mark, { seen: null, auto: "k-자재", from: "last" });
  // 자기 거래처 줄은 다시 살펴서 위쪽 거래처의 자동 값을 빼고 자기 거래처 것으로
  assert.deepEqual(stepAutoCategory(r.lines[2].cat_mark!, "매입|name:가짜 직접", null, "k-자재"), {
    category: "",
    mark: { seen: "매입|name:가짜 직접", auto: null, from: null },
  });
});

test("1줄 → 여러 줄: 위쪽 카테고리가 직접 고른 것이면 표시 없음, 줄에 제 카테고리가 왔으면(엑셀) 그 줄은 표시 없음", () => {
  const manual: AutoCategoryMark = { seen: "매입|id:c1", auto: null, from: null };
  const next = [ln(), ln("k-식비", "", "가짜 엑셀 업체")];
  const split = { lines: [ln("k-공구", "c1"), ln("k-식비", "", "가짜 엑셀 업체")], common: { category_id: "" } };
  const r = carryAutoMarks({ wasPerLine: false, next, common: topClient, commonMark: manual, split });
  assert.equal(isAutoPicked(r.lines[0].cat_mark, "k-공구"), false);
  assert.deepEqual(r.lines[1].cat_mark, NO_AUTO_MARK);
});

test("1줄 → 여러 줄: 위쪽과 같은 거래처를 받은 빈 줄은 살펴본 열쇠도 같이(직접 비운 카테고리를 새 줄에서 다시 안 채움)", () => {
  const cleared: AutoCategoryMark = { seen: "매입|id:c1", auto: null, from: null };
  const next = [ln(), ln("", "c1", "", cleared)];
  const split = { lines: [ln("", "c1"), ln("", "c1", "", cleared)], common: { category_id: "" } };
  const r = carryAutoMarks({ wasPerLine: false, next, common: topClient, commonMark: cleared, split });
  assert.deepEqual(r.lines[0].cat_mark, cleared);
  assert.deepEqual(r.lines[1].cat_mark, cleared);
  assert.equal(stepAutoCategory(r.lines[1].cat_mark!, "매입|id:c1", { id: "k-자재", from: "last" }, ""), null);
});

test("여러 줄 → 1줄: 남은 줄의 표시가 위쪽으로, 줄의 표시는 지움", () => {
  const lineMark: AutoCategoryMark = { seen: "매입|name:가짜 업체", auto: "k-공구", from: "last" };
  const next = [ln("k-공구", "", "가짜 업체", lineMark)];
  const split = { lines: [ln()], common: { category_id: "k-공구" } };
  const r = carryAutoMarks({ wasPerLine: true, next, common: { client_id: "", client_name_raw: "" }, commonMark: NO_AUTO_MARK, split });
  assert.deepEqual(r.commonMark, lineMark);
  assert.equal(r.lines[0].cat_mark, undefined);
  // 줄 카테고리를 직접 바꾼 뒤면 표시 없이
  const r2 = carryAutoMarks({
    wasPerLine: true,
    next: [ln("k-식비", "", "가짜 업체", lineMark)],
    common: { client_id: "", client_name_raw: "" },
    commonMark: NO_AUTO_MARK,
    split: { lines: [ln()], common: { category_id: "k-식비" } },
  });
  assert.deepEqual(r2.commonMark, { seen: "매입|name:가짜 업체", auto: null, from: null });
});

test("1줄 → 1줄(영수증 한 장): 읽은 카테고리가 오면 자동 표시를 지우고, 안 오면 위쪽 표시 그대로", () => {
  const topMark: AutoCategoryMark = { seen: "매입|id:c1", auto: "k-자재", from: "default" };
  const withCat = carryAutoMarks({
    wasPerLine: false,
    next: [ln("k-식비")],
    common: topClient,
    commonMark: topMark,
    split: { lines: [ln()], common: { category_id: "k-식비" } },
  });
  assert.equal(isAutoPicked(withCat.commonMark, "k-식비"), false);
  const noCat = carryAutoMarks({
    wasPerLine: false,
    next: [ln()],
    common: topClient,
    commonMark: topMark,
    split: { lines: [ln()], common: { category_id: "k-자재" } },
  });
  assert.deepEqual(noCat.commonMark, topMark);
});
