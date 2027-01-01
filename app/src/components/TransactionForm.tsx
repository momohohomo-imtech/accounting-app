"use client";

import { tripMark } from "@/lib/tripExpense";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ExpenseCategory, PaymentMethod, Transaction } from "@/lib/types";
import { ProjectPicker, type ProjectOption, type SiteOption } from "@/components/ProjectPicker";
import { bulkImportTransactions, saveTransactionGroup, type BulkTransactionInput } from "@/lib/actions/transactions";
import { formatWon, todayString } from "@/lib/format";
import { addedVat, isVatExemptCategory } from "@/lib/vatBasis";
import { resolveCategoryColor } from "@/lib/categoryColor";
import { paymentMethodColorStyle } from "@/lib/paymentMethodColors";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { useConfirm } from "@/components/ConfirmProvider";
import { useGlobalPending } from "@/components/GlobalPendingProvider";
import { formatThousands, parseNumericInput } from "@/lib/numberInput";
import { postFileToApi } from "@/lib/postFileToApi";
import { closePopup } from "@/lib/popupNavigation";
import { MultiDatePicker } from "@/components/MultiDatePicker";
import { MAX_MULTI_DATES, multiDateLabel, multiDateRows } from "@/lib/multiDate";
import { NEW_ID_FIELD, createNewIdKeeper } from "@/lib/idempotentSave";
import { loadClientItemHistory } from "@/lib/actions/clientItemHistory";
import { suggestionLabel, type ClientItemSuggestion } from "@/lib/clientItemHistory";
import {
  NO_AUTO_MARK,
  autoCategoryKey,
  carryAutoMarks,
  categorySuggestion,
  clearAutoMark,
  initialAutoMark,
  isAutoPicked,
  stepAutoCategory,
  type AutoCategoryMark,
  type CategorySuggestion,
  type LastCategoryByType,
} from "@/lib/autoCategory";
import {
  EMPTY_LINE_COMMONS,
  clientHistoryKey,
  clientHistoryQuery,
  clientPairFromText,
  distinctClientCount,
  distinctPaymentMethodCount,
  fillClientDefaults,
  groupTaxFlags,
  lineClientText,
  lineTaxFlags,
  resolveLineCommons,
  settleClientPair,
  splitLineCommons,
  type LineCommons,
} from "@/lib/transactionLines";

type Option = { id: string; name: string };
type ClientOption = Option & { default_item_name?: string | null; default_category_id?: string | null };
// id: 묶음 전체 수정 때 원래 거래(줄) — 없으면 저장할 때 새 거래로 추가.
// 거래처(client_id·client_name_raw)·project_id·category_id·payment_method_id: 품목이 2줄 이상이면 줄마다 고르고 위쪽 공통 칸은 숨김(1줄이면
// 위쪽 칸 — 11/27 사용자 요청 "카테고리·결제수단 각기 — 프로젝트처럼", "거래처 이름도"). 줄 수가 바뀔 때 공통 칸 ↔ 줄 값 옮기기는
// lib/transactionLines.ts의 splitLineCommons.
type LineItem = LineCommons & {
  item_name: string;
  quantity: string;
  unit_price: string;
  subtotal: string;
  id?: string;
  /** 줄 카테고리 자동 선택 표시(2줄 이상 — lib/autoCategory.ts). 저장에는 안 씀 */
  cat_mark?: AutoCategoryMark;
};

// 자동으로 고른 카테고리 칸(1/1, lib/autoCategory.ts) — 빨간 바탕·흰 굵은 글씨. 입력칸 색은 globals.css 규칙이 이겨서 style로(CLAUDE.md),
// 펼친 목록은 흰 바탕 그대로(빨간 칸에서 펼쳐도 글자가 보이게).
const AUTO_PICK_STYLE: React.CSSProperties = { backgroundColor: "#dc2626", color: "#ffffff", borderColor: "#dc2626", fontWeight: 700 };
const OPTION_STYLE: React.CSSProperties = { backgroundColor: "#ffffff", color: "#0f172a" };
const AUTO_PICK_TITLE = "자동으로 고른 카테고리 — 직접 고르면 보통 색";

function emptyLineItem(): LineItem {
  return { item_name: "", quantity: "", unit_price: "", subtotal: "", ...EMPTY_LINE_COMMONS };
}

function lineItemFromInitial(t: Transaction): LineItem {
  // 소계는 "VAT 얹기 전 원래 입력 금액"을 나타내는 값이라, 여기서도 purchase_vat/sales_vat를
  // 더한 최종 합계가 아니라 base 금액만 보여줘야 함 — 안 그러면 체크된 채로 다시 저장할 때마다
  // 10%가 중복으로 더 붙어버림(저장할 때마다 금액이 계속 불어나는 버그의 원인이었음).
  const amount = t.type === "매출" ? t.sales_amount : t.purchase_amount;
  return {
    item_name: t.item_name ?? "",
    quantity: t.quantity?.toString() ?? "",
    unit_price: t.unit_price?.toString() ?? "",
    // 0원 줄도 "0"으로 — 빈칸이면 묶음 전체 수정에서 빈 줄로 보고 저장할 때 그 줄을 지웠음.
    subtotal: amount != null ? String(amount) : "",
    // 비워두면 위쪽 공통 거래처·"프로젝트"·카테고리·결제수단 선택값을 그대로 씀 — 줄을 더하면 그때 줄마다 옮겨 적음.
    ...EMPTY_LINE_COMMONS,
  };
}



export function TransactionForm({
  clients,
  rawClientNames = [],
  sites,
  projects,
  paymentMethods,
  expenseCategories,
  initial,
  initialGroup,
  partOfGroup = false,
  groupingReady = false,
  action,
  redirectTo = "/transactions",
  asPopup = false,
  tripReady = false,
}: {
  clients: ClientOption[];
  rawClientNames?: string[];
  sites: SiteOption[];
  projects: ProjectOption[];
  paymentMethods: PaymentMethod[];
  expenseCategories: ExpenseCategory[];
  initial?: Transaction;
  // 한 결제로 묶인 거래를 수정할 때 묶음의 모든 줄(공통 칸이 같을 때만 — 수정 팝업이 확인해서 넘김).
  initialGroup?: Transaction[];
  // 묶음에 속하지만 줄마다 공통 칸이 달라서 이 줄만 수정하는 경우.
  partOfGroup?: boolean;
  // 092 SQL 실행 후에만 "한 결제로 묶기"를 보여 줌.
  groupingReady?: boolean;
  action: (formData: FormData) => Promise<{ error?: string } | void>;
  redirectTo?: string;
  /** 주소로 연 수정 팝업(TransactionEditPopup) 안 — 저장·취소 때 팝업을 닫되 뒤로가기 기록을 쌓지 않음(lib/popupNavigation.ts). */
  asPopup?: boolean;
  /** 117 SQL(거래 출장비 칸)을 실행했으면 매입에 "출장비" 체크(12/13) */
  tripReady?: boolean;
}) {
  const isGroupEdit = Boolean(initial && initialGroup && initialGroup.length > 1);
  const exemptCategory = (categoryId: string | null | undefined) =>
    isVatExemptCategory(expenseCategories.find((c) => c.id === categoryId));
  // 묶음 전체 수정의 위쪽 VAT·세금계산서 체크 = 비과세가 아닌 줄의 값(누른 줄이 비과세 줄이어도 다른 줄의 부가세가 빠지지 않게)
  const groupFlags = isGroupEdit ? groupTaxFlags(initialGroup!, (t) => exemptCategory(t.category_id)) : null;
  // 출장비 체크(117 SQL, 12/13) — 새 등록은 체크한 대로 보내고, 수정은 체크칸을 건드렸을 때만 보냄(안 건드리면 줄마다 원래 값 그대로 —
  // 묶음 중 일부 줄만 출장비인 경우도 안 바뀜). 매출은 서버가 늘 해제.
  const tripLines = isGroupEdit ? initialGroup! : initial ? [initial] : [];
  const tripMixed = isGroupEdit && tripMark(initialGroup!) === "일부";
  const [tripExpense, setTripExpense] = useState(() => tripLines.length > 0 && tripLines.every((l) => Boolean(l.is_trip_expense)));
  const [tripTouched, setTripTouched] = useState(false);
  const sendTrip = tripReady && (!initial || tripTouched);
  const router = useRouter();
  const confirm = useConfirm();
  const pending = useGlobalPending();
  // 새로 넣는 줄의 id를 화면에서 정함 — 같은 내용이면 다시 눌러도·연결이 끊겨 자동으로 다시 보내도 같은 id라 두 번 들어가지 않음
  // (11/23 사용자 "저장을 두 번 누르거나 인터넷 연결이 끊겼다는 안내", lib/idempotentSave.ts). 저장이 끝나면 비움.
  const [newIdKeeper] = useState(() => createNewIdKeeper());
  // 고른 거래처에서 예전에 쓴 품목(11/26 사용자 요청 — 그 거래처 건만) — 품목 칸을 누르면 골라 쓰기, 금액은 자동으로 안 넣음. 줄마다
  // 거래처가 다를 수 있어서(11/27) 거래처 열쇠(등록 거래처 id·직접 입력 이름)마다 한 번씩 불러 둠(lib/transactionLines.ts의 clientHistoryKey).
  const itemHistoryListId = useId();
  const [historyByKey, setHistoryByKey] = useState<Record<string, ClientItemSuggestion[]>>({});
  const requestedHistoryKeys = useRef(new Set<string>());
  // 저장(거래 등록·수정 저장) 실패·확인 안내 — 저장 단추 바로 위에(휴대폰에선 폼이 길어 맨 위 안내가 화면 밖이라, 저장이 안 된 줄 모르고
  // 다시 누르는 일이 있었음). 맨 위 error는 영수증·엑셀 인식 안내.
  const [submitError, setSubmitError] = useState<string | null>(null);
  const clientNameSuggestions = Array.from(new Set([...clients.map((c) => c.name), ...rawClientNames])).sort((a, b) =>
    a.localeCompare(b, "ko")
  );

  const [values, setValues] = useState({
    trans_date: initial?.trans_date ?? todayString(),
    type: initial?.type ?? "매입",
    // 묶음 수정은 줄마다 자기 거래처·프로젝트·카테고리·결제수단을 들고 있어서 공통 칸은 비워 둠.
    client_id: isGroupEdit ? "" : initial?.client_id ?? "",
    client_name_raw: isGroupEdit ? "" : initial?.client_name_raw ?? "",
    project_id: isGroupEdit ? "" : initial?.project_id ?? "",
    category_id: isGroupEdit ? "" : initial?.category_id ?? "",
    payment_method_id: isGroupEdit ? "" : initial?.payment_method_id ?? "",
    tax_invoice_issued: groupFlags ? groupFlags.tax_invoice_issued : initial?.tax_invoice_issued ?? false,
    vat_included: groupFlags ? groupFlags.vat_included : initial?.vat_included ?? false,
    needs_classification: initial?.needs_classification ?? false,
    payment_type: initial?.payment_type ?? "immediate",
    note1: initial?.note1 ?? "",
    note2: initial?.note2 ?? "",
  });
  const [lineItems, setLineItems] = useState<LineItem[]>(
    isGroupEdit
      ? initialGroup!.map((t) => ({
          ...lineItemFromInitial(t),
          project_id: t.project_id ?? "",
          category_id: t.category_id ?? "",
          payment_method_id: t.payment_method_id ?? "",
          client_id: t.client_id ?? "",
          client_name_raw: t.client_name_raw ?? "",
          id: t.id,
          // 화면을 열 때는 카테고리를 안 바꿈 — 지금 거래처는 살펴본 것으로
          cat_mark: initialAutoMark(
            autoCategoryKey(t.type, clientHistoryKey({ client_id: t.client_id ?? "", client_name_raw: t.client_name_raw ?? "" }))
          ),
        }))
      : initial
        ? [lineItemFromInitial(initial)]
        : [emptyLineItem()]
  );
  // 카테고리 자동 선택(1/1 사용자 요청 "거래처 자유입력·선택 시 이전 카테고리를 기본 선택, 자동 지정 시 빨간 바탕 — 처음만", lib/autoCategory.ts):
  // 위쪽 카테고리 칸(품목 1줄)의 표시. 화면을 열 때는 지금 거래처를 살펴본 것으로(수정 화면을 열자마자 바꾸지 않게). 줄(2줄 이상)은 줄의 cat_mark.
  const [topCatMark, setTopCatMark] = useState<AutoCategoryMark>(() =>
    initialAutoMark(
      isGroupEdit
        ? null
        : autoCategoryKey(
            initial?.type ?? "매입",
            clientHistoryKey({ client_id: initial?.client_id ?? "", client_name_raw: initial?.client_name_raw ?? "" })
          )
    )
  );
  // 거래처 열쇠마다 구분별 가장 최근 거래 카테고리(예전 품목과 같이 불러옴)
  const [lastCategoryByKey, setLastCategoryByKey] = useState<Record<string, LastCategoryByType>>({});
  // 한 결제로 묶기 — 품목이 2줄 이상일 때. 사진을 여러 장 올리면 영수증이 따로라서 끔.
  const [groupPayment, setGroupPayment] = useState(true);
  // 여러 날짜에 같은 내용으로(11/23 사용자 요청) — 새로 등록할 때만, 달력에서 고른 날짜마다 같은 줄을 한 번에(lib/multiDate.ts)
  const [multiDate, setMultiDate] = useState(false);
  const [dates, setDates] = useState<string[]>([]);
  const [ocrExtracted, setOcrExtracted] = useState<Record<string, unknown> | null>(
    (initial?.ocr_extracted_raw as Record<string, unknown>) ?? null
  );
  const [preview, setPreview] = useState<string | null>(null);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [projectPopupIndex, setProjectPopupIndex] = useState<number | null>(null);
  useEscapeKey(projectPopupIndex !== null, () => setProjectPopupIndex(null));
  const inputClass = "rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none";
  // 품목이 2줄 이상이면 거래처·프로젝트·카테고리·결제수단은 줄마다(위쪽 칸은 숨김), 1줄이면 위쪽 칸 — lib/transactionLines.ts
  const perLine = lineItems.length > 1;
  const commons: LineCommons = {
    project_id: values.project_id,
    category_id: values.category_id,
    payment_method_id: values.payment_method_id,
    client_id: values.client_id,
    client_name_raw: values.client_name_raw,
  };
  // 줄마다 저장할 값 — 거래처·프로젝트·카테고리·결제수단(2줄 이상이면 줄 값)과 VAT·세금계산서(비과세 카테고리 줄은 위쪽 체크와 상관없이 끔)
  function lineValues(li: LineItem) {
    const own = resolveLineCommons(li, commons, perLine);
    return { ...values, ...own, ...lineTaxFlags(exemptCategory(own.category_id), values) };
  }
  const lineExempt = (li: LineItem) => exemptCategory(resolveLineCommons(li, commons, perLine).category_id);
  // 모든 줄이 비과세면 VAT·세금계산서 체크를 막음(1줄일 때는 그 카테고리 — 예전 그대로), 일부만 비과세면 그 줄만 빼고 저장
  const allExempt = lineItems.every(lineExempt);
  const someExempt = !allExempt && lineItems.some(lineExempt);
  const vatAppliesNow = lineItems.some((li) => lineValues(li).vat_included);
  // 실제 저장 시 각 줄마다 VAT를 반올림해서 더하는 computeAmounts와 동일한 방식으로 미리보기 합계를 계산.
  const grandTotal = lineItems.reduce((s, li) => {
    const base = Number(li.subtotal) || 0;
    const vat = lineValues(li).vat_included ? addedVat(base) : 0;
    return s + base + vat;
  }, 0);
  // 한 결제로 묶는데 줄마다 거래처·결제수단이 다르면 알림(따로 결제한 것일 수 있음 — 묶기는 그대로 둠)
  const mixedClients = perLine && distinctClientCount(lineItems) > 1;
  const mixedPaymentMethods = perLine && distinctPaymentMethodCount(lineItems) > 1;
  const mixedLabel =
    mixedClients && mixedPaymentMethods ? "거래처·결제수단이" : mixedClients ? "거래처가" : mixedPaymentMethods ? "결제수단이" : null;
  // 줄마다 거래처 열쇠(예전 품목 골라 쓰기) — 1줄이면 위쪽 거래처
  const lineHistoryKeys = lineItems.map((li) => clientHistoryKey(resolveLineCommons(li, commons, perLine)));
  const historyKeys = Array.from(new Set(lineHistoryKeys.filter((k): k is string => Boolean(k)))).sort();
  const historyKeysSig = historyKeys.join("\n");
  const historyListId = (key: string | null) =>
    key && historyByKey[key]?.length ? `${itemHistoryListId}-${historyKeys.indexOf(key)}` : undefined;
  const singleHistoryCount = !perLine && lineHistoryKeys[0] ? (historyByKey[lineHistoryKeys[0]]?.length ?? 0) : 0;
  const anyLineHistory = perLine && lineHistoryKeys.some((k) => Boolean(k && historyByKey[k]?.length));
  // 마이너스 줄(단수 조정·할인 — 11/14 사용자 요청 "실제 금액을 적고 마이너스로 빼려고")이 있으면 합계 옆에 표시
  const negativeLineCount = lineItems.filter((li) => (Number(li.subtotal) || 0) < 0).length;

  function set<K extends keyof typeof values>(key: K, v: (typeof values)[K]) {
    setValues((prev) => ({ ...prev, [key]: v }));
  }

  // 켜면 지금 날짜를 첫 날짜로, 끄면 고른 날짜 중 첫 날짜를 날짜 칸으로
  function toggleMultiDate(on: boolean) {
    if (on) setDates(values.trans_date ? [values.trans_date] : []);
    else if (dates[0]) set("trans_date", dates[0]);
    setMultiDate(on);
  }

  function handleCategorySelect(categoryId: string) {
    const exempt = isVatExemptCategory(expenseCategories.find((c) => c.id === categoryId));
    setValues((prev) => ({
      ...prev,
      category_id: categoryId,
      vat_included: exempt ? false : prev.vat_included,
      tax_invoice_issued: exempt ? false : prev.tax_invoice_issued,
    }));
  }

  // 위쪽 카테고리를 직접 고름 — 자동 표시(빨간 바탕)를 지움
  function pickTopCategory(categoryId: string) {
    handleCategorySelect(categoryId);
    setTopCatMark((m) => clearAutoMark(m));
  }
  const topAutoPicked = !perLine && isAutoPicked(topCatMark, values.category_id);

  function updateLineItem(i: number, patch: Partial<LineItem>) {
    setLineItems((prev) => prev.map((li, idx) => (idx === i ? { ...li, ...patch } : li)));
  }

  function handleLineQuantity(i: number, v: string) {
    setLineItems((prev) =>
      prev.map((li, idx) => {
        if (idx !== i) return li;
        const next = { ...li, quantity: v };
        if (v && li.unit_price) {
          const total = Number(v) * Number(li.unit_price);
          if (!Number.isNaN(total)) next.subtotal = String(total);
        }
        return next;
      })
    );
  }

  // 줄의 + / − 바꾸기 — 소계(와 단가가 있으면 단가도)의 부호를 뒤집음. 휴대폰 숫자 자판에는 "-"가 없어서 버튼으로. 빈 소계에서
  // 누르면 "-"만 들어가 그다음 친 숫자가 마이너스가 됨.
  function toggleLineSign(i: number) {
    const flip = (raw: string) => (raw.startsWith("-") ? raw.slice(1) : `-${raw}`);
    setLineItems((prev) =>
      prev.map((li, idx) =>
        idx !== i ? li : { ...li, subtotal: flip(li.subtotal), unit_price: li.unit_price ? flip(li.unit_price) : li.unit_price }
      )
    );
  }

  function handleLineUnitPrice(i: number, v: string) {
    setLineItems((prev) =>
      prev.map((li, idx) => {
        if (idx !== i) return li;
        const next = { ...li, unit_price: v };
        if (li.quantity && v) {
          const total = Number(li.quantity) * Number(v);
          if (!Number.isNaN(total)) next.subtotal = String(total);
        }
        return next;
      })
    );
  }

  // 줄 수가 바뀌는 곳(추가·삭제·OCR·엑셀)은 모두 이걸로 — 줄마다/공통 프로젝트·카테고리·결제수단을 splitLineCommons 규칙대로.
  // common: 지금 공통 칸(OCR·엑셀처럼 기다렸다가 바꾸는 곳은 latest에서 읽은 값).
  // 카테고리 자동 표시(빨간 바탕)도 카테고리를 따라 옮김(lib/autoCategory.ts의 carryAutoMarks). prevLines·commonMark: 기다렸다가 바꾸는 곳은 latest.
  function applyLines(
    next: LineItem[],
    common: LineCommons = commons,
    prevLines: LineItem[] = lineItems,
    commonMark: AutoCategoryMark = topCatMark
  ) {
    const r = splitLineCommons(next, common);
    const m = carryAutoMarks({ wasPerLine: prevLines.length > 1, next, common, commonMark, split: r });
    setLineItems(m.lines);
    setValues((prev) => ({ ...prev, ...r.common }));
    setTopCatMark(m.commonMark);
  }

  // OCR·엑셀 인식을 기다리는 몇 초 사이에 품목 줄·프로젝트를 고쳐도 인식 결과가 그 내용을 덮어쓰지 않게, 기다린 뒤에는
  // 화면을 연 때의 값이 아니라 지금 값을 읽는다.
  const latest = useRef({ lineItems, commons, topCatMark });
  useEffect(() => {
    latest.current = { lineItems, commons, topCatMark };
  });

  function addLineItem() {
    // 새 줄은 바로 윗줄 프로젝트·카테고리·결제수단으로 시작 — 묶음 수정에서 새 줄이 일반경비로 들어가던 것.
    const last = lineItems[lineItems.length - 1];
    const from = last ? resolveLineCommons(last, commons, perLine) : EMPTY_LINE_COMMONS;
    // 카테고리 자동 표시도 옮겨 적은 칸을 따라(1줄이면 위쪽 칸, 여러 줄이면 윗줄)
    const mark = perLine ? last?.cat_mark : topCatMark;
    applyLines([...lineItems, { ...emptyLineItem(), ...from, cat_mark: mark }]);
  }

  function removeLineItem(i: number) {
    applyLines(lineItems.filter((_, idx) => idx !== i));
  }

  // 거래처마다 한 번씩 예전 품목을 불러 둠 — 등록 거래처는 바로, 직접 입력 이름은 치는 동안 0.4초 쉬면(치는 중 글자마다 부르지 않게).
  // 거래처별로 따로 담아서 늦게 온 결과가 다른 거래처 목록을 덮지 않음.
  useEffect(() => {
    const keys = historyKeysSig ? historyKeysSig.split("\n") : [];
    const timers = keys
      .filter((key) => !requestedHistoryKeys.current.has(key))
      .map((key) =>
        setTimeout(
          async () => {
            requestedHistoryKeys.current.add(key);
            try {
              const result = await loadClientItemHistory(clientHistoryQuery(key));
              setHistoryByKey((prev) => ({ ...prev, [key]: result.items }));
              const lastCategory = result.lastCategory;
              if (lastCategory) setLastCategoryByKey((prev) => ({ ...prev, [key]: lastCategory }));
            } catch {
              // 고르기 목록은 거들 뿐 — 못 불러오면 그냥 빈 목록(직접 쓰면 됨), 다음에 다시 시도
              requestedHistoryKeys.current.delete(key);
            }
          },
          key.startsWith("id:") ? 0 : 400
        )
      );
    return () => timers.forEach(clearTimeout);
  }, [historyKeysSig]);

  // 카테고리 자동 선택(lib/autoCategory.ts) — 거래처·구분이 바뀌거나 그 거래처의 최근 카테고리를 불러오면 빈 카테고리 칸에 거래처 기본 카테고리
  // (먼저)·같은 구분 최근 거래 카테고리를 고르고 빨간 바탕. 직접 고른 칸은 안 바꿈, 같은 거래처는 다시 안 살펴서 반복되지 않음.
  const validCategoryIds = useMemo(() => new Set(expenseCategories.map((c) => c.id)), [expenseCategories]);
  const lineKeysSig = lineHistoryKeys.map((k) => k ?? "").join("\n");
  useEffect(() => {
    const keys = lineKeysSig.split("\n").map((k) => k || null);
    const suggestionFor = (clientKey: string | null): CategorySuggestion => {
      const clientId = clientKey?.startsWith("id:") ? clientKey.slice(3) : null;
      return categorySuggestion({
        clientKey,
        type: values.type,
        clientDefault: clientId ? clients.find((c) => c.id === clientId)?.default_category_id : null,
        last: clientKey ? lastCategoryByKey[clientKey] : undefined,
        validIds: validCategoryIds,
      });
    };
    if (!perLine) {
      const clientKey = keys[0] ?? null;
      const step = stepAutoCategory(topCatMark, autoCategoryKey(values.type, clientKey), suggestionFor(clientKey), values.category_id);
      if (!step) return;
      const expected = values.category_id;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 거래처·구분·불러온 카테고리가 바뀐 뒤 한 번만 맞춤(같은 열쇠는 다시 안 바꿈)
      setTopCatMark(step.mark);
      if (step.category !== expected) {
        // 비과세 카테고리면 VAT·세금계산서를 끔(직접 고를 때와 같게 — handleCategorySelect)
        const exempt = isVatExemptCategory(expenseCategories.find((c) => c.id === step.category));
        setValues((prev) =>
          prev.category_id !== expected
            ? prev
            : {
                ...prev,
                category_id: step.category,
                vat_included: exempt ? false : prev.vat_included,
                tax_invoice_issued: exempt ? false : prev.tax_invoice_issued,
              }
        );
      }
      return;
    }
    const steps = lineItems.map((li, i) => {
      const clientKey = keys[i] ?? null;
      return stepAutoCategory(li.cat_mark ?? NO_AUTO_MARK, autoCategoryKey(values.type, clientKey), suggestionFor(clientKey), li.category_id);
    });
    if (steps.every((st) => st === null)) return;
    const snapshot = lineItems;
    setLineItems((prev) =>
      prev !== snapshot ? prev : prev.map((li, i) => (steps[i] ? { ...li, category_id: steps[i]!.category, cat_mark: steps[i]!.mark } : li))
    );
  }, [
    lineKeysSig,
    perLine,
    lineItems,
    topCatMark,
    values.type,
    values.category_id,
    clients,
    lastCategoryByKey,
    validCategoryIds,
    expenseCategories,
  ]);

  // 위쪽 등록 거래처(1줄일 때) — 거래처 기본 품목은 첫 줄에(예전 그대로). 기본 카테고리는 카테고리 자동 선택이 빈 칸에만 고름(1/1 — 예전엔 고른
  // 카테고리를 덮어씀, 사용자 결정 "비어 있을 때만")
  function handleClientSelect(clientId: string) {
    const client = clients.find((c) => c.id === clientId);
    set("client_id", clientId);
    if (client?.default_item_name) {
      setLineItems((prev) =>
        prev.map((li, idx) => (idx === 0 ? { ...li, item_name: client.default_item_name as string } : li))
      );
    }
  }

  // 줄 거래처 칸(2줄 이상) — 등록 거래처 이름과 똑같으면 등록 거래처, 아니면 직접 입력 이름(lib/transactionLines.ts). 등록 거래처가 되면
  // 그 거래처 기본 품목·카테고리를 그 줄 빈칸에만.
  function handleLineClient(i: number, text: string) {
    const pair = clientPairFromText(text, clients);
    setLineItems((prev) =>
      prev.map((li, idx) => {
        if (idx !== i) return li;
        const next = { ...li, ...pair };
        return pair.client_id ? fillClientDefaults(next, clients.find((c) => c.id === pair.client_id)) : next;
      })
    );
  }

  // 칸에서 벗어날 때 — 앞뒤 빈칸 정리, 등록 거래처 이름과 같으면 등록 거래처로
  function settleLineClient(i: number) {
    setLineItems((prev) =>
      prev.map((li, idx) => {
        if (idx !== i) return li;
        const pair = settleClientPair(li, clients);
        if (pair.client_id === li.client_id && pair.client_name_raw === li.client_name_raw) return li;
        const next = { ...li, ...pair };
        return pair.client_id && !li.client_id ? fillClientDefaults(next, clients.find((c) => c.id === pair.client_id)) : next;
      })
    );
  }

  // 큰 사진은 줄여서 보내고(서버 한도 4.5MB), 실패하면 그 이유(크기·인식 오류)를 돌려줌 — lib/postFileToApi.ts.
  async function ocrOneFile(file: File): Promise<{ extracted: Record<string, unknown> | null; error: string | null }> {
    const { json, error } = await postFileToApi("/api/ocr", file, { downscaleImages: true });
    const extracted = json?.extracted;
    return {
      extracted: extracted && typeof extracted === "object" ? (extracted as Record<string, unknown>) : null,
      error,
    };
  }

  async function handleImageOrPdfFiles(files: File[]) {
    if (files.length > 1) setGroupPayment(false);
    const firstImage = files.find((f) => f.type.startsWith("image/"));
    setPreview(firstImage ? URL.createObjectURL(firstImage) : null);
    setOcrLoading(true);
    setError(null);
    try {
      const results = await Promise.all(files.map((f) => ocrOneFile(f)));
      const valid = results.map((r) => r.extracted).filter((r): r is NonNullable<typeof r> => r !== null);
      const failures = results.filter((r) => r.extracted === null);
      const firstError = failures.find((r) => r.error)?.error ?? null;
      if (valid.length === 0) {
        setError(firstError ?? "인식된 항목이 없습니다.");
        return;
      }
      // 여러 장 중 일부만 실패하면 인식된 것은 채우고 몇 장이 빠졌는지 알림.
      if (failures.length > 0) {
        setError(`${files.length}장 중 ${failures.length}장은 인식하지 못했습니다${firstError ? `: ${firstError}` : "."}`);
      }
      setOcrExtracted(valid[0]);
      const updated = [...latest.current.lineItems];
      valid.forEach((ex, idx) => {
        // 영수증마다 읽은 카테고리를 그 줄에(1줄이면 applyLines가 위쪽 카테고리 칸으로 옮김, 못 읽으면 지금 값 그대로)
        const matched = expenseCategories.find((c) => c.name === ex.category);
        const patch = {
          item_name: (ex.item_name as string) ?? "",
          quantity: ex.quantity != null ? String(ex.quantity) : "",
          unit_price: ex.unit_price != null ? String(ex.unit_price) : "",
          subtotal: ex.amount != null ? String(ex.amount) : "",
          ...(matched ? { category_id: matched.id } : {}),
        };
        if (idx < updated.length) updated[idx] = { ...updated[idx], ...patch };
        else updated.push({ ...emptyLineItem(), ...patch });
      });
      // 여러 줄이면 영수증마다 읽은 거래처 이름을 그 줄에(직접 입력 이름 — 1줄이면 아래에서 위쪽 자유 입력 칸에, 예전 그대로)
      const manyLines = updated.length > 1;
      if (manyLines) {
        valid.forEach((ex, idx) => {
          const name = typeof ex.client_name === "string" ? ex.client_name : "";
          if (name) updated[idx] = { ...updated[idx], client_id: "", client_name_raw: name };
        });
      }
      applyLines(updated, latest.current.commons, latest.current.lineItems, latest.current.topCatMark);
      const ex = valid[0];
      // 1줄이고 비과세 카테고리면 VAT·세금계산서 체크를 끔(예전 그대로) — 여러 줄이면 비과세 줄만 저장할 때 끔
      const ocrExempt = updated.length === 1 && isVatExemptCategory(expenseCategories.find((c) => c.name === ex.category));
      setValues((prev) => ({
        ...prev,
        trans_date: (ex.trans_date as string) ?? prev.trans_date,
        // AI가 영수증에서 추정한 VAT 여부는 신뢰하지 않고, 항상 사용자가 직접 체크하게 둠.
        vat_included: ocrExempt ? false : prev.vat_included,
        tax_invoice_issued: ocrExempt ? false : prev.tax_invoice_issued,
        ...(manyLines ? {} : { client_name_raw: (ex.client_name as string) ?? prev.client_name_raw }),
      }));
    } catch {
      setError("OCR 인식 중 오류가 발생했습니다.");
    } finally {
      setOcrLoading(false);
    }
  }

  async function handleExcelFile(file: File) {
    setPreview(null);
    setOcrLoading(true);
    setError(null);
    try {
      const { json, error: uploadError } = await postFileToApi("/api/transactions-excel", file);
      if (uploadError || !json) {
        setError(uploadError ?? "엑셀을 읽지 못했습니다.");
        return;
      }
      type ExcelRow = {
        trans_date?: string;
        type?: string;
        client_name?: string;
        project_name?: string;
        item_name?: string;
        category_name?: string;
        quantity?: number | null;
        unit_price?: number | null;
        amount?: number;
        payment_method_name?: string;
        payment_type?: string;
        tax_invoice_issued?: boolean;
        note1?: string;
        note2?: string;
      };
      const rows = (json.rows ?? []) as ExcelRow[];
      if (rows.length === 0) {
        setError("엑셀에서 항목을 인식하지 못했습니다.");
        return;
      }

      // 엑셀 줄마다 카테고리·결제수단(11/27 — 줄마다 고를 수 있게 되면서). 빈 칸이면 지금 위쪽 칸 값(applyLines), 1줄이면 위쪽 칸으로.
      const categoryNamed = (name?: string) => (name ? expenseCategories.find((c) => c.name === name) : undefined);
      const methodNamed = (name?: string) => (name ? paymentMethods.find((pm) => pm.name === name) : undefined);
      // 거래처: 등록 거래처 이름과 같으면 등록 거래처, 아니면 직접 입력 이름(예전엔 첫 줄 거래처만 위쪽 칸에)
      const clientNamed = (name?: string) => {
        const matched = name ? clients.find((c) => c.name === name) : undefined;
        return matched ? { client_id: matched.id, client_name_raw: "" } : { client_id: "", client_name_raw: name ?? "" };
      };
      applyLines(
        rows.map((r) => ({
          item_name: r.item_name ?? "",
          quantity: r.quantity != null ? String(r.quantity) : "",
          unit_price: r.unit_price != null ? String(r.unit_price) : "",
          subtotal: r.amount != null ? String(r.amount) : "",
          project_id: (r.project_name && projects.find((p) => p.name === r.project_name)?.id) || "",
          category_id: categoryNamed(r.category_name)?.id ?? "",
          payment_method_id: methodNamed(r.payment_method_name)?.id ?? "",
          ...clientNamed(r.client_name),
        })),
        latest.current.commons,
        latest.current.lineItems,
        latest.current.topCatMark
      );

      const first = rows[0];
      // 1줄이고 비과세 카테고리면 세금계산서를 끔(예전 그대로) — 여러 줄이면 비과세 줄만 저장할 때 끔
      const catExempt = rows.length === 1 && isVatExemptCategory(categoryNamed(first.category_name));
      setValues((prev) => ({
        ...prev,
        trans_date: first.trans_date ?? prev.trans_date,
        type: first.type === "매출" || first.type === "매입" ? first.type : prev.type,
        payment_type: first.payment_type === "credit" ? "credit" : "immediate",
        tax_invoice_issued: catExempt ? false : Boolean(first.tax_invoice_issued),
        note1: first.note1 ?? prev.note1,
        note2: first.note2 ?? prev.note2,
      }));
    } catch {
      setError("엑셀 인식 중 오류가 발생했습니다.");
    } finally {
      setOcrLoading(false);
    }
  }

  async function handleFiles(fileList: FileList) {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    if (files.length === 1 && /\.(xlsx|xls)$/i.test(files[0].name)) {
      await handleExcelFile(files[0]);
    } else {
      await handleImageOrPdfFiles(files);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    // "-"만 있는 줄(마이너스 버튼만 누르고 숫자를 안 친 줄)은 빈 줄과 같게
    const validItems = lineItems.filter((li) => li.subtotal && li.subtotal !== "-");
    if (validItems.length === 0) {
      setSubmitError("최소 한 개 항목의 소계(금액)를 입력해주세요.");
      return;
    }

    // 묶음 수정에서 지운 줄(금액을 비운 줄 포함)은 저장할 때 그 거래를 삭제.
    const removedIds = isGroupEdit
      ? initialGroup!.map((t) => t.id).filter((id) => !validItems.some((li) => li.id === id))
      : [];
    const willGroup = groupingReady && groupPayment && validItems.length > 1;
    const multi = multiDate && !initial;
    if (multi && dates.length === 0) {
      setSubmitError("등록할 날짜를 달력에서 하나 이상 골라 주세요.");
      return;
    }
    if (multi && dates.length > MAX_MULTI_DATES) {
      setSubmitError(`한 번에 ${MAX_MULTI_DATES}일까지 등록할 수 있습니다.`);
      return;
    }
    const confirmMessage = multi
      ? `같은 내용을 ${dates.length}개 날짜에 등록하시겠습니까?\n${multiDateLabel(dates)}\n날짜마다 ${validItems.length}건 · 모두 ${
          dates.length * validItems.length
        }건 · 합계 ${formatWon(grandTotal * dates.length)}${willGroup ? "\n(날짜마다 한 결제로 묶음)" : ""}`
      : isGroupEdit
      ? `수정 내용을 저장하시겠습니까?${removedIds.length > 0 ? ` (줄 ${removedIds.length}개 삭제)` : ""}`
      : initial
        ? "수정 내용을 저장하시겠습니까?"
        : `이 거래를 등록하시겠습니까? (${validItems.length}건${willGroup ? " · 한 결제로 묶음" : ""})`;
    if (!(await confirm(confirmMessage))) return;
    setSubmitError(null);

    // 줄마다 lineValues — 비과세 카테고리 줄은 체크박스 state가(예전 데이터 등으로) true로 남아있어도 무조건 무시(lineTaxFlags) —
    // 화면에서 비활성화만 하고 state는 안 건드렸던 게 "체크 안 보이는데 10%가 붙는" 원인이었음.
    function buildRow(li: LineItem): BulkTransactionInput {
      const v = lineValues(li);
      return {
        trans_date: v.trans_date,
        type: v.type,
        client_id: v.client_id || null,
        client_name_raw: v.client_name_raw || null,
        project_id: v.project_id || null,
        item_name: li.item_name || null,
        category_id: v.category_id || null,
        quantity: li.quantity ? Number(li.quantity) : null,
        unit_price: li.unit_price ? Number(li.unit_price) : null,
        payment_method_id: v.payment_method_id || null,
        payment_type: v.payment_type,
        tax_invoice_issued: v.tax_invoice_issued,
        vat_included: v.vat_included,
        needs_classification: v.needs_classification,
        amount: Number(li.subtotal) || 0,
        note1: v.note1 || null,
        note2: v.note2 || null,
        ...(sendTrip ? { is_trip_expense: tripExpense } : {}),
      };
    }

    async function saveSingle(li: LineItem, id?: string) {
      const fd = new FormData();
      if (id) fd.append("id", id);
      // 줄이 2개인데 한 줄만 금액이 있을 때도 그 줄의 카테고리·결제수단으로(lineValues)
      Object.entries(lineValues(li)).forEach(([k, v]) => {
        if (k === "vat_included" || k === "tax_invoice_issued" || k === "needs_classification") {
          if (v) fd.append(k, "on");
        } else {
          fd.append(k, String(v));
        }
      });
      fd.append("item_name", li.item_name);
      fd.append("quantity", li.quantity);
      fd.append("unit_price", li.unit_price);
      fd.append("amount", li.subtotal);
      fd.append("is_verified_ai", "on");
      fd.append("ocr_extracted_raw", ocrExtracted ? JSON.stringify(ocrExtracted) : "");
      if (sendTrip) {
        fd.append("is_trip_expense__shown", "1");
        if (tripExpense) fd.append("is_trip_expense", "on");
      }
      if (id) return pending.run(() => action(fd));
      // 새 등록 — 화면에서 정한 id로(이미 들어갔으면 서버가 다시 넣지 않음) → 연결이 끊기면 자동으로 다시 보냄
      fd.append(NEW_ID_FIELD, newIdKeeper.idsFor({ kind: "single", row: buildRow(li) }, 1)[0]);
      return pending.run(() => action(fd), { retry: true });
    }

    // 새로 넣는 여러 줄 — 같은 내용이면 같은 id(lib/idempotentSave.ts), 연결이 끊기면 자동으로 다시 보냄
    function bulkInsert(rows: BulkTransactionInput[], options: Parameters<typeof bulkImportTransactions>[1], kind: string) {
      const ids = newIdKeeper.idsFor({ kind, rows, options }, rows.length);
      const withIds = rows.map((r, i) => ({ ...r, new_id: ids[i] }));
      return pending.run(() => bulkImportTransactions(withIds, options), { retry: true });
    }

    if (multi) {
      // 여러 날짜 — 날짜마다 같은 줄들을 한 번에(한 결제로 묶기는 날짜마다, 날짜가 다르면 다른 결제)
      const rows = multiDateRows(dates, validItems, (li, date) => ({ ...buildRow(li), trans_date: date }));
      const result = await bulkInsert(rows, { groupPerDate: willGroup }, "multiDate");
      if (result?.error) {
        setSubmitError(result.error);
        return;
      }
      leaveAfterSave();
      return;
    }

    if (isGroupEdit) {
      // 한 결제로 묶인 줄 전체 수정 — 원래 줄은 수정, 새 줄은 같은 묶음으로 추가, 지운 줄은 삭제.
      const result = await pending.run(() =>
        saveTransactionGroup({
          groupId: initial!.payment_group_id!,
          lines: validItems.map((li) => ({ ...buildRow(li), id: li.id })),
          removedIds,
          keepGroup: groupPayment,
        })
      );
      if (result?.error) {
        setSubmitError(result.error);
        return;
      }
    } else if (validItems.length === 1) {
      const result = await saveSingle(validItems[0], initial?.id);
      if (result?.error) {
        setSubmitError(result.error);
        return;
      }
    } else if (!initial) {
      // 신규 등록, 여러 줄 → 전부 새 거래로 일괄 등록(한 결제로 묶기를 켜면 같은 묶음 번호).
      const result = await bulkInsert(validItems.map(buildRow), { group: willGroup }, "lines");
      if (result?.error) {
        setSubmitError(result.error);
        return;
      }
    } else {
      // 기존 거래 수정 중 줄을 추가한 경우 → 첫 줄은 원래 거래를 그대로 업데이트하고,
      // 나머지 줄은 새 거래로 추가해서 "하나였던 거래를 여러 건으로 분할".
      const [first, ...rest] = validItems;
      const firstResult = await saveSingle(first, initial.id);
      if (firstResult?.error) {
        setSubmitError(firstResult.error);
        return;
      }
      if (rest.length > 0) {
        const bulkResult = await bulkInsert(rest.map(buildRow), willGroup ? { joinGroupOf: initial.id } : {}, `split:${initial.id}`);
        if (bulkResult?.error) {
          setSubmitError(bulkResult.error);
          return;
        }
      }
    }

    leaveAfterSave();
  }

  // 저장 뒤 — 팝업이면 닫기(저장 동작이 revalidatePath를 불러서 뒤로 가도 새 자료로 그려짐), 화면이면 목록으로 이동.
  function leaveAfterSave() {
    newIdKeeper.reset();
    if (asPopup) {
      closePopup(router, redirectTo);
      return;
    }
    router.push(redirectTo, { scroll: false });
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-3 font-semibold text-slate-900">영수증 업로드 (선택, AI 자동 인식)</h2>
        <p className="mb-2 text-xs text-slate-400">
          사진(여러 장 선택 시 장당 한 줄씩 등록)·PDF는 AI가 읽고, 엑셀(여러 품목 정리본)은 첫 줄 머리글(품목·수량·단가·
          총금액 등)로 읽어서 자동으로 항목을 채워줘요. 사진/PDF 원본은 저장되지 않으니 직접 보관해주세요.
        </p>
        <input
          type="file"
          accept="image/*,application/pdf,.xlsx,.xls"
          multiple
          onChange={(e) => e.target.files && handleFiles(e.target.files)}
          className="text-sm"
        />
        {ocrLoading && <p className="mt-2 text-sm text-slate-500">영수증을 인식하는 중입니다...</p>}
        {preview && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="영수증 미리보기" className="mt-3 max-h-64 rounded-lg border border-slate-200" />
        )}
      </div>

      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:grid-cols-2 lg:grid-cols-3">
        <Field label="날짜" required>
          {multiDate ? (
            <p className="rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-600">
              {dates.length > 0 ? `${multiDateLabel(dates, 3)} (${dates.length}일)` : "아래 달력에서 날짜를 고르세요"}
            </p>
          ) : (
            <input
              type="date"
              required
              value={values.trans_date}
              onChange={(e) => set("trans_date", e.target.value)}
              className={inputClass}
            />
          )}
          {!initial && (
            <label className="flex w-fit cursor-pointer items-center gap-1.5 text-xs text-slate-600">
              <input
                type="checkbox"
                checked={multiDate}
                onChange={(e) => toggleMultiDate(e.target.checked)}
                className="h-3.5 w-3.5"
              />
              여러 날짜에 같은 내용으로
            </label>
          )}
        </Field>
        {multiDate && (
          <div className="sm:col-span-2 lg:col-span-3">
            <p className="mb-1.5 text-xs text-slate-500">
              날짜를 눌러 고르세요(다시 누르면 빠짐, ◀ ▶로 다른 달). 아래 내용이 고른 날짜마다 한 건씩 등록됩니다.
            </p>
            <MultiDatePicker dates={dates} onChange={setDates} />
          </div>
        )}
        <Field label="구분">
          <select value={values.type} onChange={(e) => set("type", e.target.value as "매입" | "매출")} className={inputClass}>
            <option value="매입">매입</option>
            <option value="매출">매출</option>
          </select>
        </Field>
        {perLine ? (
          <Field label="거래처">
            <PerLineNote />
          </Field>
        ) : (
          <>
            <Field label="거래처 (등록됨)">
              <select value={values.client_id} onChange={(e) => handleClientSelect(e.target.value)} className={inputClass}>
                <option value="">선택 안함</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="거래처 (자유 입력)">
              <input
                list="client-name-suggestions"
                value={values.client_name_raw}
                onChange={(e) => set("client_name_raw", e.target.value)}
                placeholder="예: 온라인, 화성"
                className={inputClass}
              />
            </Field>
          </>
        )}
        <datalist id="client-name-suggestions">
          {clientNameSuggestions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>
        <div className="flex flex-col gap-1">
          {perLine ? (
            <>
              <span className="text-xs font-medium text-slate-500">프로젝트</span>
              <PerLineNote />
            </>
          ) : (
            <ProjectPicker
              sites={sites}
              projects={projects}
              value={values.project_id}
              onChange={(v) => set("project_id", v)}
            />
          )}
          {values.type === "매출" && (
            <p className="text-xs text-slate-400">
              기성금·잔금 매출은 프로젝트를 꼭 선택하세요 — 받은 만큼 대시보드 예상 미수액에서 빠져요.
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs font-medium text-slate-500">분류 상태</label>
          <label
            className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              values.needs_classification
                ? "bg-green-600 text-white"
                : "border border-slate-300 text-slate-600 hover:bg-slate-50"
            }`}
          >
            <input
              type="checkbox"
              checked={values.needs_classification}
              onChange={(e) => set("needs_classification", e.target.checked)}
              className="h-4 w-4"
            />
            분류 대기 중
          </label>
        </div>
        {tripReady && values.type === "매입" && (
          <div className="flex flex-col gap-1">
            <label className="text-xs font-medium text-slate-500">출장비</label>
            <label
              className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                tripExpense ? "bg-emerald-700 text-white" : "border border-slate-300 text-slate-600 hover:bg-slate-50"
              }`}
            >
              <input
                type="checkbox"
                checked={tripExpense}
                onChange={(e) => {
                  setTripExpense(e.target.checked);
                  setTripTouched(true);
                }}
                className="h-4 w-4"
              />
              출장비
            </label>
            {tripMixed && !tripTouched && (
              <p className="text-xs text-slate-500">묶음 중 일부 줄만 출장비 — 그대로 두면 줄마다 그대로, 누르면 모든 줄이 같이 바뀜</p>
            )}
          </div>
        )}
        <Field label="카테고리">
          {perLine ? (
            <PerLineNote />
          ) : (
            <>
              <select
                value={values.category_id}
                onChange={(e) => pickTopCategory(e.target.value)}
                className={inputClass}
                style={topAutoPicked ? AUTO_PICK_STYLE : undefined}
                title={topAutoPicked ? AUTO_PICK_TITLE : undefined}
              >
                <option value="" style={OPTION_STYLE}>
                  선택 안함
                </option>
                {expenseCategories.map((c) => (
                  <option key={c.id} value={c.id} style={{ ...OPTION_STYLE, color: resolveCategoryColor(c) }}>
                    {c.name}
                  </option>
                ))}
              </select>
              {topAutoPicked && (
                <span className="text-xs font-medium text-red-600">
                  {topCatMark.from === "default" ? "거래처 기본 카테고리로 자동 선택" : "지난 거래 카테고리로 자동 선택"}
                </span>
              )}
            </>
          )}
        </Field>
        <Field label="결제 시점">
          <select
            value={values.payment_type}
            onChange={(e) => set("payment_type", e.target.value as "immediate" | "credit")}
            className={inputClass}
          >
            <option value="immediate">즉시결제</option>
            <option value="credit">외상</option>
          </select>
        </Field>
        <Field label="결제수단">
          {perLine ? (
            <PerLineNote />
          ) : (
            <select
              value={values.payment_method_id}
              onChange={(e) => set("payment_method_id", e.target.value)}
              className={`${inputClass} bg-red-600 text-white`}
              disabled={values.payment_type === "credit"}
            >
              <option value="">{values.payment_type === "credit" ? "정산 시 지정" : "선택 안함"}</option>
              {paymentMethods.map((pm) => (
                <option key={pm.id} value={pm.id} style={paymentMethodColorStyle(pm)}>
                  {pm.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <label className="flex items-start gap-2 pt-5 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={allExempt ? false : values.vat_included}
            disabled={allExempt}
            onChange={(e) => set("vat_included", e.target.checked)}
            className="mt-0.5 h-4 w-4 disabled:cursor-not-allowed disabled:opacity-50"
          />
          <span>
            10% VAT 추가
            <span className="block text-xs text-slate-400">
              {someExempt ? "(비과세 카테고리 줄은 빼고 10% 합산)" : "(총 합계에 10% 합산 / 체크 해제 시 합산 안함)"}
            </span>
          </span>
        </label>
        <label className="flex items-center gap-2 pt-5 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={allExempt ? false : values.tax_invoice_issued}
            disabled={allExempt}
            onChange={(e) => set("tax_invoice_issued", e.target.checked)}
            className="h-4 w-4 disabled:cursor-not-allowed disabled:opacity-50"
          />
          세금계산서 발행
          {allExempt && <span className="text-xs text-slate-400">(비과세 카테고리라 선택 불가)</span>}
          {someExempt && <span className="text-xs text-slate-400">(비과세 줄은 빼고)</span>}
        </label>
        <Field label="메모1">
          <input value={values.note1} onChange={(e) => set("note1", e.target.value)} className={inputClass} />
        </Field>
        <Field label="메모2">
          <input value={values.note2} onChange={(e) => set("note2", e.target.value)} className={inputClass} />
        </Field>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">품목</h2>
          <button
            type="button"
            onClick={addLineItem}
            className="text-xs font-medium text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-900"
          >
            + 물품 종류 추가
          </button>
        </div>
        {singleHistoryCount > 0 && (
          <p className="mb-2 text-xs text-slate-500">
            이 거래처에서 쓴 품목 {singleHistoryCount}개 — 품목칸을 누르면 골라 쓸 수 있어요(금액은 직접 입력).
          </p>
        )}
        {anyLineHistory && (
          <p className="mb-2 text-xs text-slate-500">품목칸을 누르면 그 줄 거래처에서 쓴 품목을 골라 쓸 수 있어요(금액은 직접 입력).</p>
        )}
        {historyKeys.map((key, idx) =>
          historyByKey[key]?.length ? (
            <datalist key={key} id={`${itemHistoryListId}-${idx}`}>
              {historyByKey[key].map((h) => (
                <option key={h.name} value={h.name} label={suggestionLabel(h)} />
              ))}
            </datalist>
          ) : null
        )}
        {isGroupEdit ? (
          <p className="mb-2 text-xs text-slate-400">
            한 결제로 묶인 {initialGroup!.length}줄을 함께 수정해요. 줄을 지우거나 소계를 비우면 저장할 때 그 거래가 삭제돼요.
          </p>
        ) : (
          initial && (
            <p className="mb-2 text-xs text-slate-400">
              줄을 추가하면 저장 시 첫 줄은 이 거래를 수정하고, 나머지 줄은 새 거래로 분리돼요 (계산서 1건이 여러
              프로젝트에 걸칠 때).
              {partOfGroup && " 이 거래는 한 결제로 묶여 있지만 줄마다 날짜·결제 시점·메모 등이 달라 이 줄만 수정해요."}
            </p>
          )
        )}

        <div className="space-y-3">
          {lineItems.map((li, i) => {
            const resolvedProjectId = li.project_id || values.project_id;
            const resolvedProject = projects.find((p) => p.id === resolvedProjectId);
            const isOverride = Boolean(li.project_id);
            // 비과세 카테고리 줄인데 위쪽 VAT·세금계산서가 켜져 있으면 이 줄은 빼고 저장한다고 알림
            const exemptNote = perLine && lineExempt(li) && (values.vat_included || values.tax_invoice_issued);
            const lineAutoPicked = perLine && isAutoPicked(li.cat_mark, li.category_id);
            return (
              <div key={i} className="rounded-xl border border-slate-200 p-3">
                <div className="mb-2 flex items-center gap-2">
                  <span className="shrink-0 text-xs font-medium text-slate-400">#{i + 1}</span>
                  <input
                    value={li.item_name}
                    onChange={(e) => updateLineItem(i, { item_name: e.target.value })}
                    placeholder="품목명"
                    list={historyListId(lineHistoryKeys[i])}
                    autoComplete="off"
                    className={`${inputClass} min-w-0 flex-1`}
                  />
                  {lineItems.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeLineItem(i)}
                      className="shrink-0 text-xs text-red-500 hover:text-red-700"
                    >
                      삭제
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {perLine && (
                    <div className="flex min-w-0 flex-col gap-1">
                      <span className="text-xs font-medium text-slate-500">거래처</span>
                      <input
                        list="client-name-suggestions"
                        value={lineClientText(li, clients)}
                        onChange={(e) => handleLineClient(i, e.target.value)}
                        onBlur={() => settleLineClient(i)}
                        placeholder="등록·직접 입력"
                        autoComplete="off"
                        aria-label={`${i + 1}번째 줄 거래처`}
                        className={`${inputClass} w-full min-w-0`}
                      />
                    </div>
                  )}
                  <div className="flex min-w-0 flex-col gap-1">
                    <span className="text-xs font-medium text-slate-500">프로젝트</span>
                    <button
                      type="button"
                      onClick={() => setProjectPopupIndex(i)}
                      className={`${inputClass} truncate text-left`}
                    >
                      {resolvedProject ? resolvedProject.name : "일반경비"}
                      {!isOverride && lineItems.length === 1 && <span className="text-slate-400"> (공통)</span>}
                    </button>
                  </div>
                  {perLine && (
                    <>
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="text-xs font-medium text-slate-500">카테고리</span>
                        <select
                          value={li.category_id}
                          onChange={(e) => updateLineItem(i, { category_id: e.target.value, cat_mark: clearAutoMark(li.cat_mark) })}
                          aria-label={`${i + 1}번째 줄 카테고리`}
                          className={`${inputClass} w-full min-w-0`}
                          style={lineAutoPicked ? AUTO_PICK_STYLE : undefined}
                          title={lineAutoPicked ? AUTO_PICK_TITLE : undefined}
                        >
                          <option value="" style={OPTION_STYLE}>
                            선택 안함
                          </option>
                          {expenseCategories.map((c) => (
                            <option key={c.id} value={c.id} style={{ ...OPTION_STYLE, color: resolveCategoryColor(c) }}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        {lineAutoPicked && (
                          <span className="text-[11px] font-medium leading-4 text-red-600">
                            {li.cat_mark?.from === "default" ? "자동(거래처 기본)" : "자동(지난 거래)"}
                          </span>
                        )}
                        {exemptNote && <span className="text-[11px] leading-4 text-slate-400">비과세 — 이 줄은 VAT·계산서 없이</span>}
                      </div>
                      <div className="flex min-w-0 flex-col gap-1">
                        <span className="text-xs font-medium text-slate-500">결제수단</span>
                        <select
                          value={li.payment_method_id}
                          onChange={(e) => updateLineItem(i, { payment_method_id: e.target.value })}
                          disabled={values.payment_type === "credit"}
                          aria-label={`${i + 1}번째 줄 결제수단`}
                          className={`${inputClass} w-full min-w-0 disabled:cursor-not-allowed disabled:opacity-60`}
                        >
                          <option value="">{values.payment_type === "credit" ? "정산 시 지정" : "선택 안함"}</option>
                          {paymentMethods.map((pm) => (
                            <option key={pm.id} value={pm.id} style={paymentMethodColorStyle(pm)}>
                              {pm.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-slate-500">수량</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={formatThousands(li.quantity)}
                      onChange={(e) => handleLineQuantity(i, parseNumericInput(e.target.value))}
                      className={inputClass}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-xs font-medium text-slate-500">단가</span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={formatThousands(li.unit_price)}
                      onChange={(e) => handleLineUnitPrice(i, parseNumericInput(e.target.value, { allowNegative: true }))}
                      className={inputClass}
                      style={li.unit_price.startsWith("-") ? { color: "#dc2626" } : undefined}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500">
                      소계
                      <button
                        type="button"
                        onClick={() => toggleLineSign(i)}
                        aria-pressed={li.subtotal.startsWith("-")}
                        aria-label={`${i + 1}번째 줄 마이너스(빼는 금액)로 바꾸기`}
                        title="단수 조정·할인처럼 빼는 금액이면 누르세요(누를 때마다 + / − 바뀜)"
                        className={`rounded border px-1.5 text-[11px] font-semibold leading-5 ${
                          li.subtotal.startsWith("-")
                            ? "border-red-300 bg-red-50 text-red-600"
                            : "border-slate-300 text-slate-500 hover:bg-slate-100"
                        }`}
                      >
                        − 마이너스
                      </button>
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={formatThousands(li.subtotal)}
                      onChange={(e) => updateLineItem(i, { subtotal: parseNumericInput(e.target.value, { allowNegative: true }) })}
                      className={inputClass}
                      style={li.subtotal.startsWith("-") ? { color: "#dc2626" } : undefined}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-start justify-between gap-2">
          {groupingReady && (lineItems.length > 1 || isGroupEdit) ? (
            <label className="flex items-start gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={groupPayment}
                onChange={(e) => setGroupPayment(e.target.checked)}
                className="mt-0.5 h-4 w-4"
              />
              <span>
                한 결제로 묶기
                <span className="block text-xs text-slate-400">매입장에 한 줄로 표시 · 프로젝트별 금액은 줄마다 따로 저장</span>
                {groupPayment && mixedLabel && (
                  <span className="block text-xs text-amber-700">{mixedLabel} 줄마다 달라요 — 따로 결제했으면 체크를 끄세요.</span>
                )}
              </span>
            </label>
          ) : groupingReady ? (
            // 한 줄일 때는 묶을 게 없어서 체크 대신 안내만 — 체크가 안 보여 기능을 못 찾았음(사용자 문의).
            <p className="text-xs text-slate-400">
              한 결제를 여러 프로젝트로 나눌 땐 &quot;+ 물품 종류 추가&quot;로 줄을 더하면 &quot;한 결제로 묶기&quot;가 나와요.
            </p>
          ) : (
            <span />
          )}
          <p className="ml-auto whitespace-nowrap text-right text-sm font-semibold text-slate-900">
            합계{vatAppliesNow && <span className="ml-1 text-xs font-normal text-slate-400">(VAT 포함)</span>}
            {negativeLineCount > 0 && (
              <span className="ml-1 text-xs font-normal text-red-600">(마이너스 {negativeLineCount}줄 포함)</span>
            )}
            <span className="ml-1 tabular-nums text-base">{formatWon(grandTotal)}</span>
            {multiDate && dates.length > 1 && (
              <span className="block text-xs font-normal text-slate-500">
                × {dates.length}일 = 모두 <span className="tabular-nums font-semibold text-slate-900">{formatWon(grandTotal * dates.length)}</span>
              </span>
            )}
          </p>
        </div>
      </div>

      {projectPopupIndex !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setProjectPopupIndex(null)}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold text-slate-900">품목 #{projectPopupIndex + 1} 프로젝트 선택</h3>
              <button
                type="button"
                onClick={() => setProjectPopupIndex(null)}
                className="text-sm text-slate-400 hover:text-slate-600"
              >
                닫기
              </button>
            </div>
            {/* ProjectPicker는 "완료 프로젝트 보기" 체크·연도/현장 변경 시에도 값 초기화를
                위해 onChange("")를 호출함 — 여기서 그때마다 팝업을 닫아버리면 실제 프로젝트를
                고르기 전에 체크박스만 눌러도 팝업이 꺼지는 버그가 됨. 그래서 선택해도 자동으로
                안 닫히게 하고, 위 "닫기" 버튼이나 바깥 클릭으로만 닫히게 함. */}
            <ProjectPicker
              sites={sites}
              projects={projects}
              value={lineItems[projectPopupIndex].project_id}
              onChange={(v) => updateLineItem(projectPopupIndex, { project_id: v })}
              label={lineItems.length > 1 ? "프로젝트 (비워두면 일반경비)" : "프로젝트 (비워두면 상단 공통값 사용)"}
            />
          </div>
        </div>
      )}

      {submitError && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
          {submitError}
        </p>
      )}
      <div className="flex items-center gap-2">
        <button
          type="submit"
          className="rounded-lg bg-brand-navy px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
        >
          {initial ? "수정 저장" : "거래 등록"}
        </button>
        <button
          type="button"
          onClick={() => (asPopup ? closePopup(router, redirectTo) : router.push(redirectTo, { scroll: false }))}
          className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
        >
          {initial ? "수정 취소" : "취소"}
        </button>
      </div>
    </form>
  );
}

// 품목이 2줄 이상일 때 위쪽 프로젝트·카테고리·결제수단 칸 자리 — 줄마다 고름
function PerLineNote() {
  return (
    <p className="rounded-lg border border-dashed border-slate-300 px-3 py-2 text-sm text-slate-500">
      품목이 여러 줄이라 아래 품목 줄마다 선택해요.
    </p>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <label className="text-xs font-medium text-slate-500">
        {label}
        {required && " *"}
      </label>
      {children}
    </div>
  );
}
