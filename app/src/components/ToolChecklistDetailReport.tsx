"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDate } from "@/lib/format";
import { PrintButton } from "@/components/PrintButton";
import { Button } from "@/components/ui/Button";
import { inlineFieldClass } from "@/components/ui/field";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { usePrintFitToPage } from "@/lib/usePrintFitToPage";
import { downloadToolChecklistXlsx, downloadAccessPassFormXlsx } from "@/lib/xlsxExport";
import { AccessPassPermitTable } from "@/components/AccessPassPermitTable";
import { DongheeAccessPassPermitTable, ROW_COUNT as DONGHEE_ROW_COUNT } from "@/components/DongheeAccessPassPermitTable";
import { PopupCloseLink } from "@/components/PopupCloseLink";
import { closePopup } from "@/lib/popupNavigation";
import { printToolName, splitToolNameNote } from "@/lib/toolNameNote";

type FormMode = "none" | "kia" | "donghee";

// 화성 반입반출증(12/5 스캔과 같은 새 양식 — AccessPassPermitTable)은 실제 크기(가로 약 182mm·세로 약 270mm)로 그려서 그대로 인쇄 —
// A4 세로·여백 10mm(globals.css @page)면 인쇄 칸 190 × 277mm(가운데 정렬, 위 4mm 띄움). 품목이 34개를 넘어 줄이 늘면 줄여서 한 장.
// 높이는 인쇄 직전 화면 배치로 재는데(인쇄 때만 붙는 위 4mm는 아직 없음) 그 4mm도 같이 줄어드니 277 − 4 = 273mm에 맞춤 — 277로 재면
// 35줄일 때 양식이 인쇄 칸 끝에 걸려 바닥글이 잘렸음(그림 하나라 다음 장으로 안 넘어가고 잘림).
// (12/4에 맞춘 "인쇄 창 106% = 표 높이 272mm"는 예전 엑셀 양식 얘기 — 새 양식은 스캔과 같은 실제 크기라 인쇄 창 배율은 기본값 100%)
const KIA_PRINT_HEIGHT_MM = 273;

type GroupItem = { id: string; tool_name: string; quantity: string; for_access_pass: boolean };
type Group = { label: string; items: GroupItem[] };

export function ToolChecklistDetailReport({
  title,
  helperCount,
  projectName,
  tripDate,
  memo,
  groups,
  closeHref,
  copyHref,
  onEdit,
  hideEditActions = false,
  companyNames = [],
}: {
  title: string;
  helperCount?: number | null;
  projectName: string | null;
  tripDate: string | null;
  memo?: string | null;
  groups: Group[];
  closeHref: string;
  copyHref: string;
  /** 같은 팝업을 수정 화면으로 바꿈(`ToolChecklistPopup`). 없으면 "수정"을 안 보여 줌. */
  onEdit?: () => void;
  /** 실제로 저장된 명세서가 아닌 빈 양식 미리보기일 때 true — "수정"/"복사" 링크를
   *  숨기고, 인쇄 시 회색 톤 보조 글자까지 전부 검정으로 강제(실제 저장된
   *  명세서 인쇄는 기존 방식 그대로 둠). */
  hideEditActions?: boolean;
  /** 우리 회사 상호(견적서 공급자 목록 company_profiles, 기본 공급자가 맨 앞) — 동희 반입반출증 "업체(부서)" 칸에 골라 넣음(기본은 빈칸, 사용자 요청 11/5) */
  companyNames?: string[];
}) {
  const router = useRouter();
  const [accessPassOnly, setAccessPassOnly] = useState(false);
  const [formMode, setFormMode] = useState<FormMode>("none");
  // 동희 반입반출증 "업체(부서)" 칸 — 기본은 빈칸(사용자 요청 11/5 "기본 빈칸으로"), 양식 위 고르는 칸에서 우리 회사 상호를 고르면 채움
  const [companyName, setCompanyName] = useState("");
  // 공구명세서(양식 없음)만 전체를 한 장에 맞춤. 동희 반입반출증은 품목 수에 따라 여러 페이지로 늘어나는 게 정상이라
  // 끄고(아래 dongheePages 참고), 화성 반입반출증은 아래 kiaPrintRef로 양식 표만 따로 맞춤.
  const printRef = usePrintFitToPage<HTMLDivElement>(270, formMode !== "none");
  // 화성 반입반출증: 양식만 재서(화면에만 보이는 위 머리 줄은 빼고) 273mm(인쇄 칸 277 − 위 4mm)를 넘을 때만 줄임 — 34줄이면 실제 크기 그대로.
  const kiaPrintRef = usePrintFitToPage<HTMLDivElement>(KIA_PRINT_HEIGHT_MM, formMode !== "kia");
  useEscapeKey(true, () => closePopup(router, closeHref));

  // 마스터 목록 패딩용 항목(이 명세서에 실제로 안 담긴 것)은 제외 — 그렇지 않으면
  // 반입반출증용 공구가 마스터 어딘가에만 있어도 이 명세서와 무관하게 옵션이 뜸.
  const hasAccessPassItems = groups.some((g) => g.items.some((it) => it.for_access_pass && it.quantity.trim() !== ""));
  const visibleGroups = groups
    .map((g) => ({ label: g.label, items: accessPassOnly ? g.items.filter((it) => it.for_access_pass) : g.items }))
    .filter((g) => g.items.length > 0);
  const selectedCount = visibleGroups.reduce(
    (sum, g) => sum + g.items.filter((it) => it.quantity.trim() !== "").length,
    0
  );
  const accessPassItems = groups
    .flatMap((g) => g.items)
    .filter((it) => it.for_access_pass && it.quantity.trim() !== "")
    // 이름칸의 [ ] 메모는 화면에서만 — 화성·동희 반입반출증(화면 미리보기·인쇄·엑셀)에는 괄호 밖 이름만(lib/toolNameNote.ts)
    .map((it) => ({ tool_name: printToolName(it.tool_name), quantity: it.quantity }));
  const metaLine = `${projectName ? `${projectName} · ` : ""}${tripDate ? formatDate(tripDate) : "출장일 미지정"}`;

  // 동희 반입반출증 한 장(DongheeAccessPassPermitTable)은 원본 서류와 동일하게
  // 품목 5줄 고정이라, 품목이 5개보다 많으면 여러 장으로 나눠야 함. 한 장은 A5라
  // 가로 A4 한 페이지에 왼쪽/오른쪽 2장씩 들어가므로, 5개씩 나눈 "장" 목록을 다시
  // 2개씩 묶어 페이지로 만든다(장이 홀수면 마지막 페이지 오른쪽은 비워둠 — 예전처럼
  // 왼쪽과 같은 내용을 복제하지 않음).
  const dongheeForms: { tool_name: string; quantity: string }[][] = [];
  for (let i = 0; i < accessPassItems.length; i += DONGHEE_ROW_COUNT) {
    dongheeForms.push(accessPassItems.slice(i, i + DONGHEE_ROW_COUNT));
  }
  const dongheePages: { tool_name: string; quantity: string }[][][] = [];
  for (let i = 0; i < dongheeForms.length; i += 2) {
    dongheePages.push(dongheeForms.slice(i, i + 2));
  }

  async function handleExcel() {
    if (formMode === "kia") {
      await downloadAccessPassFormXlsx(`${title}_반입반출확인증(기아화성).xlsx`, accessPassItems);
      return;
    }
    await downloadToolChecklistXlsx(
      `${title}_${accessPassOnly ? "반입반출증" : "공구명세서"}.xlsx`,
      accessPassOnly ? `${title} (반입반출증)` : title,
      metaLine,
      // 공구명세서 엑셀은 인쇄처럼 이름칸의 [ ] 메모까지 그대로(사용자 요청 11/5 — [ ]가 빠지는 건 화성·동희 반입반출증만)
      visibleGroups,
      accessPassOnly ? null : memo
    );
  }

  return (
    <div ref={printRef} className={`space-y-4 print:space-y-1 ${hideEditActions ? "print-force-black" : ""}`}>
      {/* 양식 모드에서는 이 표제부가 인쇄에 안 나오게 함 — 아래 AccessPassPermitTable이
          자체 제목을 갖고 있어서 같이 나오면 중복됨. */}
      <div className={`flex flex-wrap items-center justify-between gap-2 print:mb-0.5 ${formMode !== "none" ? "print:hidden" : ""}`}>
        <div>
          {/* 제목/조공 인원 글씨는 품목 글씨(25px)의 2배 크기로 표시. */}
          <h2 className="text-lg font-semibold text-slate-900 print:text-[50px] print:[word-spacing:40px]">
            {title}
            {helperCount != null && <span className="ml-2 text-lg font-semibold text-slate-900 print:ml-[40px] print:text-[50px]">조공 {helperCount}인</span>}
            {formMode === "kia" && <span className="ml-2 text-sm font-normal text-slate-500 print:text-xs">(화성 반입반출증 양식)</span>}
            {formMode === "donghee" && <span className="ml-2 text-sm font-normal text-slate-500 print:text-xs">(동희 반입반출증 양식)</span>}
            {formMode === "none" && accessPassOnly && (
              <span className="ml-2 text-sm font-normal text-slate-500 print:text-xs">(반입반출증용만)</span>
            )}
          </h2>
          {formMode === "none" && <p className="text-xs text-slate-500 print:text-[28px]">{metaLine}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3 print:hidden">
          {hasAccessPassItems && formMode === "none" && (
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={accessPassOnly}
                onChange={(e) => setAccessPassOnly(e.target.checked)}
                className="h-3.5 w-3.5"
              />
              반입반출증용만 표시
            </label>
          )}
          {hasAccessPassItems && (
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={formMode === "kia"}
                onChange={(e) => setFormMode(e.target.checked ? "kia" : "none")}
                className="h-3.5 w-3.5"
              />
              화성 반입반출증
            </label>
          )}
          {hasAccessPassItems && (
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={formMode === "donghee"}
                onChange={(e) => setFormMode(e.target.checked ? "donghee" : "none")}
                className="h-3.5 w-3.5"
              />
              동희 반입반출증
            </label>
          )}
          {formMode === "donghee" && companyNames.length > 0 && (
            <label className="flex items-center gap-1.5 text-xs text-slate-600">
              업체(부서)
              <select
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className={`${inlineFieldClass} max-w-[12rem] py-1 text-xs`}
              >
                <option value="">빈칸</option>
                {companyNames.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
          {formMode === "donghee" && (
            <span className="text-xs font-medium text-amber-600">
              ⚠ 내용을 세로 용지에 맞게 90도 돌려서 인쇄합니다 — 인쇄 대화상자 용지
              방향은 &quot;세로&quot;(기본값) 그대로 두세요
            </span>
          )}
          <PrintButton />
          <Button variant="secondary" size="xs" onClick={handleExcel}>
            엑셀 다운로드
          </Button>
          {!hideEditActions && (
            <>
              {onEdit && (
                <button type="button" onClick={onEdit} className="text-sm text-slate-500 hover:text-slate-800">
                  수정
                </button>
              )}
              <Link href={copyHref} replace className="text-sm text-slate-500 hover:text-slate-800">
                복사해서 새로 만들기
              </Link>
            </>
          )}
          <PopupCloseLink href={closeHref} className="text-sm text-slate-500 hover:text-slate-800">
            닫기
          </PopupCloseLink>
        </div>
      </div>

      {formMode === "kia" ? (
        accessPassItems.length === 0 ? (
          <p className="py-6 text-center text-slate-400">반입반출증용으로 표시된 품목이 없습니다.</p>
        ) : (
          // 실제 크기(가로 약 182mm)라 휴대폰 화면에선 옆으로 넘겨 봄 — 인쇄는 가운데·위 4mm 띄움(스캔처럼 위아래 여백이 고르게)
          <div className="overflow-x-auto print:overflow-visible">
            <div ref={kiaPrintRef} className="mx-auto w-fit print:pt-[4mm]">
              <AccessPassPermitTable items={accessPassItems} />
            </div>
          </div>
        )
      ) : formMode === "donghee" ? (
        accessPassItems.length === 0 ? (
          <p className="py-6 text-center text-slate-400">반입반출증용으로 표시된 품목이 없습니다.</p>
        ) : (
          // 동희오토 양식은 원래 A5 규격이라 왼쪽/오른쪽에 2장씩 두면 A4 가로 한 장에
          // 딱 맞는데, 인쇄 용지 자체를 가로로 돌리는(=@page 이름 지정) 방식은 크롬이
          // 세로↔가로 페이지를 오갈 때마다 빈 페이지를 끼워 넣는 버그가 있어서
          // 포기함(globals.css 참고). 대신 용지는 계속 기본(세로)으로 두고, 이
          // 페이지 하나짜리 묶음 자체를 인쐄 시에만 CSS로 90도 돌려서(원본 캔버스를
          // 가로 usable 크기인 277mm×190mm로 만든 다음 정확히 그 자리에 맞게
          // translate) 세로 용지 안에 가로 내용이 들어가게 함 — 인쇄된 종이를 보는
          // 사람이 손으로 90도 돌려서 보면 됨. `transform-origin:top left`에
          // `translate(190mm,0) rotate(90deg)`를 순서대로 적용하면 회전 후 정확히
          // (0,0)~(190mm,277mm) 자리로 들어옴(세로 용지의 인쇄 가능 영역과 정확히
          // 일치 — 가로/세로 usable 크기가 서로 완전히 뒤바뀐 값이라 딱 맞아떨어짐).
          // 품목이 5개(장당 고정 줄 수)를 넘으면 왼쪽·오른쪽에 서로 다른 품목을 담은
          // 다음 장으로 이어지고, 그래도 남으면 다음 페이지로 계속됨 — 예전처럼
          // 왼쪽·오른쪽에 같은 내용을 복제하지 않음. 짝이 없는 마지막 홀수 장은 항상
          // 오른쪽에 빈 양식(품목 없는 DongheeAccessPassPermitTable)을 채워 넣어 모든
          // 페이지가 예외 없이 49%씩 2장 레이아웃을 쓰게 통일함(둘을 합쳐 98% —
          // 절취선 자리 2%가 물리적 한계치). 가운데 절취선(인쇄에도 나옴)이 정확히
          // 중앙(49%+1% 여백=50%)에 오도록 `justify-between`으로 배치.
          <div className="space-y-4 print:space-y-0">
            {dongheePages.map((page, pageIdx) => (
              // 9/10엔 100% 배율에서 작게 나와서 바깥에 zoom:1.5를 뒀었는데, 11/5 사용자가 "인쇄 때 배율을 66%로 해야 맞는다"고 함 —
              // 크롬 141로 확인하니 zoom 1.5면 회전한 양식이 인쇄 영역(190×277mm)의 1.5배로 커져 3장으로 넘치고, 빼면 A4 한 장에
              // 딱 맞음(66% ≈ 1/1.5). 그래서 zoom을 뺌 — 배율은 인쇄 대화상자 기본값(100%) 그대로.
              <div key={pageIdx}>
                <div
                  className={`flex justify-between print:break-inside-avoid print:w-[277mm] print:h-[190mm] print:origin-top-left donghee-print-rotate ${
                    pageIdx < dongheePages.length - 1 ? "print:break-after-page" : ""
                  }`}
                >
                  <div className="w-[49%] min-w-0">
                    <DongheeAccessPassPermitTable items={page[0]} companyName={companyName} />
                  </div>
                  <div className="w-px shrink-0 border-l border-dashed border-slate-300" />
                  <div className="w-[49%] min-w-0 print:break-inside-avoid">
                    <DongheeAccessPassPermitTable items={page[1] ?? []} companyName={companyName} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <>
          {/* 인쇄 레이아웃은 품목 12개 안팎(그룹당)을 기준으로 페이지가 꽉 차 보이도록
              여유 있게 잡음 — 실제 품목이 더 많아 넘치면 usePrintFitToPage가 알아서
              1장에 맞게 축소하므로, 적을 때 빈 공간이 남는 문제와 많을 때 넘치는
              문제를 동시에 해결함. */}
          <div className="space-y-4 print:space-y-1 print:mb-3">
            {visibleGroups.map((g) => (
              <div key={g.label} className="print:break-inside-avoid">
                <p className="tool-label-badge mb-1.5 text-xs font-semibold text-slate-500 print:mb-0.5 print:text-[28px] print:bg-slate-200 print:px-2 print:py-1 print:font-bold print:text-white">
                  {g.label}
                </p>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 print:grid-cols-5 print:gap-x-[50px] print:gap-y-2">
                  {g.items.map((it) => {
                    const filled = it.quantity.trim() !== "";
                    // 빈 양식(폼 인쇄)에서는 모든 품목이 항상 "미기재" 상태라, 실제
                    // 명세서처럼 흐리게(opacity-50) 처리하면 전부 흐려져 버림 — 빈
                    // 양식일 땐 흐림 처리 없이 전부 또렷하게(진하게) 보이게 함.
                    const dimUnfilled = !hideEditActions && !filled;
                    // 이름칸의 [ ] 메모(스페너 종류 등)는 이름 아래 작은 글씨로 — 화면·인쇄 모두(사용자 요청 11/5, 체크 없는 전체 보기·
                    // "반입반출증용만 표시" 둘 다). 긴 종류 글자는 칸 안에서 줄바꿈. [ ]가 빠지는 건 화성·동희 반입반출증만(accessPassItems).
                    const { printName, notes } = splitToolNameNote(it.tool_name);
                    return (
                      <li
                        key={it.id}
                        className={`flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 print:gap-2 print:rounded-none print:border-0 print:px-0 print:py-1 print:text-[28px] ${filled && !hideEditActions ? "print:border-b-2 print:border-black" : ""} ${dimUnfilled ? "print:opacity-50" : ""}`}
                      >
                        <span className="min-w-0 flex-1 print:text-slate-900" title={it.tool_name}>
                          <span className="block truncate">☐ {printName}</span>
                          {notes.length > 0 && (
                            <span
                              className="block text-xs text-slate-500 [overflow-wrap:anywhere] print:text-[22px] print:text-slate-900"
                            >
                              {notes.map((n) => `[${n}]`).join(" ")}
                            </span>
                          )}
                        </span>
                        <span
                          className={`shrink-0 tabular-nums font-semibold print:text-slate-900 ${filled ? "text-slate-900" : "text-slate-400"}`}
                        >
                          {filled ? it.quantity : "-"}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {visibleGroups.length === 0 && (
              <p className="py-6 text-center text-slate-400">
                {accessPassOnly ? "반입반출증용으로 표시된 품목이 없습니다." : "등록된 품목이 없습니다."}
              </p>
            )}
          </div>

          {memo && memo.trim() !== "" && (
            <div className="print:break-inside-avoid rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 print:rounded-none print:border-0 print:border-t print:border-black print:bg-transparent print:px-0 print:pt-1.5">
              <p className="tool-label-badge mb-1 text-xs font-semibold text-slate-500 print:text-[28px] print:bg-slate-200 print:px-2 print:py-1 print:font-bold print:text-white">
                메모
              </p>
              <p className="whitespace-pre-wrap text-sm text-slate-700 print:text-[34px] print:text-slate-900">{memo}</p>
            </div>
          )}

          <p className="text-right text-xs text-slate-400 print:text-[9px]">총 {selectedCount}개 품목 선택됨</p>
        </>
      )}
    </div>
  );
}
