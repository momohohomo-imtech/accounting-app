import { Fragment } from "react";
import { highlightSegments } from "@/lib/searchHighlight";

// 검색해서 찾은 글자를 노란 바탕으로(12/10 은행 거래 검색 — 검색과 같은 기준: 띄어쓰기·대소문자 무시, lib/searchHighlight.ts).
// 인쇄는 바탕색이 안 나와서 글자만 보임.
export function HighlightText({ text, terms }: { text: string; terms: string[] }) {
  if (terms.length === 0) return <>{text}</>;
  return (
    <>
      {highlightSegments(text, terms).map((s, i) =>
        s.hit ? (
          <mark key={i} className="rounded-sm bg-yellow-200 text-inherit">
            {s.text}
          </mark>
        ) : (
          <Fragment key={i}>{s.text}</Fragment>
        )
      )}
    </>
  );
}
