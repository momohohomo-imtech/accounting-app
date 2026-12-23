// 견적서 엑셀 양식 받기·올리기(12/23 사용자 요청 "견적서 양식을 받아서 엑셀로 작업 후 올릴 수 있게", DB 변경 없음).
// 견적서 작성·수정 화면의 "엑셀 양식 받기"는 지금 화면 내용(제목·거래처·유효기한·메모·품목)을 담은 양식을 내려받고, "엑셀 올리기"는
// 그 양식(또는 견적서 "엑셀 다운로드" 파일)을 이 브라우저에서 읽어 화면 칸을 채움 — 저장은 화면의 등록·수정 저장 단추로(파일은
// 서버로 안 보냄). 칸 찾기·숫자·날짜 읽기는 이 파일로만.
import type { QuoteItemInput } from "@/lib/actions/quotes";
import { isVisibleQuoteItem } from "@/lib/quoteCalc";
import type ExcelJS from "exceljs";

/** 엑셀 칸 하나를 읽은 값 — 글자·숫자, 빈칸·결과 없는 수식은 null. */
export type QuoteCell = string | number | null;

/** exceljs 칸 값(글자·숫자·날짜·수식·서식 글자)을 QuoteCell로. 날짜는 "YYYY-MM-DD". */
export function quoteCellValue(v: unknown): QuoteCell {
  if (v == null) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (v instanceof Date) return utcYmd(v);
  if (typeof v === "object") {
    const o = v as { text?: unknown; result?: unknown; richText?: { text: string }[]; formula?: unknown; error?: unknown };
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join("");
    if ("formula" in o || "sharedFormula" in o) {
      if (o.result == null || (typeof o.result === "object" && !(o.result instanceof Date))) return null;
      return quoteCellValue(o.result);
    }
    if (typeof o.text === "string") return o.text;
    if (o.result != null) return quoteCellValue(o.result);
  }
  return null;
}

function utcYmd(d: Date): string {
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

const text = (c: QuoteCell) => (c == null ? "" : String(c).trim());
const squash = (s: string) => s.replace(/\s+/g, "").toLowerCase();

/** 엑셀 장 → 칸 값 2차원 배열(0부터, 합친 칸은 왼쪽 위 칸에만 값). */
export function quoteSheetTable(sheet: ExcelJS.Worksheet): QuoteCell[][] {
  const table: QuoteCell[][] = [];
  sheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    const cells: QuoteCell[] = [];
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cells[colNumber - 1] = cell.isMerged && cell.master !== cell ? null : quoteCellValue(cell.value);
    });
    table[rowNumber - 1] = Array.from(cells, (c) => c ?? null);
  });
  return Array.from(table, (r) => r ?? []);
}

/** 숫자 칸 읽기 — "1,234,000원"·"₩1,200"·" 3 "도. 빈칸은 null, 숫자가 아니면 NaN. */
export function quoteNumber(c: QuoteCell): number | null {
  if (c == null) return null;
  if (typeof c === "number") return c;
  const s = c.replace(/[,\s원₩]/g, "");
  if (s === "" || s === "-") return null;
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

/** 날짜 칸 읽기 — "2026-12-31"·"2026.12.31"·"2026/12/31"·"2026년 12월 31일". 못 읽으면 null. */
export function quoteDate(c: QuoteCell): string | null {
  const s = text(c);
  if (!s) return null;
  const m = s.match(/^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?\.?$/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return utcYmd(date);
}

type ItemField = "item_name" | "spec" | "unit" | "quantity" | "unit_price" | "amount" | "handling_fee_pct" | "note";

/** 양식의 품목 칸(순서·머리글). 올릴 때는 머리글 이름으로 찾으니 칸 순서를 바꾸거나 칸을 지워도 됨(품명은 있어야). */
export const QUOTE_TEMPLATE_COLUMNS: { field: ItemField | "no"; header: string; width: number }[] = [
  { field: "no", header: "No", width: 5 },
  { field: "item_name", header: "품명", width: 28 },
  { field: "spec", header: "규격", width: 16 },
  { field: "unit", header: "단위", width: 7 },
  { field: "quantity", header: "수량", width: 8 },
  { field: "unit_price", header: "단가", width: 14 },
  { field: "amount", header: "금액", width: 16 },
  { field: "handling_fee_pct", header: "fee%(내부용)", width: 11 },
  { field: "note", header: "비고", width: 24 },
];

function headerField(cell: QuoteCell): ItemField | null {
  const h = squash(text(cell)).replace(/[*:：]/g, "");
  if (!h) return null;
  if (h.includes("fee") || h.includes("핸들링")) return "handling_fee_pct";
  if (["품명", "품목", "품목명", "항목", "내역"].includes(h)) return "item_name";
  if (h === "규격" || h === "사양") return "spec";
  if (h === "단위") return "unit";
  if (h === "수량") return "quantity";
  if (h === "단가") return "unit_price";
  if (h === "금액" || h === "공급가액") return "amount";
  if (h === "비고") return "note";
  return null;
}

type InfoField = "title" | "client" | "valid_until" | "memo";

function infoField(label: string): InfoField | null {
  const l = squash(label).replace(/[*]/g, "");
  if (l === "제목" || l === "공사명" || l === "견적명") return "title";
  if (l === "거래처" || l === "수신" || l === "고객사") return "client";
  if (l === "유효기한") return "valid_until";
  if (l === "메모") return "memo";
  return null;
}

const TOTAL_WORDS = new Set(["합계", "소계", "총계", "합계금액", "총합계"]);

export type QuoteSheetResult =
  | {
      ok: true;
      info: { title?: string; client?: string; valid_until?: string; memo?: string };
      items: QuoteItemInput[];
      /** 숫자·날짜를 못 읽어 비운 칸 — "12행 수량" 같은 글자. */
      warnings: string[];
    }
  | { ok: false; error: string };

/** 엑셀 첫 장(칸 값 2차원 배열, 0부터)을 견적서 칸·품목으로. */
export function parseQuoteSheet(table: QuoteCell[][]): QuoteSheetResult {
  let headerRow = -1;
  let cols: Partial<Record<ItemField, number>> = {};
  for (let r = 0; r < table.length && headerRow < 0; r++) {
    const found: Partial<Record<ItemField, number>> = {};
    (table[r] ?? []).forEach((cell, c) => {
      const f = headerField(cell);
      if (f && found[f] == null) found[f] = c;
    });
    if (found.item_name != null && (found.amount != null || found.unit_price != null || found.quantity != null)) {
      headerRow = r;
      cols = found;
    }
  }
  if (headerRow < 0) {
    return { ok: false, error: "품목 머리글(품명·수량·단가·금액)을 찾지 못했습니다 — '엑셀 양식 받기'로 받은 양식에 적어 올려 주세요." };
  }

  const warnings: string[] = [];
  const info: { title?: string; client?: string; valid_until?: string; memo?: string } = {};
  for (let r = 0; r < headerRow; r++) {
    const row = table[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      const s = text(row[c]);
      if (!s) continue;
      // "공사명: ○○"처럼 한 칸에 적은 것(견적서 엑셀 다운로드 모양)
      const inline = s.match(/^([^:：]{1,6})\s*[:：]\s*(.*)$/);
      let field = inline ? infoField(inline[1]) : null;
      let value = inline ? inline[2].trim() : "";
      if (!field) field = infoField(s);
      if (!field) continue;
      // "거래처" | 값, "거래처:" | 값 — 오른쪽 첫 글자 칸
      if (!value) {
        for (let k = c + 1; k < row.length; k++) {
          const v = text(row[k]);
          if (v) {
            value = v;
            break;
          }
        }
      }
      if (!value || value === "-" || info[field] != null) continue;
      if (field === "valid_until") {
        const d = quoteDate(value);
        if (d) info.valid_until = d;
        else warnings.push(`유효기한("${value}")`);
      } else {
        info[field] = value;
      }
    }
  }

  const items: QuoteItemInput[] = [];
  for (let r = headerRow + 1; r < table.length; r++) {
    const row = table[r] ?? [];
    if (row.some((c) => TOTAL_WORDS.has(squash(text(c))))) continue;
    const get = (f: ItemField) => (cols[f] != null ? row[cols[f]!] ?? null : null);
    const num = (f: ItemField, label: string) => {
      const n = quoteNumber(get(f));
      if (n != null && Number.isNaN(n)) {
        warnings.push(`${r + 1}행 ${label}("${text(get(f))}")`);
        return null;
      }
      return n;
    };
    const item_name = text(get("item_name"));
    const quantity = num("quantity", "수량");
    const unit_price = num("unit_price", "단가");
    const amountCell = num("amount", "금액");
    const fee = num("handling_fee_pct", "fee%");
    const amount = amountCell ?? (quantity != null && unit_price != null ? quantity * unit_price : 0);
    if (!item_name && !amount) continue;
    items.push({
      item_name,
      spec: text(get("spec")),
      quantity,
      unit_price,
      amount,
      handling_fee_pct: fee ?? 0,
      note: text(get("note")),
      unit: text(get("unit")),
      group_label: null,
      is_group_summary: false,
    });
  }
  return { ok: true, info, items, warnings };
}

/** 엑셀 거래처 이름 → 등록 거래처(띄어쓰기 무시 같은 이름)면 그 id, 아니면 자유 입력 이름. */
export function matchQuoteClient(name: string, clients: { id: string; name: string }[]): { client_id: string; client_name_raw: string } {
  const key = squash(name);
  const hit = clients.find((c) => squash(c.name) === key);
  return hit ? { client_id: hit.id, client_name_raw: "" } : { client_id: "", client_name_raw: name.trim() };
}

/** 양식에 담을 품목 — 묶인 원본 줄은 빼고 묶음 대표 줄은 보통 줄로(인쇄되는 줄 그대로). */
export function quoteTemplateItems(items: QuoteItemInput[]): { rows: QuoteItemInput[]; droppedGroupMembers: number } {
  const rows = items.filter((it) => isVisibleQuoteItem(it) && (it.item_name || it.amount || it.spec || it.note));
  const droppedGroupMembers = items.filter((it) => !isVisibleQuoteItem(it)).length;
  return { rows, droppedGroupMembers };
}

/** 금액이 "수량 × 단가"로 채워진 줄인지 — 양식에서 그 줄 금액은 수식으로 둠(수량·단가를 고치면 금액도 바뀌게). */
export function isQtyTimesPrice(it: Pick<QuoteItemInput, "quantity" | "unit_price" | "amount">): boolean {
  return it.quantity != null && it.unit_price != null && Math.abs(it.amount - it.quantity * it.unit_price) < 0.5;
}
