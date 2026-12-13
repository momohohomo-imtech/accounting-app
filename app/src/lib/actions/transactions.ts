"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { remainingBalance } from "@/lib/credit";
import { countSavedIds, fetchAllRowsIn } from "@/lib/supabaseFetchAll";
import { NEW_ID_FIELD, insertOnce, validNewIds } from "@/lib/idempotentSave";
import { entryTimestamps } from "@/lib/entryOrder";
import { updateInChunks } from "@/lib/bulkUpdate";
import { addedVat } from "@/lib/vatBasis";
import { groupIdsPerDate } from "@/lib/multiDate";
import {
  bulkPatchFromForm,
  exemptInvoiceConflicts,
  exemptInvoiceMessage,
  needsExemptInvoiceCheck,
  type InvoiceCheckRow,
} from "@/lib/transactionBulkEdit";
import type { CreditPayment, Transaction } from "@/lib/types";

// 거래가 바뀌면 금액이 보이는 모든 화면을 새로 그리게 한다.
function revalidateLedgerPages() {
  revalidatePath("/transactions");
  revalidatePath("/dashboard");
  revalidatePath("/reports");
  revalidatePath("/projects");
}

// addVat 체크 시에만 입력 금액의 10%를 얹어서 합계에 더함. 체크 안 하면(기본값) 입력한 금액이
// 곧 최종 합계이고 부가세는 0 — "얼마인지 모르니 자동으로 계산해준다"는 동작은 없음, 항상 사용자가
// 명시적으로 체크해야만 10%가 붙음.
// 마이너스 금액(단수 조정·할인 줄 — 11/14 사용자 요청)도 그대로 저장, 부가세도 마이너스로 대칭(lib/vatBasis.ts의 addedVat).
function computeAmounts(type: string, amount: number, addVat: boolean) {
  const vat = addVat ? addedVat(amount) : 0;
  if (type === "매출") {
    return { sales_amount: amount, sales_vat: vat, purchase_amount: 0, purchase_vat: 0 };
  }
  return { purchase_amount: amount, purchase_vat: vat, sales_amount: 0, sales_vat: 0 };
}

// 출장비 체크(117 SQL) — 폼에 그 체크칸이 있었을 때만(표지 "is_trip_expense__shown") 저장. 117 실행 전 화면은 표지를 안 보내서
// 칸이 없는 DB에 넣지 않음(넣으면 "칸 없음" 오류), 수정 화면에서 체크칸을 안 건드리면 표지가 없어 그대로 둠. 매출은 늘 해제.
function tripExpenseFromForm(formData: FormData, type: string): { is_trip_expense?: boolean } {
  if (!formData.has("is_trip_expense__shown")) return {};
  return { is_trip_expense: type === "매입" && formData.get("is_trip_expense") === "on" };
}

// 여러 줄 저장 — 줄에 값이 있을 때만(undefined면 칸을 안 보냄 — 117 전·묶음 수정에서 안 건드린 체크)
function tripExpenseFromRow(r: { type: string; is_trip_expense?: boolean }): { is_trip_expense?: boolean } {
  return r.is_trip_expense === undefined ? {} : { is_trip_expense: r.type === "매입" && r.is_trip_expense };
}

export async function createTransactionRecord(formData: FormData) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const type = String(formData.get("type") ?? "매입");
  const vatIncluded = formData.get("vat_included") === "on";
  const amount = Number(formData.get("amount") ?? 0);
  const categoryId = String(formData.get("category_id") ?? "") || null;
  const amounts = computeAmounts(type, amount, vatIncluded);

  const ocrRaw = String(formData.get("ocr_extracted_raw") ?? "");
  // 화면에서 정한 새 id(lib/idempotentSave.ts) — 연결이 끊겨 다시 보내도(자동·다시 누름) 같은 거래가 두 번 들어가지 않게
  const newIds = validNewIds([formData.get(NEW_ID_FIELD)]);

  const row = {
    ...(newIds ? { id: newIds[0] } : {}),
    trans_date: String(formData.get("trans_date")),
    type,
    client_id: String(formData.get("client_id") ?? "") || null,
    client_name_raw: String(formData.get("client_name_raw") ?? "") || null,
    project_id: String(formData.get("project_id") ?? "") || null,
    item_name: String(formData.get("item_name") ?? "") || null,
    category_id: categoryId,
    quantity: formData.get("quantity") ? Number(formData.get("quantity")) : null,
    unit_price: formData.get("unit_price") ? Number(formData.get("unit_price")) : null,
    payment_method_id: String(formData.get("payment_method_id") ?? "") || null,
    tax_invoice_issued: formData.get("tax_invoice_issued") === "on",
    vat_included: vatIncluded,
    ...amounts,
    payment_type: String(formData.get("payment_type") ?? "immediate"),
    is_verified_ai: formData.get("is_verified_ai") === "on",
    needs_classification: formData.get("needs_classification") === "on",
    receipt_image_url: String(formData.get("receipt_image_url") ?? "") || null,
    ocr_extracted_raw: ocrRaw ? JSON.parse(ocrRaw) : null,
    note1: String(formData.get("note1") ?? "") || null,
    note2: String(formData.get("note2") ?? "") || null,
    ...tripExpenseFromForm(formData, type),
    created_by: user?.id ?? null,
  };
  const result = await insertOnce(
    newIds,
    () => supabase.from("transactions").insert(row),
    (ids) => countSavedIds(supabase, "transactions", ids)
  );
  if (result.error) return { error: result.error };

  revalidateLedgerPages();
}

export async function updateTransactionRecord(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("id"));
  const type = String(formData.get("type") ?? "매입");
  const vatIncluded = formData.get("vat_included") === "on";
  const amount = Number(formData.get("amount") ?? 0);
  const categoryId = String(formData.get("category_id") ?? "") || null;
  const amounts = computeAmounts(type, amount, vatIncluded);

  const { error } = await supabase
    .from("transactions")
    .update({
      trans_date: String(formData.get("trans_date")),
      type,
      client_id: String(formData.get("client_id") ?? "") || null,
      client_name_raw: String(formData.get("client_name_raw") ?? "") || null,
      project_id: String(formData.get("project_id") ?? "") || null,
      item_name: String(formData.get("item_name") ?? "") || null,
      category_id: categoryId,
      quantity: formData.get("quantity") ? Number(formData.get("quantity")) : null,
      unit_price: formData.get("unit_price") ? Number(formData.get("unit_price")) : null,
      payment_method_id: String(formData.get("payment_method_id") ?? "") || null,
      tax_invoice_issued: formData.get("tax_invoice_issued") === "on",
      vat_included: vatIncluded,
      ...amounts,
      payment_type: String(formData.get("payment_type") ?? "immediate"),
      needs_classification: formData.get("needs_classification") === "on",
      note1: String(formData.get("note1") ?? "") || null,
      note2: String(formData.get("note2") ?? "") || null,
      ...tripExpenseFromForm(formData, type),
    })
    .eq("id", id);

  if (error) return { error: error.message };

  revalidateLedgerPages();
}

export type BulkTransactionInput = {
  trans_date: string;
  type: string;
  client_id: string | null;
  client_name_raw: string | null;
  project_id: string | null;
  item_name: string | null;
  category_id: string | null;
  quantity: number | null;
  unit_price: number | null;
  payment_method_id: string | null;
  payment_type: string;
  tax_invoice_issued: boolean;
  vat_included: boolean;
  needs_classification: boolean;
  amount: number;
  note1: string | null;
  note2: string | null;
  /** 출장비 체크(117 SQL) — 없으면(undefined) 칸을 안 보냄 */
  is_trip_expense?: boolean;
  /** 화면에서 정한 새 id(lib/idempotentSave.ts) — 모든 줄에 있을 때만 그 id로 넣고, 이미 있으면 다시 넣지 않음(없으면 DB가 정함) */
  new_id?: string;
};

// 한 결제로 묶기(092 SQL) — group: 새로 등록하는 이 줄들을 한 결제로 묶음. joinGroupOf: 수정 중인 거래에 줄을 더할 때
// 그 거래와 같은 묶음으로(그 거래에 묶음 번호가 없으면 새로 만들어 그 거래에도 붙임). groupPerDate: "여러 날짜에 같은 내용으로"
// 등록(11/23) — 같은 날짜 줄끼리만 묶음(날짜가 다르면 다른 결제, lib/multiDate.ts). 셋 다 없으면 예전처럼 따로 등록.
export async function bulkImportTransactions(
  rows: BulkTransactionInput[],
  options: { group?: boolean; joinGroupOf?: string; groupPerDate?: boolean } = {}
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (rows.length === 0) return { error: "등록할 행이 없습니다." };

  let paymentGroupId: string | null = null;
  if (options.joinGroupOf) {
    const { data: base, error } = await supabase
      .from("transactions")
      .select("payment_group_id")
      .eq("id", options.joinGroupOf)
      .single();
    if (error) return { error: error.message };
    paymentGroupId = base.payment_group_id ?? crypto.randomUUID();
    if (!base.payment_group_id) {
      const { error: baseError } = await supabase
        .from("transactions")
        .update({ payment_group_id: paymentGroupId })
        .eq("id", options.joinGroupOf);
      if (baseError) return { error: baseError.message };
    }
  } else if (options.group && rows.length > 1) {
    paymentGroupId = crypto.randomUUID();
  }
  const groupByDate = options.groupPerDate ? groupIdsPerDate(rows, () => crypto.randomUUID()) : null;

  // 한 번에 넣는 줄은 DB가 모두 같은 등록 시각을 넣어 순서가 사라짐 → 줄마다 1/1000초씩 다르게(lib/entryOrder.ts — 같은 날짜 안의
  // 목록 순서가 엑셀·입력한 줄 순서대로 나오게).
  const stamps = rows.length > 1 ? entryTimestamps(rows.map((r) => r.trans_date), Date.now()) : null;
  // 화면에서 정한 새 id(매입매출 등록 — 연결이 끊겨 다시 보내도 두 번 안 들어가게). 엑셀 일괄 등록 등 id가 없으면 예전처럼.
  const newIds = validNewIds(rows.map((r) => r.new_id));
  const inserts = rows.map((r, i) => ({
    ...(newIds ? { id: newIds[i] } : {}),
    ...(stamps ? { created_at: stamps[i] } : {}),
    trans_date: r.trans_date,
    type: r.type,
    client_id: r.client_id,
    client_name_raw: r.client_name_raw,
    project_id: r.project_id,
    item_name: r.item_name,
    category_id: r.category_id,
    quantity: r.quantity,
    unit_price: r.unit_price,
    payment_method_id: r.payment_method_id,
    tax_invoice_issued: r.tax_invoice_issued,
    vat_included: r.vat_included,
    ...computeAmounts(r.type, r.amount, r.vat_included),
    payment_type: r.payment_type,
    is_verified_ai: true,
    needs_classification: r.needs_classification,
    note1: r.note1,
    note2: r.note2,
    ...tripExpenseFromRow(r),
    created_by: user?.id ?? null,
    // 묶지 않을 때는 칸을 아예 안 보냄 — 092 SQL 실행 전에도 등록이 깨지지 않게.
    ...(groupByDate?.get(r.trans_date)
      ? { payment_group_id: groupByDate.get(r.trans_date) }
      : paymentGroupId
        ? { payment_group_id: paymentGroupId }
        : {}),
  }));

  const result = await insertOnce(
    newIds,
    () => supabase.from("transactions").insert(inserts),
    (ids) => countSavedIds(supabase, "transactions", ids)
  );
  if (result.error) return { error: result.error };

  revalidateLedgerPages();
}

export type GroupLineInput = BulkTransactionInput & { id?: string };

// 묶음 전체 수정 — 줄 수정·추가·삭제를 한 번에. keepGroup이 꺼져 있거나 한 줄만 남으면 묶음을 푼다.
// 중간에 실패해도 데이터가 덜 사라지게 수정 → 추가 → 삭제 순서, 수정·삭제는 이 묶음의 줄만(묶음 번호로 한 번 더 거름).
export async function saveTransactionGroup(input: {
  groupId: string;
  lines: GroupLineInput[];
  removedIds: string[];
  keepGroup: boolean;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (input.lines.length === 0) return { error: "저장할 줄이 없습니다." };
  const paymentGroupId = input.keepGroup && input.lines.length > 1 ? input.groupId : null;

  // 화면이 들고 있던 줄(고친 줄 + 지운 줄)이 지금 이 묶음의 줄과 똑같은지 먼저 확인 — 그사이 다른 곳에서 묶음을 풀거나 바꿨으면
  // 엉뚱한 거래를 덮어쓰거나 일부만 저장되지 않게 아무것도 바꾸지 않는다. 다른 창에서 줄을 추가한 경우도 막음(예전엔 이 창에서
  // 묶음을 풀거나 한 줄로 줄이면 그 줄만 묶음 번호를 가진 채 혼자 남았음).
  const { data: currentLines, error: currentError } = await supabase
    .from("transactions")
    .select("id")
    .eq("payment_group_id", input.groupId);
  if (currentError) return { error: currentError.message };
  const currentIds = new Set((currentLines ?? []).map((r) => r.id));
  const touchedIds = new Set([...input.lines.flatMap((l) => (l.id ? [l.id] : [])), ...input.removedIds]);
  if ([...touchedIds].some((id) => !currentIds.has(id)) || [...currentIds].some((id) => !touchedIds.has(id))) {
    return { error: "그사이 묶음이 바뀌었습니다. 수정 화면을 다시 열어 저장해주세요." };
  }

  const fieldsOf = (r: BulkTransactionInput) => ({
    trans_date: r.trans_date,
    type: r.type,
    client_id: r.client_id,
    client_name_raw: r.client_name_raw,
    project_id: r.project_id,
    item_name: r.item_name,
    category_id: r.category_id,
    quantity: r.quantity,
    unit_price: r.unit_price,
    payment_method_id: r.payment_method_id,
    tax_invoice_issued: r.tax_invoice_issued,
    vat_included: r.vat_included,
    ...computeAmounts(r.type, r.amount, r.vat_included),
    payment_type: r.payment_type,
    needs_classification: r.needs_classification,
    note1: r.note1,
    note2: r.note2,
    ...tripExpenseFromRow(r),
    payment_group_id: paymentGroupId,
  });

  const updates = await Promise.all(
    input.lines
      .filter((l) => l.id)
      .map((l) =>
        supabase.from("transactions").update(fieldsOf(l)).eq("id", l.id!).eq("payment_group_id", input.groupId)
      )
  );
  const updateError = updates.find((r) => r.error)?.error;
  if (updateError) return { error: updateError.message };

  const inserts = input.lines
    .filter((l) => !l.id)
    .map((l) => ({ ...fieldsOf(l), is_verified_ai: true, created_by: user?.id ?? null }));
  if (inserts.length > 0) {
    const { error } = await supabase.from("transactions").insert(inserts);
    if (error) return { error: error.message };
  }

  if (input.removedIds.length > 0) {
    const { error } = await supabase
      .from("transactions")
      .delete()
      .in("id", input.removedIds)
      .eq("payment_group_id", input.groupId);
    if (error) return { error: error.message };
  }

  revalidateLedgerPages();
}

// 매입장에서 고른 거래들을 한 결제로 묶음 — 같은 구분끼리만, 날짜도 같아야 함(묶음이 다른 달로 갈라지지 않게). 단 외상
// 정산분은 여러 날의 계산서를 한 번에 갚는 것이라 날짜가 달라도 됨(매입장에서는 계산서 날짜 범위로 표시).
export async function groupTransactions(formData: FormData) {
  const supabase = await createClient();
  const ids = formData.getAll("transaction_ids").map(String).filter(Boolean);
  if (ids.length < 2) return { error: "묶을 거래를 2건 이상 선택해주세요." };

  const { data: rows, error } = await supabase
    .from("transactions")
    .select("id, trans_date, type, payment_type")
    .in("id", ids);
  if (error) return { error: error.message };
  if (new Set((rows ?? []).map((r) => r.type)).size > 1) return { error: "매입과 매출은 함께 묶을 수 없습니다." };
  const allCredit = (rows ?? []).every((r) => r.payment_type === "credit");
  if (!allCredit && new Set((rows ?? []).map((r) => r.trans_date)).size > 1) {
    return { error: "날짜가 같은 거래끼리만 묶을 수 있습니다(외상 정산분끼리는 날짜가 달라도 됩니다)." };
  }

  const { error: updateError } = await supabase
    .from("transactions")
    .update({ payment_group_id: crypto.randomUUID() })
    .in("id", ids);
  if (updateError) return { error: updateError.message };
  revalidateLedgerPages();
}

// 묶음 풀기 — 고른 거래만 묶음에서 빼서 매입장에 따로 보이게(금액·프로젝트는 그대로).
export async function ungroupTransactions(formData: FormData) {
  const supabase = await createClient();
  const ids = formData.getAll("transaction_ids").map(String).filter(Boolean);
  if (ids.length === 0) return { error: "선택된 거래가 없습니다." };

  const { error } = await supabase.from("transactions").update({ payment_group_id: null }).in("id", ids);
  if (error) return { error: error.message };
  revalidateLedgerPages();
}

// 일괄 변경(매입매출장·보고서 내역 표 — 11/11) — 고른 거래의 칸을 같은 값으로. 금액·날짜는 안 바꿈. 100개씩 나눠 바꾸고
// 바뀐 줄 수를 확인(lib/bulkUpdate.ts) — 신고 끝난 해(097 SQL)의 거래처·카테고리·세금계산서는 DB가 막아서 그 안내가 그대로 보임.
async function bulkUpdateTransactions(formData: FormData, patch: Record<string, unknown>) {
  const ids = formData.getAll("transaction_ids").map(String).filter(Boolean);
  if (ids.length === 0) return { error: "선택된 거래가 없습니다." };
  const supabase = await createClient();
  const { error, changed } = await updateInChunks(ids, (chunk) =>
    supabase.from("transactions").update(patch).in("id", chunk).select("id")
  );
  if (changed > 0) revalidateLedgerPages();
  if (error) return { error };
}

// 일괄 변경 칸(11/26 — 바꿀 칸만 골라 한 번에: 프로젝트·거래처·카테고리·결제방식·세금계산서·품목, 고른 칸이 없는 칸은 그대로).
// 100건마다 고른 칸을 한 번에 바꿈. 바꾸면 "비과세 카테고리 + 세금계산서 발행"이 되는 거래가 있으면 아무것도 안 바꾸고 막음(거래 등록
// 화면과 같은 규칙 — 비과세 카테고리는 세금계산서 칸을 못 켬). 거래처는 등록 거래처(client_id) 또는 직접 입력 이름(client_name_raw) 하나만.
export async function bulkUpdateTransactionFields(formData: FormData) {
  const ids = formData.getAll("transaction_ids").map(String).filter(Boolean);
  if (ids.length === 0) return { error: "선택된 거래가 없습니다." };
  const { patch, fields } = bulkPatchFromForm((key) => (formData.has(key) ? String(formData.get(key) ?? "") : null));
  if (fields.length === 0) return { error: "바꿀 칸을 하나 이상 고르세요." };
  // 출장비 체크는 매입만(12/13) — 매출이 섞여 있으면 아무것도 안 바꾸고 안내(일부만 바뀌어 헷갈리지 않게). 해제는 섞여도 됨.
  if (patch.is_trip_expense === true) {
    const supabase = await createClient();
    try {
      const rows = await fetchAllRowsIn<{ id: string; type: string }>(ids, (chunk, from, to) =>
        supabase.from("transactions").select("id, type").in("id", chunk).order("id", { ascending: true }).range(from, to)
      );
      const sales = rows.filter((r) => r.type !== "매입").length;
      if (sales > 0) {
        return { error: `매출 거래 ${sales.toLocaleString("ko-KR")}건은 출장비로 표시할 수 없습니다 — 매입만 골라 다시 바꿔 주세요.` };
      }
    } catch (err) {
      return { error: `거래를 확인하지 못해 바꾸지 않았습니다: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
  if (needsExemptInvoiceCheck(patch)) {
    const supabase = await createClient();
    try {
      const [rows, { data: categories, error: categoryError }] = await Promise.all([
        fetchAllRowsIn<InvoiceCheckRow>(ids, (chunk, from, to) =>
          supabase
            .from("transactions")
            .select("id, trans_date, item_name, category_id, tax_invoice_issued")
            .in("id", chunk)
            .order("id", { ascending: true })
            .range(from, to)
        ),
        supabase.from("expense_categories").select("id, name, vat_exempt"),
      ]);
      if (categoryError) return { error: `카테고리를 확인하지 못해 바꾸지 않았습니다: ${categoryError.message}` };
      const conflicts = exemptInvoiceConflicts(rows, categories ?? [], patch);
      if (conflicts.length > 0) return { error: exemptInvoiceMessage(conflicts, patch) };
    } catch (err) {
      return { error: `거래를 확인하지 못해 바꾸지 않았습니다: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
  return bulkUpdateTransactions(formData, patch);
}

// 카테고리 빈 매입 표(장부 점검)의 카테고리 한 번에 지정 — 일괄 변경 칸과 같은 저장
export async function bulkUpdateCategoryId(formData: FormData) {
  const categoryId = String(formData.get("category_id") ?? "") || null;
  return bulkUpdateTransactions(formData, { category_id: categoryId });
}

export async function deleteTransactionRecord(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("id"));
  const { error } = await supabase.from("transactions").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidateLedgerPages();
}

// 묶음 삭제 — 한 결제로 묶인 줄 전부.
export async function deleteTransactionRecords(formData: FormData) {
  const supabase = await createClient();
  const ids = formData.getAll("transaction_ids").map(String).filter(Boolean);
  if (ids.length === 0) return { error: "삭제할 거래가 없습니다." };
  const { error } = await supabase.from("transactions").delete().in("id", ids);
  if (error) return { error: error.message };
  revalidateLedgerPages();
}

export async function updateTransactionNote(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("id"));
  const note1 = String(formData.get("note1") ?? "") || null;
  const { error } = await supabase.from("transactions").update({ note1 }).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/daily-workers");
  revalidatePath("/transactions");
}

// 외상 여러 건을 정산 → 원본 거래 그대로 장부에 편입(결제수단 지정 + 메모에 정산일/방법 기록),
// 정산 이력(credit_payments)만 별도로 남긴다. 이전에는 별도 합계 거래를 새로 만들었지만, 그러면
// 장부에서 프로젝트/카테고리/품목별 상세가 사라지고 연도별 합계도 원본+합계로 이중 집계됐음.
export async function settleCreditTransactions(formData: FormData) {
  const supabase = await createClient();

  const ids = formData.getAll("transaction_ids").map(String).filter(Boolean);
  const paidDate = String(formData.get("paid_date") ?? "");
  const paymentMethodId = String(formData.get("payment_method_id") ?? "") || null;

  if (ids.length === 0) return { error: "정산할 거래를 선택해주세요." };
  if (!paidDate) return { error: "정산일을 입력해주세요." };

  // 한 번에 고른 외상이 많아도 요청 주소가 너무 길어지지 않게 나눠 조회(fetchAllRowsIn).
  let txs: Transaction[];
  let payments: CreditPayment[];
  let paymentMethod: { name: string } | null;
  try {
    [txs, payments, { data: paymentMethod }] = await Promise.all([
      fetchAllRowsIn<Transaction>(ids, (chunk, from, to) =>
        supabase.from("transactions").select("*").in("id", chunk).order("id", { ascending: true }).range(from, to)
      ),
      fetchAllRowsIn<CreditPayment>(ids, (chunk, from, to) =>
        supabase
          .from("credit_payments")
          .select("*")
          .in("transaction_id", chunk)
          .order("id", { ascending: true })
          .range(from, to)
      ),
      paymentMethodId
        ? supabase.from("payment_methods").select("name").eq("id", paymentMethodId).single()
        : Promise.resolve({ data: null }),
    ]);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "외상 거래를 불러오지 못했습니다." };
  }

  const existingPayments = payments;
  // 이미 완납된 건(중복 제출 등)은 다시 정산하지 않는다 — 메모에 정산일이 두 번 붙는 것 방지.
  const targetTxs = txs.filter(
    (tx) => !(existingPayments.some((p) => p.transaction_id === tx.id) && remainingBalance(tx, existingPayments) === 0)
  );
  if (targetTxs.length === 0) return { error: "선택한 거래는 이미 정산됐습니다." };

  // 정산 여부를 결정하는 이력을 먼저 저장 — 이게 실패하면 거래 쪽은 아무것도 안 바뀐 상태로 끝난다.
  const { error: insertError } = await supabase.from("credit_payments").insert(
    targetTxs.map((tx) => ({
      transaction_id: tx.id,
      paid_date: paidDate,
      paid_amount: remainingBalance(tx, existingPayments),
      remaining_amount: 0,
    }))
  );
  if (insertError) return { error: insertError.message };

  const settleNote = `정산일: ${paidDate}${paymentMethod?.name ? ` · ${paymentMethod.name}` : ""}`;
  // 한 번에 정산한 여러 건은 한 결제로 묶음(092) — 매입장에 한 줄로. 묶지 않을 땐 칸을 아예 안 보냄(092 실행 전 대비).
  const paymentGroupId = formData.get("group_payment") === "on" && targetTxs.length > 1 ? crypto.randomUUID() : null;
  const updateResults = await Promise.all(
    targetTxs.map((tx) =>
      supabase
        .from("transactions")
        .update({
          payment_method_id: paymentMethodId,
          note2: tx.note2 ? `${tx.note2} / ${settleNote}` : settleNote,
          ...(paymentGroupId ? { payment_group_id: paymentGroupId } : {}),
        })
        .eq("id", tx.id)
    )
  );

  revalidateLedgerPages();

  const failed = updateResults.filter((r) => r.error);
  if (failed.length > 0) {
    // credit_payments는 이미 전부 등록돼 정산 자체는 끝난 상태(결제수단·메모만 일부 실패) —
    // settled: true로 호출 쪽에 알려서 선택 목록을 비우게 한다(안 비우면 다음 제출 때 이미
    // 정산된 거래id가 다시 섞여 들어간다).
    return {
      error: `정산은 완료됐지만 ${failed.length}건은 결제수단·메모 기록에 실패했습니다: ${failed[0].error!.message}`,
      settled: true,
    };
  }
}
