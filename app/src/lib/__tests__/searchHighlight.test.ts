import { test } from "node:test";
import assert from "node:assert/strict";
import { highlightSegments } from "@/lib/searchHighlight";
import { searchTerms } from "@/lib/ledgerSearch";

// 가짜 자료만 — 찾은 글자 강조(12/10 은행 거래 검색)
const hits = (text: string, q: string) =>
  highlightSegments(text, searchTerms(q))
    .filter((s) => s.hit)
    .map((s) => s.text);

test("찾은 글자 강조: 검색과 같은 기준(띄어쓰기·대소문자 무시)으로 원래 글자에서 자리를 찾음", () => {
  assert.deepEqual(highlightSegments("가짜 상사 대금", searchTerms("상사")), [
    { text: "가짜 ", hit: false },
    { text: "상사", hit: true },
    { text: " 대금", hit: false },
  ]);
  assert.deepEqual(hits("가짜 상사 대금", "가짜상사"), ["가짜 상사"], "띄어 쓴 글자도 한 덩어리로");
  assert.deepEqual(hits("Fake Co 대금", "fakeco"), ["Fake Co"], "대소문자 무시");
  assert.deepEqual(hits("가짜,가짜/가짜", "가짜"), ["가짜", "가짜", "가짜"], "여러 번 나오면 모두");
  assert.deepEqual(hits("가짜 가짜", "가짜"), ["가짜 가짜"], "빈칸만 사이에 두고 이어지면 한 덩어리");
  assert.deepEqual(hits("가짜상사 대금", "가짜 상사"), ["가짜상사"], "겹치거나 붙은 자리는 하나로");
  assert.deepEqual(hits("가짜 상사 대금", "가짜 상사"), ["가짜 상사"], "낱말 둘 사이가 빈칸뿐이면 한 덩어리로");
  assert.deepEqual(hits("가짜 대금 상사", "가짜 상사"), ["가짜", "상사"], "사이에 다른 글자가 있으면 따로");
  assert.deepEqual(hits("가짜 상사", "없음"), []);
});

test("찾은 글자 강조: 빈 글자·낱말 없음·이모지 같은 두 칸 글자도 안전", () => {
  assert.deepEqual(highlightSegments("", ["가짜"]), []);
  assert.deepEqual(highlightSegments("가짜", []), [{ text: "가짜", hit: false }]);
  assert.deepEqual(hits("🔁 가짜 상사", "상사"), ["상사"]);
  assert.deepEqual(
    highlightSegments("🔁가짜", searchTerms("가짜")).map((s) => s.text).join(""),
    "🔁가짜",
    "조각을 이으면 원래 글자"
  );
  // 나뉜 한글(NFD)로 저장된 글자도 합친 글자(NFC)로 찾음
  assert.deepEqual(hits("가짜".normalize("NFD"), "가짜"), ["가짜"]);
});
