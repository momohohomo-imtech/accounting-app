import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import {
  matchQuoteClient,
  parseQuoteSheet,
  quoteCellValue,
  quoteDate,
  quoteNumber,
  quoteSheetTable,
  quoteTemplateItems,
  type QuoteCell,
} from "@/lib/quoteExcel";
import { buildQuoteTemplateWorkbook } from "@/lib/xlsxExport";
import type { QuoteItemInput } from "@/lib/actions/quotes";

const item = (p: Partial<QuoteItemInput>): QuoteItemInput => ({
  item_name: "",
  spec: "",
  quantity: null,
  unit_price: null,
  amount: 0,
  handling_fee_pct: 0,
  note: "",
  unit: "",
  group_label: null,
  is_group_summary: false,
  ...p,
});

test("숫자·날짜 칸 읽기", () => {
  assert.equal(quoteNumber("1,234,000원"), 1234000);
  assert.equal(quoteNumber(" ₩1,200 "), 1200);
  assert.equal(quoteNumber("-5,000"), -5000);
  assert.equal(quoteNumber("2.5"), 2.5);
  assert.equal(quoteNumber(""), null);
  assert.equal(quoteNumber(null), null);
  assert.ok(Number.isNaN(quoteNumber("1식")));
  assert.equal(quoteDate("2026-12-31"), "2026-12-31");
  assert.equal(quoteDate("2026.1.5"), "2026-01-05");
  assert.equal(quoteDate("2026년 3월 9일"), "2026-03-09");
  assert.equal(quoteDate("2026-02-30"), null);
  assert.equal(quoteDate("다음 주"), null);
  assert.equal(quoteCellValue(new Date(Date.UTC(2026, 11, 31))), "2026-12-31");
  assert.equal(quoteCellValue({ formula: "E10*F10", result: 3000 }), 3000);
  assert.equal(quoteCellValue({ formula: "E10*F10" }), null);
  assert.equal(quoteCellValue({ formula: "E10*F10", result: { error: "#VALUE!" } }), null);
  assert.equal(quoteCellValue({ richText: [{ text: "강" }, { text: "판" }] }), "강판");
});

test("직접 만든 표: 머리글 순서가 달라도·라벨 | 값·합계 줄 건너뜀·금액 비면 수량 × 단가", () => {
  const table: QuoteCell[][] = [
    ["견적서"],
    ["공사명", null, "가짜 컨베이어 교체"],
    ["거래처:", "가짜상사"],
    ["유효기한", "2026.12.31"],
    [],
    ["비고", "품목", "단가", "수량", "규격", "금액", "단위"],
    ["메모1", "가짜 강판", "12,000", 3, "t6", null, "EA"],
    [null, "가짜 시공비", null, null, null, "500,000원", "식"],
    [null, null, null, null, null, null, null],
    [null, null, "합계", null, null, 536000, null],
    [null, "가짜 할인", null, null, null, -6000, null],
  ];
  const r = parseQuoteSheet(table);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.info, { title: "가짜 컨베이어 교체", client: "가짜상사", valid_until: "2026-12-31" });
  assert.equal(r.items.length, 3);
  assert.deepEqual(
    r.items.map((i) => [i.item_name, i.spec, i.unit, i.quantity, i.unit_price, i.amount, i.note]),
    [
      ["가짜 강판", "t6", "EA", 3, 12000, 36000, "메모1"],
      ["가짜 시공비", "", "식", null, null, 500000, ""],
      ["가짜 할인", "", "", null, null, -6000, ""],
    ]
  );
  assert.deepEqual(r.warnings, []);
});

test("견적서 '엑셀 다운로드' 파일 모양도 읽음(공사명: ○○ 한 칸, 비고: 메모 줄은 건너뜀)", () => {
  const table: QuoteCell[][] = [
    ["견적서 2026-0001"],
    ["공사명: 가짜 공사", "거래처: -", "견적일자: 2026-12-01", "유효기한: 2026-12-20"],
    ["공급자: 가짜회사", "사업자등록번호: 000-00-00000"],
    ["합계금액 (VAT 별도): 금 일만원 (10,000원)"],
    ["No", "품명", "규격", "단위", "수량", "단가", "금액", "비고"],
    [1, "가짜 볼트", "M12", "EA", 10, 1000, 10000, "-"],
    ["", "", "", "", "", "합계", 10000, ""],
    ["비고: 가짜 메모"],
  ];
  const r = parseQuoteSheet(table);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.info, { title: "가짜 공사", valid_until: "2026-12-20" });
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].amount, 10000);
  assert.equal(r.items[0].note, "-");
});

test("못 읽는 숫자는 비우고 알림, 머리글이 없으면 오류", () => {
  const r = parseQuoteSheet([["품명", "수량", "단가"], ["가짜 자재", "1식", "2,000"]]);
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.equal(r.items[0].quantity, null);
  assert.equal(r.items[0].amount, 0);
  assert.deepEqual(r.warnings, ['2행 수량("1식")']);
  assert.equal(parseQuoteSheet([["이름", "값"], ["a", 1]]).ok, false);
});

test("거래처 이름 맞추기 — 띄어쓰기 무시", () => {
  const clients = [{ id: "c1", name: "가짜 상사" }];
  assert.deepEqual(matchQuoteClient("가짜상사", clients), { client_id: "c1", client_name_raw: "" });
  assert.deepEqual(matchQuoteClient(" 다른회사 ", clients), { client_id: "", client_name_raw: "다른회사" });
});

test("양식 품목: 묶인 원본 줄은 빼고 대표 줄은 남김", () => {
  const items = [
    item({ item_name: "a", amount: 1 }),
    item({ item_name: "b", amount: 2, group_label: "g" }),
    item({ item_name: "묶음", amount: 2, group_label: "g", is_group_summary: true }),
    item({}),
  ];
  const { rows, droppedGroupMembers } = quoteTemplateItems(items);
  assert.deepEqual(rows.map((r) => r.item_name), ["a", "묶음"]);
  assert.equal(droppedGroupMembers, 1);
});

test("양식 받기 → 그대로 올리기: 같은 내용으로 돌아옴(수식 금액·직접 적은 금액·fee%)", async () => {
  const items = [
    item({ item_name: "가짜 강판", spec: "t6", unit: "EA", quantity: 3, unit_price: 12000, amount: 36000, handling_fee_pct: 10, note: "메모" }),
    item({ item_name: "가짜 시공비", unit: "식", quantity: 1, unit_price: 400000, amount: 450000 }),
    item({ item_name: "가짜 운반", amount: 70000 }),
  ];
  const wb = buildQuoteTemplateWorkbook({ title: "가짜 견적", clientName: "가짜상사", validUntil: "2026-12-31", memo: "가짜 메모", items });
  const buf = await wb.xlsx.writeBuffer();
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(buf as ArrayBuffer);
  const r = parseQuoteSheet(quoteSheetTable(back.worksheets[0]));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.info, { title: "가짜 견적", client: "가짜상사", valid_until: "2026-12-31", memo: "가짜 메모" });
  assert.deepEqual(r.items, items);
  assert.deepEqual(r.warnings, []);
});

test("빈 양식 → 수량·단가만 적고 수식 결과 없이 올려도 금액 = 수량 × 단가", async () => {
  const wb = buildQuoteTemplateWorkbook({ title: "", clientName: "", validUntil: "", memo: "", items: [] });
  const ws = wb.worksheets[0];
  ws.getCell("B10").value = "가짜 자재";
  ws.getCell("E10").value = 4;
  ws.getCell("F10").value = 2500;
  const back = new ExcelJS.Workbook();
  await back.xlsx.load((await wb.xlsx.writeBuffer()) as ArrayBuffer);
  const r = parseQuoteSheet(quoteSheetTable(back.worksheets[0]));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.info, {});
  assert.deepEqual(r.warnings, []);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].amount, 10000);
});
