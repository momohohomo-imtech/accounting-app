// 화성 "반입/반출 확인증(부품,공구,기타)" 양식(기아 오토랜드 화성) — 12/5 사용자가 준 스캔(A4 한 장)과 똑같이(사용자 요청 "완전히 동일한
// 형식으로" → 추천대로: 품명·반입수량만 앱이 채우고 나머지는 손으로, 34줄, 실제 크기 1:1로 A4 한 장).
// 모든 값은 mm — 스캔(1249×1765px = A4, 1px ≈ 0.168mm)에서 선·글자 위치를 재서 기울어짐을 고친 값. 기준점 = 표 왼쪽 끝(x 0)·KIA 로고
// 위 끝(y 0). 글자는 스캔의 글자 폭(textLength)·세로 가운데로 맞춤 — 글꼴이 달라도 자리·폭이 스캔과 같음.
// 화면·인쇄(AccessPassPermitTable — SVG 하나로 그림)와 엑셀(lib/xlsxExport.ts의 downloadAccessPassFormXlsx)이 같은 값을 씀.
// 검사: hwaseongPermit.test.ts

import { formatPermitQuantity } from "@/lib/koreanNumber";

/** 품목 줄 수(스캔 그대로) — 품목이 더 많으면 줄을 늘리고 인쇄 때 한 장에 맞춰 줄임 */
export const HWASEONG_ROWS = 34;

export const HW_WIDTH = 181.7;
/** 굵은 선(업체명 줄 테두리·표 틀)·가는 선 두께(mm) */
export const HW_THICK = 0.6;
export const HW_THIN = 0.25;

/** 업체명 줄 칸 경계 — 업체명 | 빈칸 | 성명 | 빈칸 | 전화번호 | 빈칸 | 반입사유 | 빈칸 */
export const HW_INFO_X = [0, 15.95, 39.66, 51.43, 71.1, 90.6, 117.84, 137.34, HW_WIDTH];
/** 표 칸 경계 — 차종 | 품명 | 부번/SER.NO | 반입수량 | 부품상태 | 반출수량(반출수량은 굵은 틀 바깥) */
export const HW_COL_X = [0, 15.94, 67.23, 114.14, 133.64, 160.88, HW_WIDTH];
/** 아래 확인란 경계 — 왼쪽 확인 문구 | 입문확인(보안대) | 반입물품확인(보안대) | 출문승인(통제부서) */
export const HW_BOX_X = [0, 74.89, 110.03, 145.17, HW_WIDTH];

export const HW_INFO_TOP = 9.68;
export const HW_INFO_H = 7.74;
export const HW_HEAD_H = 5.72;
export const HW_ROW_H = 5.52;
/** 표 아래 선 → 아래 확인란 위 선 */
export const HW_BOX_GAP = 5.33;
export const HW_BOX_H = 45.68;
/** 아래 확인란 오른쪽 세 칸의 머리 줄 높이, 왼쪽 두 문구 칸 나눔(위 칸 높이) */
export const HW_BOX_HEAD_H = 6.14;
export const HW_BOX_SPLIT = 19.85;
/** 아래 확인란 아래 선 → 양식 끝(바닥글 아래) */
export const HW_FOOT_H = 6.8;

export const HW_TITLE = "반입/반출 확인증(부품,공구,기타)";
export const HW_NOTE = "※ 이 반입증은 부서(팀) 확인자 서명 및 출문승인(통제부서) 통제필후 출문 가능함.";
export const HW_INFO_LABELS = ["업체명", "성명", "전화번호", "반입사유"] as const;
export const HW_HEADERS = ["차종", "품 명", "부번/SER.NO", "반입수량", "부품상태", "반출수량"] as const;
/** 머리글 중 굵은 글자(스캔 그대로) */
export const HW_HEAD_BOLD = [true, true, false, false, true, false] as const;
export const HW_BOX_HEADS = ["입문확인(보안대)", "반입물품확인(보안대)", "출문승인(통제부서)"] as const;
export const HW_BOX_HEAD_BOLD = [false, false, true] as const;
export const HW_FOOT_TEXT = "권(회총무)제 1020 2001. 6. 13 개정";
export const HW_FOOT_PLACE = "AutoLand화성";
export const HW_KIA_LOGO = "/kia-logo-form.png";
/** 바닥글 DOING — 원래 색 로고(doing-logo-form.png)의 글자 부분만 검게(스캔처럼) */
export const HW_DOING_LOGO = "/doing-wordmark-form.png";

export type HwLine = { x1: number; y1: number; x2: number; y2: number; w: number };
/** x: anchor가 start면 글자 왼쪽, middle이면 가운데 / y: 글자 세로 가운데 / size: pt / fit: 글자 폭(mm, 있으면 그 폭에 맞춰 늘이거나 줄임) */
export type HwText = { text: string; x: number; y: number; size: number; bold?: boolean; anchor?: "start" | "middle"; fit?: number };
export type HwImage = { href: string; x: number; y: number; w: number; h: number; alt: string };
export type HwItem = { tool_name: string; quantity: string };

export type HwLayout = {
  width: number;
  height: number;
  rowCount: number;
  /** 줄마다 위 끝 y(품목 줄 0부터) */
  rowTop: number[];
  tableBottom: number;
  boxTop: number;
  boxBottom: number;
  lines: HwLine[];
  texts: HwText[];
  images: HwImage[];
};

const PT_MM = 25.4 / 72;

/** 글자 폭 어림(em) — 한글·한자 0.92, 숫자·대문자 0.6, 소문자 0.5, 빈칸 0.28, 그 밖 기호 0.35 */
export function estimateEm(text: string): number {
  let em = 0;
  for (const ch of text) {
    if (/[ᄀ-ᇿ㄰-㆏가-힯一-鿿　-〿＀-￯]/.test(ch)) em += 0.92;
    else if (/[0-9A-Z]/.test(ch)) em += 0.6;
    else if (/[a-z]/.test(ch)) em += 0.5;
    else if (ch === " ") em += 0.28;
    else em += 0.35;
  }
  return em;
}

/**
 * 칸에 넣을 글자 크기 — 기본 크기에서 칸 폭(maxMm)을 넘으면 줄이되 minPt까지만, 그래도 넘치면 fit(그 폭에 맞춰 눌러 담음)으로.
 * 줄 높이(5.5mm)는 그대로라 긴 품명도 한 줄.
 */
export function fitCellText(text: string, maxMm: number, basePt = 10, minPt = 7): { size: number; fit?: number } {
  const em = estimateEm(text);
  if (em === 0) return { size: basePt };
  const widthAt = (pt: number) => em * pt * PT_MM;
  if (widthAt(basePt) <= maxMm) return { size: basePt };
  const size = Math.max(minPt, Math.floor((maxMm / (em * PT_MM)) * 10) / 10);
  return widthAt(size) <= maxMm ? { size } : { size, fit: maxMm };
}

const mid = (a: number, b: number) => (a + b) / 2;

/** 양식 전체(선·글자·그림) — 품목은 위에서부터 한 줄씩(품명·반입수량만), 줄 수는 34줄 또는 품목 수 중 큰 쪽 */
export function hwaseongLayout(items: HwItem[]): HwLayout {
  const rowCount = Math.max(HWASEONG_ROWS, items.length);
  const infoTop = HW_INFO_TOP;
  const infoBottom = infoTop + HW_INFO_H;
  const headBottom = infoBottom + HW_HEAD_H;
  const rowTop = Array.from({ length: rowCount }, (_, i) => headBottom + i * HW_ROW_H);
  const tableBottom = headBottom + rowCount * HW_ROW_H;
  const boxTop = tableBottom + HW_BOX_GAP;
  const boxBottom = boxTop + HW_BOX_H;
  const split = boxTop + HW_BOX_SPLIT;
  const height = boxBottom + HW_FOOT_H;
  const T = HW_THICK;
  const t = HW_THIN;
  const W = HW_WIDTH;
  const [c0, c1, c2, c3, c4, c5, c6] = HW_COL_X;

  const lines: HwLine[] = [];
  const h = (x1: number, x2: number, y: number, w: number) => lines.push({ x1, y1: y, x2, y2: y, w });
  const v = (x: number, y1: number, y2: number, w: number) => lines.push({ x1: x, y1, x2: x, y2, w });

  // 업체명 줄 — 굵은 테두리(모서리가 비지 않게 굵은 선 끝을 반 두께만큼 늘림), 안쪽 칸은 가는 선
  h(-T / 2, W + T / 2, infoTop, T);
  h(-T / 2, W + T / 2, infoBottom, T);
  v(0, infoTop, infoBottom, T);
  v(W, infoTop, infoBottom, T);
  for (const x of HW_INFO_X.slice(1, -1)) v(x, infoTop, infoBottom, t);
  // 머리글·품목 줄 — 차종~부품상태는 굵은 틀, 반출수량 칸은 틀 바깥(가는 선)
  v(c0, infoBottom, tableBottom + T / 2, T);
  v(c5, infoBottom, tableBottom + T / 2, T);
  v(c6, infoBottom, tableBottom, t);
  for (const x of [c1, c2, c3, c4]) v(x, infoBottom, tableBottom, t);
  h(0, W, headBottom, t);
  for (let i = 1; i < rowCount; i++) h(0, W, rowTop[i], t);
  h(-T / 2, c5 + T / 2, tableBottom, T);
  h(c5, W, tableBottom, t);
  // 아래 확인란 — 모두 가는 선
  h(0, W, boxTop, t);
  h(0, W, boxBottom, t);
  v(0, boxTop, boxBottom, t);
  v(W, boxTop, boxBottom, t);
  for (const x of HW_BOX_X.slice(1, -1)) v(x, boxTop, boxBottom, t);
  h(0, HW_BOX_X[1], split, t);
  h(HW_BOX_X[1], W, boxTop + HW_BOX_HEAD_H, t);

  const texts: HwText[] = [];
  // 제목·업체명 줄·머리글(스캔의 글자 폭 그대로)
  texts.push({ text: HW_TITLE, x: 66.37, y: 4.37, size: 20, bold: true, fit: 88.95 });
  const infoY = mid(infoTop, infoBottom);
  const infoFit = [9.08, 5.72, 12.11, 12.45];
  HW_INFO_LABELS.forEach((text, i) => {
    texts.push({ text, x: mid(HW_INFO_X[i * 2], HW_INFO_X[i * 2 + 1]), y: infoY, size: 10.5, anchor: "middle", fit: infoFit[i] });
  });
  const headY = mid(infoBottom, headBottom);
  const headFit = [5.88, 8.07, 19.67, 12.44, 12.1, 12.27];
  HW_HEADERS.forEach((text, i) => {
    texts.push({ text, x: mid(HW_COL_X[i], HW_COL_X[i + 1]), y: headY, size: 10.5, bold: HW_HEAD_BOLD[i], anchor: "middle", fit: headFit[i] });
  });
  // 품목 — 품명(왼쪽 1.2mm 띄움)·반입수량(가운데, "# 둘 #"처럼 한글 — 양식의 "한글기재")
  items.forEach((item, i) => {
    const y = rowTop[i] + HW_ROW_H / 2;
    const name = item.tool_name.trim();
    if (name) texts.push({ text: name, x: c1 + 1.2, y, ...fitCellText(name, c2 - c1 - 2.4) });
    const qty = formatPermitQuantity(item.quantity);
    if (qty) texts.push({ text: qty, x: mid(c3, c4), y, anchor: "middle", ...fitCellText(qty, c4 - c3 - 2) });
  });
  // ※ 안내 줄
  texts.push({ text: HW_NOTE, x: 2.37, y: tableBottom + 2.63, size: 12, bold: true, fit: 137.53 });
  // 아래 확인란 — 왼쪽 두 문구 칸(스캔 자리 그대로)
  texts.push({ text: "상기 물품이 화성공장으로  반입됨을 확인함", x: 2.04, y: boxTop + 3.95, size: 11, fit: 62.38 });
  for (const [ch, x] of [["년", 41.99], ["월", 52.58], ["일", 62.08]] as const) {
    texts.push({ text: ch, x, y: boxTop + 10.34, size: 11, bold: true, anchor: "middle" });
  }
  texts.push({ text: "보안대 확인자 :", x: 3.07, y: boxTop + 16.82, size: 11, fit: 21.36 });
  texts.push({ text: "(서명)", x: 60.07, y: boxTop + 16.82, size: 11, fit: 8.24 });
  texts.push({ text: "상기 물품은 화성공장 물품이 아님을 확인함", x: 2.08, y: split + 3.7, size: 11, fit: 62.21 });
  for (const [ch, x] of [["년", 44.12], ["월", 54.55], ["일", 64.05]] as const) {
    texts.push({ text: ch, x, y: split + 10.27, size: 11, bold: true, anchor: "middle" });
  }
  texts.push({ text: "부서(팀)명 :", x: 3.11, y: split + 17.0, size: 10.5, fit: 16.65 });
  texts.push({ text: "부서(팀) 확인자 :", x: 3.29, y: split + 23.39, size: 10.5, fit: 23.72 });
  // 오른쪽 세 칸 머리
  const boxHeadY = boxTop + HW_BOX_HEAD_H / 2;
  const boxHeadFit = [24.22, 30.61, 27.08];
  HW_BOX_HEADS.forEach((text, i) => {
    texts.push({ text, x: mid(HW_BOX_X[i + 1], HW_BOX_X[i + 2]), y: boxHeadY, size: 10.5, bold: HW_BOX_HEAD_BOLD[i], anchor: "middle", fit: boxHeadFit[i] });
  });
  // 바닥글
  texts.push({ text: HW_FOOT_TEXT, x: 1.28, y: boxBottom + 3.53, size: 6.5, fit: 38.51 });
  texts.push({ text: HW_FOOT_PLACE, x: 83.5, y: boxBottom + 4.37, size: 9.5, fit: 23.88 });

  const images: HwImage[] = [
    { href: HW_KIA_LOGO, x: 0.63, y: 0, w: 33.12, h: 7.76, alt: "KIA" },
    { href: HW_KIA_LOGO, x: 60.13, y: boxBottom + 2.26, w: 19.51, h: 4.57, alt: "KIA" },
    { href: HW_DOING_LOGO, x: 163.7, y: boxBottom + 1.43, w: 15.47, h: 3.37, alt: "DOING" },
  ];

  return { width: W, height, rowCount, rowTop, tableBottom, boxTop, boxBottom, lines, texts, images };
}

// ── 엑셀(받기) ────────────────────────────────────────────────────────────────────────────────────────────────
// 같은 양식을 엑셀 칸으로: 열 = 업체명 줄·표·확인란의 세로선 자리를 모두 합친 15칸(A~O), 줄 = 가로선이 지나는 높이마다(확인란은 글자 줄마다).
// 선은 위 SVG 선(lines)을 그대로 칸 테두리로 옮김(굵은 선 = medium, 가는 선 = thin) — 화면·인쇄와 같은 자리.
// 엑셀은 글자를 눌러 담을 수 없어서 스캔 글자 폭(fit)의 1.08배를 넘는 글자는 크기를 줄이고, 칸 안 글자 자리는 앞 빈칸으로 맞춤(년·월·일 등).

/** 확인란 줄 높이(mm) — 머리 줄 | 년·월·일 | 보안대 확인자 | (나눔선) 둘째 문구 | 년·월·일 | 부서(팀)명 | 부서(팀) 확인자 */
export const HW_XLSX_BOX_ROWS = [
  HW_BOX_HEAD_H,
  7.26,
  HW_BOX_SPLIT - HW_BOX_HEAD_H - 7.26,
  7.05,
  6.5,
  6.6,
  HW_BOX_H - HW_BOX_SPLIT - 7.05 - 6.5 - 6.6,
];
/** 엑셀이 칸 왼쪽에 두는 글자 여백(mm, 약 2px) */
const XLSX_INSET = 0.6;
/** 엑셀 글자 폭은 스캔 글자 폭(fit)의 이만큼까지 */
const XLSX_FIT_SLACK = 1.08;

export type HwXlsxCell = {
  /** 1부터 */
  row: number;
  col: number;
  /** 합칠 칸의 끝(없으면 한 칸) */
  toRow?: number;
  toCol?: number;
  text?: string;
  /** pt */
  size: number;
  bold?: boolean;
  align: "left" | "center";
  valign: "top" | "middle" | "bottom";
  /** 칸보다 길면 엑셀이 줄여서 보여 줌 */
  shrink?: boolean;
};
export type HwXlsxEdge = { row: number; col: number; side: "top" | "bottom" | "left" | "right"; style: "thin" | "medium" };
/** 그림 — col·row는 0부터(엑셀 그림 고정점 칸), off는 그 칸 왼쪽 위에서 잰 mm */
export type HwXlsxImage = { href: string; alt: string; col: number; row: number; offXMm: number; offYMm: number; wMm: number; hMm: number };
export type HwXlsxSpec = { colMm: number[]; rowMm: number[]; cells: HwXlsxCell[]; edges: HwXlsxEdge[]; images: HwXlsxImage[] };

/** 엑셀 글자 크기(pt, 0.5 단위) — 기본 크기, 단 글자 폭이 maxMm를 넘으면 줄임 */
export function xlsxFontPt(text: string, basePt: number, maxMm: number): number {
  const em = estimateEm(text);
  if (em === 0 || em * basePt * PT_MM <= maxMm) return basePt;
  return Math.floor((maxMm / (em * PT_MM)) * 2) / 2;
}

/** 화성 양식 엑셀 — 칸 너비·줄 높이(mm), 칸 글자·합치기, 칸 테두리, 로고 자리. 쓰기는 lib/xlsxExport.ts(buildAccessPassWorkbook) */
export function hwaseongXlsxSpec(items: HwItem[]): HwXlsxSpec {
  const layout = hwaseongLayout(items);
  // 열 경계 — 15.94·15.95처럼 0.05mm 안은 같은 선
  const X: number[] = [];
  for (const x of [...HW_COL_X, ...HW_INFO_X, ...HW_BOX_X].sort((a, b) => a - b)) {
    if (!X.length || x - X[X.length - 1] >= 0.05) X.push(x);
  }
  const boxTops = HW_XLSX_BOX_ROWS.reduce<number[]>((acc, h) => [...acc, acc[acc.length - 1] + h], [layout.boxTop]);
  const Y = [0, HW_INFO_TOP, HW_INFO_TOP + HW_INFO_H, ...layout.rowTop, layout.tableBottom, ...boxTops, layout.height];
  const at = (B: number[], v: number) => B.findIndex((b) => Math.abs(b - v) < 0.05);

  // 선 → 칸 테두리(경계 양쪽 칸 모두에)
  const edges: HwXlsxEdge[] = [];
  const TOL = 0.4; // 굵은 선 끝을 반 두께(0.3mm) 늘린 것까지
  const within = (B: number[], a: number, b: number) => {
    const out: number[] = [];
    for (let i = 1; i < B.length; i++) if (B[i - 1] >= a - TOL && B[i] <= b + TOL) out.push(i);
    return out;
  };
  for (const ln of layout.lines) {
    const style = ln.w >= HW_THICK ? "medium" : "thin";
    if (ln.y1 === ln.y2) {
      const k = at(Y, ln.y1);
      if (k < 0) continue;
      for (const col of within(X, ln.x1, ln.x2)) {
        if (k > 0) edges.push({ row: k, col, side: "bottom", style });
        if (k < Y.length - 1) edges.push({ row: k + 1, col, side: "top", style });
      }
    } else {
      const k = at(X, ln.x1);
      if (k < 0) continue;
      for (const row of within(Y, ln.y1, ln.y2)) {
        if (k > 0) edges.push({ row, col: k, side: "right", style });
        if (k < X.length - 1) edges.push({ row, col: k + 1, side: "left", style });
      }
    }
  }

  const cells: HwXlsxCell[] = [];
  const rowAt = (y: number) => at(Y, y) + 1;
  const inCell = (text: string, basePt: number, x1: number, x2: number) => xlsxFontPt(text, basePt, x2 - x1 - XLSX_INSET * 2);
  const put = (row: number, x1: number, x2: number, opt: Partial<HwXlsxCell> = {}) => {
    const col = at(X, x1) + 1;
    const toCol = at(X, x2);
    cells.push({ row, col, ...(toCol > col ? { toCol } : {}), size: 10.5, align: "center", valign: "middle", ...opt });
  };
  // 업체명 줄 — 이름 칸·빈칸(빈칸도 합쳐 둠: 엑셀에서 바로 적게)
  const infoRow = rowAt(HW_INFO_TOP);
  for (let i = 0; i + 1 < HW_INFO_X.length; i++) {
    const [x1, x2] = [HW_INFO_X[i], HW_INFO_X[i + 1]];
    const label = i % 2 === 0 ? HW_INFO_LABELS[i / 2] : undefined;
    put(infoRow, x1, x2, label ? { text: label, size: inCell(label, 10.5, x1, x2) } : {});
  }
  // 머리글·품목 줄 — 품명(왼쪽)·반입수량("# 둘 #", 가운데)만 채움
  const headRow = rowAt(HW_INFO_TOP + HW_INFO_H);
  HW_HEADERS.forEach((text, i) => {
    const [x1, x2] = [HW_COL_X[i], HW_COL_X[i + 1]];
    put(headRow, x1, x2, { text, bold: HW_HEAD_BOLD[i], size: inCell(text, 10.5, x1, x2) });
  });
  layout.rowTop.forEach((top, i) => {
    const row = rowAt(top);
    const name = items[i]?.tool_name.trim() ?? "";
    const qty = items[i] ? formatPermitQuantity(items[i].quantity) : "";
    for (let c = 0; c + 1 < HW_COL_X.length; c++) {
      const [x1, x2] = [HW_COL_X[c], HW_COL_X[c + 1]];
      if (c === 1) put(row, x1, x2, { ...(name ? { text: name } : {}), size: fitCellText(name, x2 - x1 - 2.4).size, align: "left", shrink: true });
      else if (c === 3) put(row, x1, x2, { ...(qty ? { text: qty } : {}), size: fitCellText(qty, x2 - x1 - 2).size, shrink: true });
      else put(row, x1, x2, { size: 10 });
    }
  });
  // 아래 확인란 오른쪽 세 칸 — 머리 줄 + 그 아래 서명 칸(세로로 합침)
  const boxRow = rowAt(layout.boxTop);
  HW_BOX_HEADS.forEach((text, i) => {
    const [x1, x2] = [HW_BOX_X[i + 1], HW_BOX_X[i + 2]];
    put(boxRow, x1, x2, { text, bold: HW_BOX_HEAD_BOLD[i], size: inCell(text, 10.5, x1, x2) });
    put(boxRow + 1, x1, x2, { toRow: boxRow + HW_XLSX_BOX_ROWS.length - 1 });
  });
  // 나머지 글자(제목·※ 안내·확인 문구·년월일·바닥글) — 글자 왼쪽 끝이 든 칸에 앞 빈칸으로 자리를 맞춤(같은 칸이면 빈칸으로 이음)
  const boxHeads: readonly string[] = HW_BOX_HEADS;
  const free = layout.texts.filter((t) => (t.y < HW_INFO_TOP || t.y > layout.tableBottom) && !boxHeads.includes(t.text));
  const groups = new Map<string, { row: number; col: number; parts: { text: string; left: number; size: number; bold: boolean; y: number }[] }>();
  for (const t of free) {
    const size = t.fit ? xlsxFontPt(t.text, t.size, t.fit * XLSX_FIT_SLACK) : t.size;
    const left = t.anchor === "middle" ? t.x - (estimateEm(t.text) * size * PT_MM) / 2 : t.x;
    const row = Y.findIndex((b, i) => i > 0 && t.y < b);
    // 글자가 든 칸 — 엑셀 글자 시작이 스캔보다 1.5mm 넘게 오른쪽으로 가지 않는 마지막 칸(나머지는 앞 빈칸으로)
    let col = 1;
    for (let i = 1; i < X.length; i++) if (X[i - 1] + XLSX_INSET <= left + 1.5) col = i;
    const key = `${row}:${col}`;
    const group = groups.get(key) ?? { row, col, parts: [] };
    group.parts.push({ text: t.text, left, size, bold: Boolean(t.bold), y: t.y });
    groups.set(key, group);
  }
  for (const g of groups.values()) {
    g.parts.sort((a, b) => a.left - b.left);
    const size = Math.min(...g.parts.map((p) => p.size));
    const space = 0.28 * size * PT_MM;
    let cursor = X[g.col - 1] + XLSX_INSET;
    let text = "";
    for (const p of g.parts) {
      const count = Math.max(0, Math.round((p.left - cursor) / space));
      text += " ".repeat(count) + p.text;
      cursor += count * space + estimateEm(p.text) * size * PT_MM;
    }
    // 글자 세로 가운데가 줄 가운데보다 0.6mm 넘게 아래면 아래 맞춤, 위면 위 맞춤
    const dy = g.parts[0].y - (Y[g.row - 1] + Y[g.row]) / 2;
    cells.push({
      row: g.row,
      col: g.col,
      text,
      size,
      bold: g.parts.every((p) => p.bold),
      align: "left",
      valign: dy > 0.6 ? "bottom" : dy < -0.6 ? "top" : "middle",
    });
  }

  const images: HwXlsxImage[] = layout.images.map((img) => {
    let col = 0;
    for (let i = 1; i < X.length; i++) if (X[i - 1] <= img.x + 1e-6) col = i - 1;
    let row = 0;
    for (let i = 1; i < Y.length; i++) if (Y[i - 1] <= img.y + 1e-6) row = i - 1;
    return { href: img.href, alt: img.alt, col, row, offXMm: img.x - X[col], offYMm: img.y - Y[row], wMm: img.w, hMm: img.h };
  });

  return {
    colMm: X.slice(1).map((x, i) => x - X[i]),
    rowMm: Y.slice(1).map((y, i) => y - Y[i]),
    cells,
    edges,
    images,
  };
}
