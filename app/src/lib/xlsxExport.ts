import ExcelJS from "exceljs";
import { isTitleRow, xlsxColumnWidths } from "@/lib/xlsxColumnWidths";
import { workTitleOneLine } from "@/lib/workLogSummary";
import type { MonthCell } from "@/lib/calendar";
import { WEEKDAY_LABELS } from "@/lib/calendar";
import { workLogColorExcelArgb } from "@/lib/workLogColors";
import { siteColorExcelArgb } from "@/lib/siteColor";
import { HW_DOING_LOGO, HW_KIA_LOGO, hwaseongXlsxSpec, type HwItem } from "@/lib/hwaseongPermit";
import { safeSheetName } from "@/lib/sheetName";
import { isQtyTimesPrice, QUOTE_TEMPLATE_COLUMNS, quoteTemplateItems } from "@/lib/quoteExcel";
import type { QuoteItemInput } from "@/lib/actions/quotes";
import {
  formatAmount,
  teamColor,
  tintHex,
  UNIT_LABEL,
  type ChartColumn,
  type ScheduledStep,
  type SequenceUnit,
  type TeamColorKey,
} from "@/lib/workSequence";
import {
  chunkForRows,
  MEMO_LINE_HEIGHT,
  MEMO_MAX_LINES_PER_ROW,
  MEMO_VALUE_WIDTH,
  wrappedLineCount,
  type MemoField,
} from "@/lib/memoExport";

function triggerDownload(buffer: ExcelJS.Buffer, filename: string) {
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export type XlsxSheet = {
  name: string;
  headers: string[];
  rows: (string | number)[][];
  leadingRows?: (string | number)[][];
  /** 엑셀에서 바로 인쇄할 때 용지·방향(없으면 엑셀 기본) — 일용직 근로자 명단은 A4 가로 한 폭 */
  pageSetup?: Partial<ExcelJS.PageSetup>;
};

export async function downloadXlsx(
  filename: string,
  headers: string[],
  rows: (string | number)[][],
  sheetName = "Sheet1",
  leadingRows: (string | number)[][] = [],
  pageSetup?: Partial<ExcelJS.PageSetup>
) {
  await downloadXlsxSheets(filename, [{ name: sheetName, headers, rows, leadingRows, pageSetup }]);
}

// 시트 여러 개짜리 엑셀(통합 보고서 — 프로젝트별·매입내역·대행구매·받은 돈 내역). 시트마다 downloadXlsx와 같은 모양.
export async function downloadXlsxSheets(filename: string, sheets: XlsxSheet[]) {
  const wb = new ExcelJS.Workbook();
  for (const sheet of sheets) addSheet(wb, sheet);
  triggerDownload(await wb.xlsx.writeBuffer(), filename);
}

function addSheet(wb: ExcelJS.Workbook, { name: sheetName, headers, rows, leadingRows = [], pageSetup }: XlsxSheet) {
  // 장 이름에 거래처·카테고리 이름이 들어가는 엑셀이 있어서 엑셀이 안 받는 글자는 다듬음(lib/sheetName.ts)
  const ws = wb.addWorksheet(safeSheetName(sheetName), {
    views: [{ state: "frozen", ySplit: leadingRows.length + 1 }],
    ...(pageSetup ? { pageSetup } : {}),
  });

  leadingRows.forEach((r, i) => {
    const row = ws.addRow(r);
    row.font = { bold: i === 0 };
  });

  const headerRow = ws.addRow(headers);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
  headerRow.alignment = { vertical: "middle", horizontal: "center" };
  headerRow.height = 20;

  ws.addRows(rows);

  const thin = { style: "thin" as const, color: { argb: "FFCBD5E1" } };
  ws.eachRow((row, rowNumber) => {
    // 표 위 한 칸짜리 제목·요약 줄은 테두리 없이(옆 칸으로 넘친 글자에 칸 선이 지나가지 않게 — lib/xlsxColumnWidths.ts)
    const leading = rowNumber <= leadingRows.length ? leadingRows[rowNumber - 1] : null;
    if (leading && isTitleRow(leading)) return;
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = { top: thin, left: thin, bottom: thin, right: thin };
    });
  });

  xlsxColumnWidths(headers, rows, leadingRows).forEach((width, i) => {
    ws.getColumn(i + 1).width = width;
  });
}

// 메모 한 장(공사 메모·품질관리 노하우·공구 메모) — "항목 | 내용" 두 칸짜리 문서(lib/memoExport.ts). 내용 칸은 줄바꿈해서 다 보이게
// 줄 높이를 글자 수로 정하고, 한 칸에 다 안 들어가는 긴 내용은 행 여러 개로 나눠 항목 칸을 세로로 합침. A4 세로 폭에 맞춰 인쇄.
export async function downloadMemoXlsx(filename: string, title: string, fields: MemoField[]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("메모", {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  ws.getColumn(1).width = 12;
  ws.getColumn(2).width = MEMO_VALUE_WIDTH + 2;
  const border = { style: "thin" as const, color: { argb: "FF94A3B8" } };
  const box = { top: border, left: border, bottom: border, right: border };

  const titleRow = ws.addRow([title]);
  titleRow.font = { bold: true, size: 14 };
  titleRow.height = 26;
  titleRow.alignment = { vertical: "middle" };
  ws.mergeCells(titleRow.number, 1, titleRow.number, 2);

  for (const [label, value] of fields) {
    const chunks = chunkForRows(value, MEMO_VALUE_WIDTH, MEMO_MAX_LINES_PER_ROW);
    const first = ws.rowCount + 1;
    chunks.forEach((chunk, i) => {
      const row = ws.addRow([i === 0 ? label : "", chunk]);
      row.height = Math.max(20, wrappedLineCount(chunk, MEMO_VALUE_WIDTH) * MEMO_LINE_HEIGHT + 5);
      const labelCell = row.getCell(1);
      labelCell.font = { bold: true, color: { argb: "FF334155" } };
      labelCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
      labelCell.alignment = { vertical: "top", horizontal: "center" };
      labelCell.border = box;
      const valueCell = row.getCell(2);
      valueCell.alignment = { vertical: "top", wrapText: true };
      valueCell.border = box;
    });
    if (chunks.length > 1) ws.mergeCells(first, 1, first + chunks.length - 1, 1);
  }

  triggerDownload(await wb.xlsx.writeBuffer(), filename);
}

export type WorkSequenceExport = {
  title: string;
  projectLabel: string;
  /** 순서표 메모(작업 지시사항·전달사항, 103 SQL) — 있으면 프로젝트 줄 아래 */
  memo?: string;
  unit: SequenceUnit;
  startLabel: string;
  rangeLabel: string;
  doneLabel: string;
  /** "예상 완료 11-07 (1일 늦음)"·"실제 완료 …" — 계획대로면 null(lib/workSequence.ts forecastSummary) */
  forecastLabel: string | null;
  /** 팀 칸·팀 색을 넣음(100 SQL 뒤 팀이 있는 순서표) */
  withTeams: boolean;
  /** 범례에 보일 팀(쓴 팀 + 팀 미정) */
  legendTeams: { name: string; color: TeamColorKey | null }[];
  steps: {
    /** 순서표 순번(팀별 보기로 일부만 담아도 원래 순번) */
    no: number;
    content: string;
    detail: string;
    duration: number;
    overlap: number;
    range: string;
    /** 예상 일정 글자(늦어진 만큼 밀린 미완료 단계만, 아니면 "") */
    forecast: string;
    /** 예상 일정 구간(순서표 시작부터) — 흐름 차트 점선 칸 */
    forecastSpan: { start: number; end: number } | null;
    done: boolean;
    done_date: string | null;
    /** 앞 작업 글자("바로 앞"·"처음부터"·"2번 뒤") */
    after: string;
    /** 진행 상태 글자("2일 지남"·"진행 중"·"같은 팀 5번과 겹침"…) */
    status: string;
    overdue: boolean;
    /** 맡은 팀(없으면 팀 미정) */
    team: { name: string; color: TeamColorKey } | null;
  }[];
  /** steps와 같은 순서의 일정 */
  schedule: ScheduledStep[];
  columns: ChartColumn[];
  /** 오늘(지금) 칸 위치(0부터) — 차트 머리글에 표시, 차트 밖이면 null */
  todayColumn: number | null;
};

const argbOf = (hex: string) => `FF${hex.replace("#", "").toUpperCase()}`;

// 공사 작업 순서표(사용자 요청 11/2 "엑셀 + 인쇄") — 1장 "작업 순서"(순서표 정보 + 단계 표), 2장 "흐름 차트"(칸 하나 = 하루 또는 한
// 시간). 화면 차트와 같게 색 = 팀(팀 미정은 남색), 모양 = 상태: 완료는 옅은 칸, 계획보다 늦음은 빨간 굵은 테두리, 앞 작업과 겹치는 칸은
// 빗금(사용자 결정 11/2 "팀별 색"). 칸은 400개까지(그 뒤는 잘림 안내).
const WORK_SEQUENCE_MAX_COLUMNS = 400;
export async function downloadWorkSequenceXlsx(filename: string, data: WorkSequenceExport) {
  const wb = new ExcelJS.Workbook();
  const border = { style: "thin" as const, color: { argb: "FF94A3B8" } };
  const box = { top: border, left: border, bottom: border, right: border };
  const unitLabel = UNIT_LABEL[data.unit];

  // 1장: 작업 순서 — 칸 목록(팀 칸은 팀이 있을 때만)
  type SheetCol = { header: string; width: number; value: (s: WorkSequenceExport["steps"][number], i: number) => string | number; center?: boolean; wrap?: boolean };
  const sheetCols: SheetCol[] = [
    { header: "순번", width: 6, value: (s) => s.no, center: true },
    { header: "작업 내용", width: 26, value: (s) => s.content, wrap: true },
    ...(data.withTeams ? [{ header: "팀", width: 12, value: (s: WorkSequenceExport["steps"][number]) => s.team?.name ?? "팀 미정", center: true }] : []),
    { header: "세부 설명·주의사항", width: 42, value: (s) => s.detail, wrap: true },
    { header: "앞 작업", width: 10, value: (s) => s.after, center: true },
    { header: `기간(${unitLabel})`, width: 10, value: (s) => s.duration, center: true },
    {
      header: `앞 작업과 겹침(${unitLabel})`,
      width: 14,
      value: (s, i) => (s.no === 1 || data.schedule[i]?.predecessor === null ? "-" : data.schedule[i]?.overlap ?? s.overlap),
      center: true,
    },
    { header: "일정", width: 24, value: (s) => s.range, center: true },
    ...(data.steps.some((s) => s.forecast)
      ? [{ header: "예상 일정", width: 22, value: (s: WorkSequenceExport["steps"][number]) => s.forecast, center: true }]
      : []),
    { header: "상태", width: 18, value: (s) => s.status, center: true, wrap: true },
    { header: "완료", width: 8, value: (s) => (s.done ? "완료" : ""), center: true },
    { header: "완료일", width: 12, value: (s) => (s.done ? s.done_date ?? "" : ""), center: true },
  ];
  const lastCol = sheetCols.length;
  const teamCol = data.withTeams ? 3 : 0;
  const statusCol = sheetCols.findIndex((c) => c.header === "상태") + 1;

  const ws = wb.addWorksheet("작업 순서", {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const titleRow = ws.addRow([data.title]);
  titleRow.font = { bold: true, size: 14 };
  titleRow.height = 24;
  ws.mergeCells(titleRow.number, 1, titleRow.number, lastCol);
  for (const [label, value] of [
    ["프로젝트", data.projectLabel],
    ...(data.memo ? [["메모", data.memo]] : []),
    ["단위", data.unit === "day" ? "일(날짜, 토·일 포함)" : "시간"],
    ["시작", data.startLabel],
    ["전체 일정", data.rangeLabel],
    ["완료", data.doneLabel],
    ...(data.forecastLabel ? [["예상", data.forecastLabel]] : []),
  ]) {
    const row = ws.addRow([label, value]);
    row.getCell(1).font = { bold: true, color: { argb: "FF334155" } };
    ws.mergeCells(row.number, 2, row.number, lastCol);
    if (label === "메모") {
      // 여러 줄 메모가 다 보이게 — 합친 칸 폭(한 줄 약 80자)으로 줄 수를 어림해 높이를 줌(엑셀은 합친 칸 높이를 저절로 안 늘림)
      row.getCell(1).alignment = { vertical: "top" };
      row.getCell(2).alignment = { wrapText: true, vertical: "top" };
      const lines = String(value)
        .split("\n")
        .reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 80)), 0);
      row.height = Math.min(409, Math.max(16, lines * 16));
    }
  }
  ws.addRow([]);
  const header = ws.addRow(sheetCols.map((c) => c.header));
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
  header.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
  header.height = 30;
  header.eachCell((cell) => (cell.border = box));
  data.steps.forEach((s, i) => {
    const row = ws.addRow(sheetCols.map((c) => c.value(s, i)));
    const lines = Math.max(wrappedLineCount(s.content, 24), wrappedLineCount(s.detail || " ", 40), wrappedLineCount(s.status || " ", 16));
    row.height = Math.max(20, Math.min(400, lines * MEMO_LINE_HEIGHT + 5));
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      const spec = sheetCols[col - 1];
      cell.border = box;
      cell.alignment = { vertical: "top", wrapText: Boolean(spec?.wrap), horizontal: spec?.center ? "center" : undefined };
    });
    if (s.overdue) row.getCell(statusCol).font = { bold: true, color: { argb: "FFDC2626" } };
    else if (/겹침/.test(s.status)) row.getCell(statusCol).font = { bold: true, color: { argb: "FFB45309" } };
    if (teamCol) {
      const color = teamColor(s.team?.color ?? null);
      row.getCell(teamCol).fill = { type: "pattern", pattern: "solid", fgColor: { argb: argbOf(tintHex(color.hex, 0.3)) } };
      row.getCell(teamCol).font = { bold: true, color: { argb: "FF0F172A" } };
    }
  });
  sheetCols.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));

  // 2장: 흐름 차트
  const chart = wb.addWorksheet("흐름 차트", {
    views: [{ state: "frozen", xSplit: 2, ySplit: 2 }],
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const cols = data.columns.slice(0, WORK_SEQUENCE_MAX_COLUMNS);
  const top = chart.addRow(["순번", "작업 내용", ...cols.map((c, i) => (i === data.todayColumn ? "오늘" : c.sub))]);
  const second = chart.addRow(["", "", ...cols.map((c) => c.label)]);
  for (const row of [top, second]) {
    row.font = { bold: true, size: 9, color: { argb: "FF334155" } };
    row.alignment = { horizontal: "center", vertical: "middle" };
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cell.border = box;
      const c = cols[col - 3];
      if (col - 3 === data.todayColumn) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFCA5A5" } };
        cell.font = { bold: true, size: 9, color: { argb: "FF7F1D1D" } };
      } else if (c?.weekend) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFE4E6" } };
    });
  }
  chart.mergeCells(1, 1, 2, 1);
  chart.mergeCells(1, 2, 2, 2);
  const fill = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
  const late = { style: "medium" as const, color: { argb: "FFD03B3B" } };
  data.steps.forEach((s, i) => {
    const sch = data.schedule[i];
    const mark = s.done ? "✓ " : s.overdue ? "! " : "";
    const teamText = data.withTeams ? `[${s.team?.name ?? "팀 미정"}] ` : "";
    const row = chart.addRow([s.no, `${mark}${teamText}${s.content} (${formatAmount(sch.end - sch.start, data.unit)})`]);
    row.height = 18;
    row.getCell(1).alignment = { horizontal: "center" };
    if (s.overdue) row.getCell(2).font = { bold: true, color: { argb: "FFB91C1C" } };
    const color = teamColor(s.team?.color ?? null);
    const barArgb = argbOf(s.done ? tintHex(color.hex, 0.25) : color.hex);
    const firstCol = Math.max(0, Math.floor(sch.start));
    const lastBarCol = Math.min(cols.length - 1, Math.ceil(sch.end) - 1);
    for (let c = 0; c < cols.length; c++) {
      const cell = row.getCell(c + 3);
      cell.border = box;
      // 칸 [c, c+1)이 단계 [start, end)와 겹치면 팀 색 — 앞 작업과 겹치는 부분 [start, start+overlap)은 빗금
      if (c + 1 <= sch.start || c >= sch.end) {
        // 계획 밖인데 예상(늦어진 만큼 밀림) 안이면 옅은 칸 + 점선 테두리
        const f = s.forecastSpan;
        if (f && c + 1 > f.start && c < f.end) {
          const dash = { style: "dashed" as const, color: { argb: argbOf(color.hex) } };
          cell.fill = fill(argbOf(tintHex(color.hex, 0.15)));
          cell.border = { top: dash, bottom: dash, left: border, right: c + 1 >= f.end ? dash : border };
        } else if (cols[c].weekend) cell.fill = fill("FFFFF1F2");
        continue;
      }
      const inOverlap = sch.overlap > 0 && c < sch.start + sch.overlap;
      cell.fill = inOverlap
        ? { type: "pattern", pattern: "darkUp", fgColor: { argb: s.done ? "FF94A3B8" : "FFFFFFFF" }, bgColor: { argb: barArgb } }
        : fill(barArgb);
      if (s.overdue) {
        cell.border = {
          top: late,
          bottom: late,
          left: c === firstCol ? late : border,
          right: c === lastBarCol ? late : border,
        };
      }
    }
  });
  if (data.columns.length > cols.length) {
    chart.addRow([]);
    chart.addRow(["", `칸이 ${data.columns.length}개라 앞 ${cols.length}칸만 그렸습니다.`]);
  }
  chart.addRow([]);
  chart.addRow([
    "",
    `칸 하나 = ${data.unit === "day" ? "하루" : "한 시간"} · 칸 색 = ${data.withTeams ? "팀(팀 미정은 남색)" : "작업"} · 옅은 칸·✓ = 완료 · 빨간 굵은 테두리·! = 계획보다 늦음 · 빗금 = 앞 작업과 겹침${
      data.steps.some((s) => s.forecastSpan) ? " · 점선 칸 = 예상(늦어진 만큼 밀림)" : ""
    }`,
  ]);
  if (data.withTeams && data.legendTeams.length > 0) {
    for (const t of data.legendTeams) {
      const color = teamColor(t.color);
      const row = chart.addRow(["", t.name]);
      row.getCell(2).fill = fill(argbOf(color.hex));
      row.getCell(2).font = { bold: true, color: { argb: argbOf(color.ink) } };
    }
  }
  chart.getColumn(1).width = 6;
  chart.getColumn(2).width = 34;
  for (let c = 0; c < cols.length; c++) chart.getColumn(c + 3).width = data.unit === "day" ? 6 : 4;

  triggerDownload(await wb.xlsx.writeBuffer(), filename);
}

export async function downloadToolChecklistXlsx(
  filename: string,
  title: string,
  metaLine: string,
  groups: { label: string; items: { tool_name: string; quantity: string }[] }[],
  memo?: string | null
) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("공구명세서");
  const border = { style: "thin" as const, color: { argb: "FF64748B" } };

  const titleRow = ws.addRow([title]);
  titleRow.font = { bold: true, size: 14 };
  ws.mergeCells(titleRow.number, 1, titleRow.number, 2);

  const metaRow = ws.addRow([metaLine]);
  metaRow.font = { color: { argb: "FF64748B" } };
  ws.mergeCells(metaRow.number, 1, metaRow.number, 2);

  const nonEmptyGroups = groups.filter((g) => g.items.length > 0);
  nonEmptyGroups.forEach((g) => {
    ws.addRow([]);

    const labelRow = ws.addRow([g.label]);
    labelRow.font = { bold: true, size: 11, color: { argb: "FF334155" } };

    const headerRow = ws.addRow(["품목", "수량"]);
    headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
    headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
    headerRow.alignment = { vertical: "middle", horizontal: "center" };
    headerRow.eachCell((cell) => {
      cell.border = { top: border, left: border, bottom: border, right: border };
    });

    for (const item of g.items) {
      const filled = item.quantity.trim() !== "";
      const row = ws.addRow([item.tool_name, filled ? item.quantity : "-"]);
      row.eachCell((cell, colNumber) => {
        cell.border = { top: border, left: border, bottom: border, right: border };
        if (colNumber === 2) {
          cell.alignment = { horizontal: "center" };
          if (!filled) cell.font = { color: { argb: "FF94A3B8" } };
        }
      });
    }
  });

  if (memo && memo.trim() !== "") {
    ws.addRow([]);
    const memoLabelRow = ws.addRow(["메모"]);
    memoLabelRow.font = { bold: true, size: 11, color: { argb: "FF334155" } };
    for (const line of memo.split("\n")) {
      ws.addRow([line]);
    }
  }

  ws.getColumn(1).width = 26;
  ws.getColumn(2).width = 14;

  triggerDownload(await wb.xlsx.writeBuffer(), filename);
}

// 원청(기아 오토랜드 화성)의 "반입/반출 확인증(부품,공구,기타)" — 12/5 사용자가 준 스캔과 같은 새 양식(화면·인쇄 SVG와 같은 값).
// 칸 격자·선·글자·로고 자리는 lib/hwaseongPermit.ts의 hwaseongXlsxSpec으로만 — 여기서는 엑셀에 옮겨 쓰기만 함.
// 앱이 채우는 칸은 품명·반입수량만, 나머지는 빈칸(합쳐 둔 칸이라 엑셀에서 바로 적을 수 있음). 인쇄는 A4 세로 실제 크기(34줄 넘으면 한 장에 맞춰 줄임).
/** 엑셀 열 너비 1 = 기본 글꼴(Calibri 11)의 숫자 폭 7px(96dpi) — mm를 그대로 옮기려고 */
const XLSX_PX_PER_WIDTH = 7;
const PX_PER_MM = 96 / 25.4;
const EMU_PER_MM = 36000;

export function buildAccessPassWorkbook(items: HwItem[], logos: Partial<Record<string, ArrayBuffer>> = {}) {
  const spec = hwaseongXlsxSpec(items);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("반입반출확인증", { views: [{ showGridLines: false }] });
  const FONT = "맑은 고딕";
  spec.colMm.forEach((mm, i) => {
    ws.getColumn(i + 1).width = (mm * PX_PER_MM) / XLSX_PX_PER_WIDTH;
  });
  spec.rowMm.forEach((mm, i) => {
    ws.getRow(i + 1).height = (mm * 72) / 25.4;
  });
  for (const c of spec.cells) {
    if (c.toCol || c.toRow) ws.mergeCells(c.row, c.col, c.toRow ?? c.row, c.toCol ?? c.col);
    const cell = ws.getCell(c.row, c.col);
    if (c.text) cell.value = c.text;
    cell.font = { name: FONT, size: c.size, ...(c.bold ? { bold: true } : {}) };
    cell.alignment = { horizontal: c.align, vertical: c.valign, ...(c.shrink ? { shrinkToFit: true } : {}) };
  }
  // 선 — 합친 칸은 엑셀이 칸 모양을 같이 써서 테두리가 합쳐짐(바깥 둘레만 보임). 같은 칸 같은 쪽에 굵기가 둘이면 굵은 쪽.
  for (const e of spec.edges) {
    const cell = ws.getCell(e.row, e.col);
    if (e.style === "thin" && cell.border?.[e.side]?.style === "medium") continue;
    cell.border = { ...cell.border, [e.side]: { style: e.style, color: { argb: "FF000000" } } };
  }
  for (const img of spec.images) {
    const buffer = logos[img.href];
    if (!buffer) continue; // 로고를 못 불러와도 양식은 그대로
    const imageId = wb.addImage({ buffer, extension: "png" });
    ws.addImage(imageId, {
      // 칸 + mm 거리(EMU)로 — 분수 칸(col: 3.5)은 ExcelJS가 칸 너비를 엉뚱하게 셈
      tl: {
        nativeCol: img.col,
        nativeColOff: Math.round(img.offXMm * EMU_PER_MM),
        nativeRow: img.row,
        nativeRowOff: Math.round(img.offYMm * EMU_PER_MM),
      } as unknown as { col: number; row: number },
      ext: { width: img.wMm * PX_PER_MM, height: img.hMm * PX_PER_MM },
    });
  }
  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: "portrait",
    // 34줄이면 실제 크기(스캔과 같은 자리), 품목이 많아 줄이 늘면 한 장에 맞춰 줄임 — 크게 늘리지는 않음
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 1,
    horizontalCentered: true,
    // 위 14.5mm — 스캔에서 양식 맨 위(KIA 로고)가 종이 위 끝에서 떨어진 거리
    margins: { left: 0.39, right: 0.39, top: 0.57, bottom: 0.39, header: 0, footer: 0 },
    printArea: `A1:${ws.getColumn(spec.colMm.length).letter}${spec.rowMm.length}`,
  };
  return wb;
}

export async function downloadAccessPassFormXlsx(filename: string, items: HwItem[]) {
  const logos: Record<string, ArrayBuffer> = {};
  await Promise.all(
    [HW_KIA_LOGO, HW_DOING_LOGO].map(async (href) => {
      try {
        const res = await fetch(href);
        if (res.ok) logos[href] = await res.arrayBuffer();
      } catch {
        // 로고를 못 불러와도 나머지 양식은 그대로 받게 둠
      }
    })
  );
  triggerDownload(await buildAccessPassWorkbook(items, logos).xlsx.writeBuffer(), filename);
}

export async function downloadAccessListXlsx(
  filename: string,
  info: { companyName: string; accessPeriod: string; supervisorName: string },
  members: { name: string; birthDate: string; phone: string; nationality: string; note: string }[]
) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("출입명단");
  const FONT = "맑은 고딕";

  ws.pageSetup = {
    paperSize: 9, // A4
    orientation: "portrait",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0, // 세로는 제한 없이 여러 페이지로 자연스럽게 넘어가게 둠(사람 수만큼 행이 늘어나므로).
    horizontalCentered: true,
    margins: { left: 0.35, right: 0.35, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3 },
    // 페이지가 넘어가도 매 페이지 상단에 제목~헤더(1~4행)가 그대로 반복되게(인쇄 제목).
    printTitlesRow: "1:4",
  };
  // 바닥글: 안내문 두 줄(가운데) + 페이지 번호(오른쪽). Excel 바닥글의 줄바꿈은 _x000A_로 표기.
  ws.headerFooter.oddFooter =
    "&C&12인원수 대로 신분증 제출 요망_x000A_(명단 제출 → 선 출입 후 명단으로 출입보안승인 / 출입보안 미등록시  공사 진행 불가&R&12&P / &N";

  const titleRow = ws.addRow([
    { richText: [
      { font: { name: FONT, size: 14 }, text: "공사자 출입자 명부" },
      { font: { name: FONT, size: 12 }, text: " sjc0143@gmail.com" },
    ] },
  ]);
  titleRow.height = 30.75;
  titleRow.alignment = { horizontal: "center", vertical: "middle" };
  ws.mergeCells(1, 1, 1, 6);

  const row2 = ws.addRow(["업체명:", info.companyName, "", "출입일자:", info.accessPeriod, ""]);
  row2.height = 30.75;
  ws.mergeCells(2, 5, 2, 6);
  [1, 2, 4, 5].forEach((c) => {
    row2.getCell(c).font = { name: FONT, size: 12 };
    row2.getCell(c).alignment = { horizontal: c === 1 || c === 4 ? "right" : "center", vertical: "middle" };
  });

  const row3 = ws.addRow(["감독자:", info.supervisorName, "", "인원수:", members.length, ""]);
  row3.height = 39.0;
  ws.mergeCells(3, 5, 3, 6);
  [1, 2, 4, 5].forEach((c) => {
    row3.getCell(c).font = { name: FONT, size: 12 };
    row3.getCell(c).alignment = { horizontal: c === 1 || c === 4 ? "right" : "center", vertical: "middle" };
  });

  const headerRow = ws.addRow(["구분", "성 명", "생년월일", "연락처", "국적", "비고"]);
  headerRow.height = 26.25;
  headerRow.eachCell((cell) => {
    cell.font = { name: FONT, size: 12 };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = { bottom: { style: "thin" } };
  });

  // 사람 수만큼만 행을 만듦(예: 4명이면 번호 1~4까지만) — 예전처럼 21행까지 빈 줄로 채우지 않음.
  members.forEach((m, i) => {
    const row = ws.addRow([i + 1, m.name, m.birthDate, m.phone, m.nationality, m.note]);
    row.height = 26.25;
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { name: FONT, size: 12 };
      cell.alignment = { horizontal: "center", vertical: "middle" };
      cell.border = { bottom: { style: "thin" } };
    });
  });

  ws.getColumn(1).width = 9;
  ws.getColumn(2).width = 14.375;
  ws.getColumn(3).width = 12;
  ws.getColumn(4).width = 18.375;
  ws.getColumn(5).width = 15.75;
  ws.getColumn(6).width = 20;

  triggerDownload(await wb.xlsx.writeBuffer(), filename);
}

export async function downloadWorkLogCalendarXlsx(
  filename: string,
  year: number,
  month: number,
  weeks: MonthCell[][],
  logsByDate: Map<string, { title: string; color: string | null; site_id: string | null }[]>,
  sites: { id: string; name: string; color: string | null }[] = []
) {
  const siteById = new Map(sites.map((s) => [s.id, s]));
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(`${year}-${String(month).padStart(2, "0")}`);

  const titleRow = ws.addRow([`${year}년 ${month}월 작업일지`]);
  titleRow.font = { bold: true, size: 16 };
  ws.mergeCells(titleRow.number, 1, titleRow.number, 7);
  ws.addRow([]);

  const headerRow = ws.addRow(WEEKDAY_LABELS);
  headerRow.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
    cell.alignment = { horizontal: "center" };
  });

  for (const week of weeks) {
    const dayRow = ws.addRow(week.map((c) => c.day));
    dayRow.eachCell((cell, colNumber) => {
      const c = week[colNumber - 1];
      cell.font = { bold: true, color: { argb: c.inMonth ? "FF1E293B" : "FF94A3B8" } };
      cell.alignment = { horizontal: "right" };
    });

    for (let i = 0; i < 5; i++) {
      const entryRow = ws.addRow(
        week.map((c) => {
          const entry = logsByDate.get(c.dateKey)?.[i];
          if (!entry) return "";
          // 여러 줄 내용은 달력 칸에선 한 줄(" / "로 이음 — 화면 달력과 같게)
          return workTitleOneLine(entry.title) || (entry.site_id ? siteById.get(entry.site_id)?.name : "") || "";
        })
      );
      entryRow.eachCell((cell, colNumber) => {
        const entry = logsByDate.get(week[colNumber - 1].dateKey)?.[i];
        const argb = entry
          ? entry.site_id
            ? siteColorExcelArgb(entry.site_id, siteById.get(entry.site_id)?.color)
            : workLogColorExcelArgb(entry.color)
          : null;
        if (argb) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb } };
      });
    }
  }

  const thin = { style: "thin" as const, color: { argb: "FFCBD5E1" } };
  ws.eachRow((row) => {
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = { top: thin, left: thin, bottom: thin, right: thin };
    });
  });

  ws.columns.forEach((col) => {
    col.width = 20;
  });

  triggerDownload(await wb.xlsx.writeBuffer(), filename);
}

type UsageStatementExportItem =
  | {
      kind: "entry";
      use_date: string;
      siteName: string;
      name: string;
      monthlyCount: number;
      residentId: string;
      phone: string;
      /** 체류자격(showVisa일 때만 칸이 생김) */
      visa?: string;
      dailyWage: number | null;
      note: string;
    }
  | { kind: "subtotal"; label: string; amount: number }
  | { kind: "gap" };

// 세무사 제출용 일용직 사용내역서 — 화면과 같은 근로자별 연속일 소계/빈 줄 구조를 그대로 재현하고,
// 월 누적 사용일수가 한도를 넘긴 칸은 빨간 글씨로 표시한다.
export async function downloadDailyWorkerUsageStatementXlsx(
  filename: string,
  periodLabel: string,
  totalPaid: number,
  items: UsageStatementExportItem[],
  monthlyDayLimit: number,
  showVisa = false
) {
  const wb = new ExcelJS.Workbook();
  // 엑셀에서 바로 인쇄해도 A4 세로 한 폭(체류자격 칸이 들어가 9칸 — 12/29 상세 점검, 예전엔 인쇄 설정이 없어 오른쪽 칸이 둘째 장으로)
  const ws = wb.addWorksheet("일용직 사용내역서", {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  // 체류자격 칸(119 SQL 뒤, 12/29) — 전화번호 바로 뒤에 한 칸. 끼우면 일급·비고 칸 번호가 하나씩 밀림.
  const lastCol = showVisa ? 9 : 8;
  const withVisa = <T,>(before: T[], visa: T, after: T[]): T[] => (showVisa ? [...before, visa, ...after] : [...before, ...after]);

  const titleRow = ws.addRow([`일용직 사용내역서 — ${periodLabel}`]);
  titleRow.font = { bold: true, size: 14 };
  ws.mergeCells(titleRow.number, 1, titleRow.number, lastCol);

  const totalRow = ws.addRow([`${periodLabel} 지급액 ${new Intl.NumberFormat("ko-KR").format(totalPaid)}원`]);
  totalRow.font = { bold: true, color: { argb: "FF1E293B" } };
  ws.mergeCells(totalRow.number, 1, totalRow.number, lastCol);

  const headerRow = ws.addRow(withVisa(["사용일자", "현장", "이름", "누적일수", "주민번호", "전화번호"], "체류자격", ["일급", "비고"]));
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
  headerRow.alignment = { horizontal: "center", vertical: "middle" };
  const headerRowNumber = headerRow.number;

  for (const item of items) {
    if (item.kind === "gap") {
      ws.addRow([]);
      continue;
    }
    if (item.kind === "subtotal") {
      const row = ws.addRow(withVisa<string | number>(["", item.label, "", "", "", ""], "", [item.amount, ""]));
      row.font = { bold: true };
      row.eachCell({ includeEmpty: true }, (cell) => {
        cell.alignment = { horizontal: "center" };
      });
      continue;
    }
    const row = ws.addRow(
      withVisa<string | number>(
        [item.use_date, item.siteName, item.name, `${item.monthlyCount}일째`, item.residentId, item.phone],
        item.visa ?? "-",
        [item.dailyWage ?? "", item.note]
      )
    );
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.alignment = { horizontal: "center" };
    });
    if (item.monthlyCount > monthlyDayLimit) {
      row.getCell(4).font = { bold: true, color: { argb: "FFDC2626" } };
    }
  }

  const thin = { style: "thin" as const, color: { argb: "FFCBD5E1" } };
  ws.eachRow((row, rowNumber) => {
    if (rowNumber < headerRowNumber) return;
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = { top: thin, left: thin, bottom: thin, right: thin };
    });
  });

  ws.getColumn(1).width = 12;
  ws.getColumn(2).width = 14;
  ws.getColumn(3).width = 12;
  ws.getColumn(4).width = 10;
  ws.getColumn(5).width = 16;
  ws.getColumn(6).width = 16;
  if (showVisa) {
    ws.getColumn(7).width = 16;
    ws.getColumn(8).width = 12;
    ws.getColumn(9).width = 20;
  } else {
    ws.getColumn(7).width = 12;
    ws.getColumn(8).width = 20;
  }

  triggerDownload(await wb.xlsx.writeBuffer(), filename);
}

export type UsageByWorkerExportBlock = {
  name: string;
  residentId: string;
  phone: string;
  /** 체류자격(showVisa일 때만 머리 줄에) */
  visa: string;
  rows: { use_date: string; monthlyCount: number; siteName: string; dailyWage: number | null; note: string }[];
  days: number;
  amount: number;
};

// 세무사 제출용 사용내역서 — 근로자별(12/30 사용자 요청, 화면 `DailyWorkerUsageByWorkerTable`과 같은 모양): 사람마다 머리 줄(이름·주민번호·전화·
// 체류자격 한 번) → 날짜 빠른 날부터 줄(번호·사용일자·일차·현장·일급·비고) → 소계, 맨 아래 전체 합계. 엑셀에서 바로 인쇄해도 A4 세로 한 폭.
export function buildUsageByWorkerWorkbook(
  periodLabel: string,
  blocks: UsageByWorkerExportBlock[],
  monthlyDayLimit: number,
  showVisa = false
) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("근로자별 사용내역서", {
    pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  });
  const lastCol = 6;
  const won = (n: number) => new Intl.NumberFormat("ko-KR").format(n);
  const total = {
    workers: blocks.length,
    days: blocks.reduce((s, b) => s + b.days, 0),
    amount: blocks.reduce((s, b) => s + b.amount, 0),
  };

  const titleRow = ws.addRow([`일용직 사용내역서(근로자별) — ${periodLabel}`]);
  titleRow.font = { bold: true, size: 14 };
  ws.mergeCells(titleRow.number, 1, titleRow.number, lastCol);
  const totalRow = ws.addRow([`${periodLabel} 지급액 ${won(total.amount)}원 (${total.workers}명 · ${total.days}일)`]);
  totalRow.font = { bold: true, color: { argb: "FF1E293B" } };
  ws.mergeCells(totalRow.number, 1, totalRow.number, lastCol);

  const headerRow = ws.addRow(["번호", "사용일자", "일차", "현장", "일급", "비고"]);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
  headerRow.alignment = { horizontal: "center", vertical: "middle" };
  const headerRowNumber = headerRow.number;
  const gapRows = new Set<number>();

  blocks.forEach((block, bi) => {
    if (bi > 0) gapRows.add(ws.addRow([]).number);
    const info = [block.name, `주민번호 ${block.residentId}`, `전화 ${block.phone}`];
    if (showVisa) info.push(`체류자격 ${block.visa}`);
    const person = ws.addRow([info.join("    ")]);
    ws.mergeCells(person.number, 1, person.number, lastCol);
    person.font = { bold: true };
    person.getCell(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
    block.rows.forEach((r, i) => {
      const row = ws.addRow([i + 1, r.use_date, `${r.monthlyCount}일째`, r.siteName, r.dailyWage ?? "", r.note]);
      row.eachCell({ includeEmpty: true }, (cell) => {
        cell.alignment = { horizontal: "center" };
      });
      row.getCell(5).alignment = { horizontal: "right" };
      row.getCell(5).numFmt = "#,##0";
      if (r.monthlyCount > monthlyDayLimit) row.getCell(3).font = { bold: true, color: { argb: "FFDC2626" } };
    });
    const sub = ws.addRow([`${block.name} 소계 (${block.days}일)`, "", "", "", block.amount, ""]);
    ws.mergeCells(sub.number, 1, sub.number, 4);
    sub.font = { bold: true };
    sub.getCell(5).numFmt = "#,##0";
    sub.getCell(5).alignment = { horizontal: "right" };
  });

  if (blocks.length > 0) {
    const foot = ws.addRow([`전체 합계 (${total.workers}명 · ${total.days}일)`, "", "", "", total.amount, ""]);
    ws.mergeCells(foot.number, 1, foot.number, 4);
    foot.font = { bold: true };
    foot.getCell(1).alignment = { horizontal: "center" };
    foot.getCell(5).numFmt = "#,##0";
    foot.getCell(5).alignment = { horizontal: "right" };
  }

  const thin = { style: "thin" as const, color: { argb: "FFCBD5E1" } };
  ws.eachRow((row, rowNumber) => {
    if (rowNumber < headerRowNumber || gapRows.has(rowNumber)) return;
    for (let c = 1; c <= lastCol; c++) row.getCell(c).border = { top: thin, left: thin, bottom: thin, right: thin };
  });
  [7, 12, 9, 22, 13, 20].forEach((w, i) => (ws.getColumn(i + 1).width = w));
  return wb;
}

export async function downloadUsageByWorkerXlsx(
  filename: string,
  periodLabel: string,
  blocks: UsageByWorkerExportBlock[],
  monthlyDayLimit: number,
  showVisa = false
) {
  const wb = buildUsageByWorkerWorkbook(periodLabel, blocks, monthlyDayLimit, showVisa);
  triggerDownload(await wb.xlsx.writeBuffer(), filename);
}

export type QuoteTemplateData = {
  title: string;
  clientName: string;
  validUntil: string;
  memo: string;
  items: QuoteItemInput[];
};

// 견적서 엑셀 양식(lib/quoteExcel.ts — 올릴 때 같은 파일이 읽음): 위에 제목·거래처·유효기한·메모(라벨 | 값), 아래 품목 표. 적는 칸은
// 연한 노랑, 금액은 "수량 × 단가" 수식(직접 적으면 그 금액), 맨 아래 합계 줄(올릴 때 건너뜀). 빈 줄을 넉넉히 둠.
export function buildQuoteTemplateWorkbook(data: QuoteTemplateData) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("견적서 양식", { views: [{ state: "frozen", ySplit: 9 }] });
  const thin = { style: "thin" as const, color: { argb: "FFCBD5E1" } };
  const box = { top: thin, left: thin, bottom: thin, right: thin };
  const inputFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFFEF9C3" } };
  const lastCol = QUOTE_TEMPLATE_COLUMNS.length;
  QUOTE_TEMPLATE_COLUMNS.forEach((c, i) => (ws.getColumn(i + 1).width = c.width));

  ws.getCell(1, 1).value = "견적서 작성 양식";
  ws.getCell(1, 1).font = { bold: true, size: 14 };
  const { rows, droppedGroupMembers } = quoteTemplateItems(data.items);
  const guide =
    "노란 칸에 적고 저장한 뒤, 앱 견적서 작성 화면의 \"엑셀 올리기\"로 올리면 칸이 채워집니다(저장은 앱 화면의 등록·수정 저장 단추로). " +
    "유효기한은 2026-12-31처럼, 금액을 비우면 수량 × 단가, fee%는 앱 화면에서만 쓰고 인쇄되지 않습니다. 줄은 더 넣어도 되고 머리글(품명·수량·단가·금액)은 지우지 마세요." +
    (droppedGroupMembers > 0 ? ` 묶음은 대표 줄만 담겼습니다(묶인 원본 ${droppedGroupMembers}줄은 빠짐).` : "");
  ws.mergeCells(2, 1, 2, lastCol);
  ws.getCell(2, 1).value = guide;
  ws.getCell(2, 1).font = { size: 9, color: { argb: "FF64748B" } };
  ws.getCell(2, 1).alignment = { wrapText: true, vertical: "top" };
  ws.getRow(2).height = 42;

  const info: [string, string][] = [
    ["제목", data.title],
    ["거래처", data.clientName],
    ["유효기한", data.validUntil],
    ["메모", data.memo],
  ];
  info.forEach(([label, value], i) => {
    const r = 4 + i;
    ws.getCell(r, 1).value = label;
    ws.getCell(r, 1).font = { bold: true };
    ws.mergeCells(r, 2, r, label === "메모" ? lastCol : 4);
    const cell = ws.getCell(r, 2);
    cell.value = value || null;
    cell.fill = inputFill;
    cell.border = box;
    cell.alignment = { wrapText: label === "메모", vertical: "middle" };
  });

  const headerRowNo = 9;
  const header = ws.getRow(headerRowNo);
  QUOTE_TEMPLATE_COLUMNS.forEach((c, i) => {
    const cell = header.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.border = box;
  });
  header.height = 20;

  const col = (field: string) => QUOTE_TEMPLATE_COLUMNS.findIndex((c) => c.field === field) + 1;
  const letter = (n: number) => ws.getColumn(n).letter;
  const qtyL = letter(col("quantity"));
  const priceL = letter(col("unit_price"));
  const amountL = letter(col("amount"));
  const lineCount = Math.max(rows.length + 10, 30);
  const first = headerRowNo + 1;
  for (let k = 0; k < lineCount; k++) {
    const r = first + k;
    const it = rows[k];
    const formula = `IF(AND(ISNUMBER(${qtyL}${r}),ISNUMBER(${priceL}${r})),${qtyL}${r}*${priceL}${r},"")`;
    QUOTE_TEMPLATE_COLUMNS.forEach((c, i) => {
      const cell = ws.getCell(r, i + 1);
      cell.border = box;
      if (c.field === "no") {
        cell.value = k + 1;
        cell.alignment = { horizontal: "center" };
        return;
      }
      cell.fill = inputFill;
      if (c.field === "amount") {
        cell.numFmt = "#,##0";
        if (!it) cell.value = { formula } as ExcelJS.CellFormulaValue;
        else if (isQtyTimesPrice(it)) cell.value = { formula, result: it.amount } as ExcelJS.CellFormulaValue;
        else cell.value = it.amount;
        return;
      }
      if (c.field === "unit_price") cell.numFmt = "#,##0";
      if (!it) return;
      const v = it[c.field as keyof QuoteItemInput];
      if (c.field === "handling_fee_pct") cell.value = it.handling_fee_pct ? it.handling_fee_pct : null;
      else cell.value = v === "" || v == null ? null : (v as string | number);
    });
  }
  const totalRow = first + lineCount;
  ws.getCell(totalRow, col("unit_price")).value = "합계";
  ws.getCell(totalRow, col("unit_price")).font = { bold: true };
  ws.getCell(totalRow, col("unit_price")).alignment = { horizontal: "center" };
  const totalCell = ws.getCell(totalRow, col("amount"));
  totalCell.value = {
    formula: `SUM(${amountL}${first}:${amountL}${totalRow - 1})`,
    result: rows.reduce((s, it) => s + (it.amount || 0), 0),
  } as ExcelJS.CellFormulaValue;
  totalCell.numFmt = "#,##0";
  totalCell.font = { bold: true };
  ws.getCell(totalRow + 1, 1).value = "합계는 fee% 반영 전 금액입니다(견적서 합계는 앱 화면의 확정금액).";
  ws.getCell(totalRow + 1, 1).font = { size: 9, color: { argb: "FF94A3B8" } };

  ws.pageSetup = { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return wb;
}

export async function downloadQuoteTemplateXlsx(filename: string, data: QuoteTemplateData) {
  triggerDownload(await buildQuoteTemplateWorkbook(data).xlsx.writeBuffer(), filename);
}
