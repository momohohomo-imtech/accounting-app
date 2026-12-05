import { test } from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import {
  HWASEONG_ROWS,
  HW_BOX_H,
  HW_BOX_SPLIT,
  HW_COL_X,
  HW_DOING_LOGO,
  HW_KIA_LOGO,
  HW_NOTE,
  HW_THICK,
  HW_THIN,
  HW_TITLE,
  HW_WIDTH,
  HW_XLSX_BOX_ROWS,
  estimateEm,
  fitCellText,
  hwaseongLayout,
  hwaseongXlsxSpec,
  xlsxFontPt,
} from "@/lib/hwaseongPermit";
import { buildAccessPassWorkbook } from "@/lib/xlsxExport";

// 가짜 품목만 — 화성 반입/반출 확인증(12/5 스캔과 같은 새 양식)
const items = (n: number) => Array.from({ length: n }, (_, i) => ({ tool_name: `가짜 공구 ${i + 1}`, quantity: String((i % 3) + 1) }));
const near = (a: number, b: number, eps = 0.01) => Math.abs(a - b) <= eps;

test("화성 양식 크기: 34줄이면 스캔과 같은 실제 크기(가로 181.7mm·세로 약 268.6mm), 품목이 많으면 줄을 늘림", () => {
  const l = hwaseongLayout(items(12));
  assert.equal(l.rowCount, HWASEONG_ROWS);
  assert.equal(l.rowTop.length, 34);
  assert.ok(near(l.width, 181.7));
  assert.ok(near(l.tableBottom, 210.82) && near(l.boxTop, 216.15) && near(l.boxBottom, 261.83), `${l.tableBottom} ${l.boxTop} ${l.boxBottom}`);
  assert.ok(near(l.height, 268.63), String(l.height));
  assert.ok(l.height < 277 - 4, "A4 인쇄 칸(277mm) 안 — 위 4mm 띄워도 한 장");
  const many = hwaseongLayout(items(40));
  assert.equal(many.rowCount, 40);
  assert.ok(near(many.height - l.height, 6 * 5.52));
});

test("화성 양식 선: 업체명 줄·표 틀은 굵게, 반출수량 칸은 틀 바깥(가는 선), 품목 줄마다 가는 선", () => {
  const l = hwaseongLayout(items(3));
  const vertical = (x: number) => l.lines.filter((ln) => ln.x1 === x && ln.x2 === x && ln.y2 > 20);
  assert.ok(vertical(0).some((ln) => ln.w === HW_THICK), "표 왼쪽 굵게");
  assert.ok(vertical(HW_COL_X[5]).some((ln) => ln.w === HW_THICK), "부품상태|반출수량 굵게");
  assert.ok(vertical(HW_WIDTH).some((ln) => ln.w === HW_THIN && ln.y1 > 17), "반출수량 오른쪽 가늘게");
  const bottom = l.lines.filter((ln) => ln.y1 === l.tableBottom && ln.y2 === l.tableBottom);
  assert.deepEqual(
    bottom.map((ln) => [ln.w, ln.x2 > HW_COL_X[5] + 1 ? "반출수량" : "틀"]).sort(),
    [[HW_THICK, "틀"], [HW_THIN, "반출수량"]].sort()
  );
  const rowLines = l.lines.filter((ln) => ln.y1 === ln.y2 && ln.w === HW_THIN && ln.x1 === 0 && ln.x2 === HW_WIDTH && ln.y1 > 23.2 && ln.y1 < l.tableBottom);
  assert.equal(rowLines.length, l.rowCount - 1);
});

test("화성 양식 글자: 품명·반입수량만 채움(\"# 둘 #\"), 빈 수량은 안 씀, 양식 문구는 스캔 폭 그대로", () => {
  const l = hwaseongLayout([
    { tool_name: " 가짜 전동드릴 ", quantity: "2" },
    { tool_name: "가짜 스패너", quantity: "" },
  ]);
  const at = (row: number) => l.texts.filter((t) => Math.abs(t.y - (l.rowTop[row] + 5.52 / 2)) < 0.01);
  assert.deepEqual(at(0).map((t) => t.text), ["가짜 전동드릴", "# 둘 #"]);
  assert.deepEqual(at(1).map((t) => t.text), ["가짜 스패너"]);
  assert.ok(at(0)[0].x > HW_COL_X[1] && at(0)[0].x < HW_COL_X[1] + 2, "품명은 품명 칸 왼쪽");
  assert.ok(near(at(0)[1].x, (HW_COL_X[3] + HW_COL_X[4]) / 2), "반입수량은 칸 가운데");
  const title = l.texts.find((t) => t.text === "반입/반출 확인증(부품,공구,기타)");
  assert.ok(title?.bold && title.fit === 88.95);
  for (const label of ["업체명", "성명", "전화번호", "반입사유", "차종", "품 명", "부번/SER.NO", "반입수량", "부품상태", "반출수량", "입문확인(보안대)", "반입물품확인(보안대)", "출문승인(통제부서)", "보안대 확인자 :", "(서명)", "부서(팀)명 :", "부서(팀) 확인자 :"]) {
    assert.ok(l.texts.some((t) => t.text === label), label);
  }
  assert.ok(l.texts.some((t) => t.text.startsWith("※ 이 반입증은")));
  assert.equal(l.texts.filter((t) => t.text === "년").length, 2);
  assert.deepEqual(l.images.map((i) => i.alt), ["KIA", "KIA", "DOING"]);
});

test("화성 양식 칸 글자 크기: 짧으면 10pt, 길면 7pt까지 줄이고 그래도 넘치면 칸 폭에 눌러 담음", () => {
  assert.ok(near(estimateEm("가나"), 1.84));
  assert.ok(near(estimateEm("A1 b"), 0.6 + 0.6 + 0.28 + 0.5));
  assert.deepEqual(fitCellText("가짜 드릴", 48.9), { size: 10 });
  const mid = fitCellText("가짜아주긴이름의공구세트전동임팩트렌치", 48.9);
  assert.ok(mid.size < 10 && mid.size >= 7 && !mid.fit, JSON.stringify(mid));
  const long = fitCellText("가".repeat(40), 48.9);
  assert.deepEqual(long, { size: 7, fit: 48.9 });
  assert.deepEqual(fitCellText("", 10), { size: 10 });
});

// ── 엑셀(받기) — 줄 번호: 1 제목 · 2 업체명 · 3 머리글 · 4~ 품목(34줄이면 4~37) · 안내 · 확인란 7줄 · 바닥글
const lastItemRow = (n: number) => 3 + n;
const firstBoxRow = (n: number) => 3 + n + 2;

test("화성 양식 엑셀 격자: 열 15칸(A~O)·줄 높이 합 = 양식 크기, 양식의 모든 선이 칸 경계에 놓임", () => {
  const l = hwaseongLayout(items(12));
  const spec = hwaseongXlsxSpec(items(12));
  const X = spec.colMm.reduce((acc, w) => [...acc, acc[acc.length - 1] + w], [0]);
  const Y = spec.rowMm.reduce((acc, h) => [...acc, acc[acc.length - 1] + h], [0]);
  assert.equal(spec.colMm.length, 15);
  assert.equal(spec.rowMm.length, 3 + 34 + 1 + 7 + 1);
  assert.ok(near(X[X.length - 1], HW_WIDTH, 1e-9) && near(Y[Y.length - 1], l.height, 1e-9));
  assert.ok(spec.colMm.every((w) => w > 3) && spec.rowMm.every((h) => h > 4), "칸이 너무 좁아지지 않음(15.94·15.95는 한 선)");
  const onGrid = (B: number[], v: number) => B.some((b) => Math.abs(b - v) < 0.05);
  for (const ln of l.lines) {
    if (ln.y1 === ln.y2) assert.ok(onGrid(Y, ln.y1), `가로선 y ${ln.y1}`);
    else assert.ok(onGrid(X, ln.x1), `세로선 x ${ln.x1}`);
  }
  assert.ok(near(HW_XLSX_BOX_ROWS.reduce((a, b) => a + b, 0), HW_BOX_H, 1e-9));
  assert.ok(near(HW_XLSX_BOX_ROWS.slice(0, 3).reduce((a, b) => a + b, 0), HW_BOX_SPLIT, 1e-9), "셋째 줄 아래 = 확인란 나눔선");
  assert.equal(hwaseongXlsxSpec(items(40)).rowMm.length, 3 + 40 + 1 + 7 + 1);
});

test("화성 양식 엑셀 선: 업체명 줄·표 틀 medium, 반출수량 칸·품목 줄 thin, 확인란 나눔선은 왼쪽만·머리 줄 선은 오른쪽만", () => {
  const spec = hwaseongXlsxSpec(items(3));
  const edge = (row: number, col: number, side: string) =>
    spec.edges.filter((e) => e.row === row && e.col === col && e.side === side).map((e) => e.style);
  const last = lastItemRow(34);
  assert.deepEqual(edge(2, 1, "top"), ["medium"]);
  assert.deepEqual(edge(2, 15, "right"), ["medium"]);
  assert.deepEqual(edge(2, 1, "right"), ["thin"], "업체명 | 빈칸");
  assert.deepEqual(edge(3, 1, "top"), ["medium"], "업체명 줄 아래");
  assert.deepEqual(edge(4, 1, "left"), ["medium"]);
  assert.deepEqual(edge(4, 14, "right"), ["medium"], "부품상태 | 반출수량");
  assert.deepEqual(edge(4, 15, "right"), ["thin"], "반출수량 오른쪽");
  assert.deepEqual(edge(4, 4, "right"), ["thin"], "품명 | 부번");
  assert.deepEqual(edge(5, 2, "top"), ["thin"], "품목 줄 사이");
  assert.deepEqual([edge(last, 1, "bottom"), edge(last, 14, "bottom"), edge(last, 15, "bottom")], [["medium"], ["medium"], ["thin"]]);
  assert.deepEqual(edge(last + 1, 1, "left"), [], "※ 안내 줄은 선 없음");
  const box = firstBoxRow(34);
  assert.deepEqual(edge(box, 1, "top"), ["thin"]);
  assert.deepEqual([edge(box + 2, 6, "bottom"), edge(box + 2, 7, "bottom")], [["thin"], []], "왼쪽 문구 칸 나눔선");
  assert.deepEqual([edge(box, 6, "bottom"), edge(box, 7, "bottom"), edge(box, 15, "bottom")], [[], ["thin"], ["thin"]], "오른쪽 머리 줄");
  assert.deepEqual([edge(box + 6, 6, "right"), edge(box + 6, 8, "right"), edge(box + 6, 13, "right")], [["thin"], ["thin"], ["thin"]]);
  assert.deepEqual(edge(box + 6, 15, "bottom"), ["thin"]);
});

test("화성 양식 엑셀 칸: 품명(B~D)·반입수량(J~K)만 채우고 빈칸도 양식대로 합침, 년·월·일·(서명)은 앞 빈칸으로 자리 맞춤", () => {
  const spec = hwaseongXlsxSpec([
    { tool_name: " 가짜 전동드릴 ", quantity: "2" },
    { tool_name: "가짜 스패너", quantity: "" },
  ]);
  const cell = (row: number, col: number) => spec.cells.find((c) => c.row === row && c.col === col);
  const range = (row: number) => spec.cells.filter((c) => c.row === row && !c.toRow).map((c) => [c.col, c.toCol ?? c.col, c.text ?? ""]);
  assert.deepEqual(range(2), [[1, 1, "업체명"], [2, 2, ""], [3, 3, "성명"], [4, 5, ""], [6, 7, "전화번호"], [8, 10, ""], [11, 12, "반입사유"], [13, 15, ""]]);
  assert.deepEqual(range(3), [[1, 1, "차종"], [2, 4, "품 명"], [5, 9, "부번/SER.NO"], [10, 11, "반입수량"], [12, 14, "부품상태"], [15, 15, "반출수량"]]);
  assert.deepEqual(range(4), [[1, 1, ""], [2, 4, "가짜 전동드릴"], [5, 9, ""], [10, 11, "# 둘 #"], [12, 14, ""], [15, 15, ""]]);
  assert.deepEqual(range(5).map((r) => r[2]), ["", "가짜 스패너", "", "", "", ""]);
  assert.equal(cell(4, 2)?.align, "left");
  assert.equal(cell(4, 10)?.align, "center");
  assert.ok(cell(3, 2)?.bold && !cell(3, 5)?.bold);
  const box = firstBoxRow(34);
  assert.deepEqual([cell(box, 7)?.text, cell(box, 7)?.toCol, cell(box, 14)?.bold], ["입문확인(보안대)", 8, true]);
  assert.deepEqual([cell(box + 1, 9)?.toRow, cell(box + 1, 9)?.toCol], [box + 6, 13], "서명 칸은 아래 끝까지 합침");
  assert.deepEqual([cell(1, 5)?.text, cell(1, 5)?.bold], [HW_TITLE, true], "제목은 E칸부터(스캔 자리)");
  assert.equal(cell(lastItemRow(34) + 1, 1)?.text?.trim(), HW_NOTE);
  assert.equal(cell(box + 1, 3)?.text, "년");
  assert.match(cell(box + 1, 4)?.text ?? "", /^월 {3,}일$/);
  assert.match(cell(box + 4, 3)?.text ?? "", /^ +년$/, "둘째 년·월·일은 스캔처럼 조금 오른쪽");
  assert.match(cell(box + 4, 4)?.text ?? "", /^ +월 {3,}일$/);
  assert.match(cell(box + 2, 4)?.text ?? "", /^ {5,}\(서명\)$/);
  assert.match(cell(box + 2, 1)?.text ?? "", /^ +보안대 확인자 :$/);
  assert.deepEqual(
    spec.images.map((i) => [i.alt, i.col, i.row]),
    [["KIA", 0, 0], ["KIA", 3, 3 + 34 + 1 + 7], ["DOING", 14, 3 + 34 + 1 + 7]]
  );
  assert.ok(spec.images.every((i) => i.offXMm >= 0 && i.offYMm >= 0));
  // 엑셀 글자 크기: 스캔 폭의 1.08배 안 — 제목 20pt는 줄고, 짧은 글자는 그대로
  assert.equal(xlsxFontPt("가나", 10.5, 100), 10.5);
  assert.ok(xlsxFontPt(HW_TITLE, 20, 88.95 * 1.08) < 20);
});

test("화성 양식 엑셀 파일: 합친 칸·테두리·앞 빈칸·로고·인쇄 설정(A4 세로·한 장·가운데)이 파일에 그대로", async () => {
  const png = Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="),
    (ch) => ch.charCodeAt(0)
  ).buffer;
  const wb = buildAccessPassWorkbook(items(35), { [HW_KIA_LOGO]: png, [HW_DOING_LOGO]: png });
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await wb.xlsx.writeBuffer());
  const ws = back.getWorksheet("반입반출확인증");
  assert.ok(ws);
  const last = lastItemRow(35);
  const box = firstBoxRow(35);
  const merges: string[] = (ws.model as unknown as { merges: string[] }).merges;
  for (const m of ["D2:E2", "M2:O2", "B4:D4", "J4:K4", `L${last}:N${last}`, `G${box}:H${box}`, `I${box + 1}:M${box + 6}`]) {
    assert.ok(merges.includes(m), `합친 칸 ${m}`);
  }
  assert.equal(ws.getCell("B4").value, "가짜 공구 1");
  assert.equal(ws.getCell("J4").value, "# 하나 #");
  assert.equal(ws.getCell("B4").font?.name, "맑은 고딕");
  assert.equal(ws.getCell(`B${last}`).value, "가짜 공구 35");
  assert.equal(ws.getCell(`A${last}`).border?.bottom?.style, "medium");
  assert.equal(ws.getCell(`O${last}`).border?.bottom?.style, "thin");
  assert.equal(ws.getCell("N10").border?.right?.style, "medium");
  // 합친 칸(품명 B~D)은 둘레 선이 모두 있음(엑셀은 합친 칸 안쪽 선은 그리지 않음)
  assert.deepEqual(
    [ws.getCell("B10").border?.left?.style, ws.getCell("D10").border?.right?.style, ws.getCell("C10").border?.top?.style, ws.getCell("C10").border?.bottom?.style],
    ["thin", "thin", "thin", "thin"]
  );
  assert.match(String(ws.getCell(`D${box + 1}`).value), /^월 +일$/);
  assert.match(String(ws.getCell(`D${box + 2}`).value), /^ +\(서명\)$/, "앞 빈칸이 파일에서도 남음");
  assert.ok(Math.abs(Number(ws.getColumn(2).width) - (23.72 * 96) / 25.4 / 7) < 0.01);
  assert.ok(Math.abs(Number(ws.getRow(4).height) - (5.52 * 72) / 25.4) < 0.01);
  assert.equal(ws.views[0]?.showGridLines, false);
  assert.deepEqual(
    [ws.pageSetup.paperSize, ws.pageSetup.orientation, ws.pageSetup.fitToPage, ws.pageSetup.fitToWidth, ws.pageSetup.fitToHeight, ws.pageSetup.horizontalCentered],
    [9, "portrait", true, 1, 1, true]
  );
  assert.equal(ws.pageSetup.printArea, `A1:O${3 + 35 + 1 + 7 + 1}`);
  assert.equal(ws.getImages().length, 3);
  // 로고 없이도(못 불러옴) 양식은 그대로
  const noLogo = new ExcelJS.Workbook();
  await noLogo.xlsx.load(await buildAccessPassWorkbook(items(2)).xlsx.writeBuffer());
  assert.equal(noLogo.getWorksheet("반입반출확인증")?.getImages().length, 0);
});
