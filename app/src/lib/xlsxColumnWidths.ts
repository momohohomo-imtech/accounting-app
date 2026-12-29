// 엑셀 칸 너비(글자 폭 기준 — 한글은 2, 10~40칸)·제목 줄 판단 — lib/xlsxExport.ts의 표 한 장(downloadXlsx·downloadXlsxSheets)이 씀.
// 표 위 제목·요약처럼 한 칸만 적힌 줄은 옆 빈칸으로 글자가 넘쳐 보이므로 너비에 세지 않음 — 예전엔 제목 길이 때문에 첫 칸
// ("번호" 등)이 25칸 넘게 넓어졌음(12/29 상세 점검, 일용직 근로자 명단 엑셀). 항목·값을 나란히 적은 줄(견적서 공사명·출장일지
// 프로젝트 등)은 표처럼 너비에 셈.
type Cell = string | number | null | undefined;

const filled = (v: Cell) => String(v ?? "") !== "";

// 엑셀 칸 너비 단위는 숫자 "0" 한 글자 폭 — 한글·한자·전각 글자는 그 두 배쯤이라 2로 셈(예전엔 1로 세서 "E-9 비전문취업"처럼
// 한글이 많은 칸이 옆 칸에 잘렸음 — 12/29 상세 점검).
function displayWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    const wide =
      (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) ||
      (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6);
    w += wide ? 2 : 1;
  }
  return w;
}

/** 한 칸만 적힌 줄(제목·요약) — 너비에 안 세고 테두리도 안 그림(넘친 글자에 칸 선이 지나가지 않게). 빈 줄은 아님. */
export function isTitleRow(row: Cell[]): boolean {
  return row.filter(filled).length === 1;
}

export function xlsxColumnWidths(headers: string[], rows: Cell[][], leadingRows: Cell[][] = []): number[] {
  const counted = [...leadingRows.filter((r) => !isTitleRow(r)), headers, ...rows];
  const colCount = Math.max(headers.length, ...leadingRows.map((r) => r.length), ...rows.map((r) => r.length), 1);
  return Array.from({ length: colCount }, (_, i) => {
    let maxLen = 0;
    for (const r of counted) maxLen = Math.max(maxLen, displayWidth(String(r[i] ?? "")));
    return Math.min(Math.max(maxLen + 2, 10), 40);
  });
}
