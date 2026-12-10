// 찾은 글자 강조(12/10 은행 거래 검색) — 검색과 같은 기준(띄어쓰기·대소문자 무시, lib/ledgerSearch.ts의 searchTerms로 나눈 낱말)으로
// 원래 글자에서 찾은 자리를 나눔. "현대기계"로 찾으면 "현대 기계"의 빈칸까지 한 덩어리로, "현대 기계"(낱말 둘)로 찾아도 사이가 빈칸뿐이면
// 한 덩어리로 강조. 검사: searchHighlight.test.ts

export type HighlightSegment = { text: string; hit: boolean };

/** 글자를 강조할 조각/안 할 조각으로 — terms는 이미 소문자·빈칸 없는 낱말(searchTerms 결과) */
export function highlightSegments(text: string, terms: string[]): HighlightSegment[] {
  const src = (text ?? "").normalize("NFC");
  const words = terms.filter(Boolean);
  if (!src || words.length === 0) return src ? [{ text: src, hit: false }] : [];
  // flat = 빈칸을 뺀 소문자 글자, at[i] = flat[i]가 온 원래 글자 자리(시작·끝, 코드 단위)
  let flat = "";
  const at: [number, number][] = [];
  let i = 0;
  for (const ch of src) {
    const start = i;
    i += ch.length;
    if (/\s/.test(ch)) continue;
    const low = ch.toLowerCase();
    for (let k = 0; k < low.length; k++) at.push([start, i]);
    flat += low;
  }
  const marks: [number, number][] = [];
  for (const word of words) {
    let from = 0;
    for (;;) {
      const pos = flat.indexOf(word, from);
      if (pos < 0) break;
      marks.push([at[pos][0], at[pos + word.length - 1][1]]);
      from = pos + word.length;
    }
  }
  if (marks.length === 0) return [{ text: src, hit: false }];
  marks.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [s, e] of marks) {
    const last = merged[merged.length - 1];
    // 겹치거나 붙었거나, 사이가 빈칸뿐이면 한 덩어리
    if (last && (s <= last[1] || /^\s+$/.test(src.slice(last[1], s)))) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  const out: HighlightSegment[] = [];
  let cur = 0;
  for (const [s, e] of merged) {
    if (s > cur) out.push({ text: src.slice(cur, s), hit: false });
    out.push({ text: src.slice(s, e), hit: true });
    cur = e;
  }
  if (cur < src.length) out.push({ text: src.slice(cur), hit: false });
  return out;
}
