"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { deleteBlockReason, deleteErrorMessage, BANK_ACCOUNT_LINKS } from "@/lib/deleteGuard";
import { entryTimestamps } from "@/lib/entryOrder";
import {
  BANK_LEDGER_PAYMENT_METHOD,
  isLedgerRowUntouched,
  ledgerRowFromBank,
  type BankTxForLedger,
} from "@/lib/bankLedger";
import { isRecurringDuplicate } from "@/lib/recurringExpense";

function parseAccount(formData: FormData) {
  return {
    bank_name: String(formData.get("bank_name") ?? ""),
    nickname: String(formData.get("nickname") ?? "") || null,
    account_number: String(formData.get("account_number") ?? "") || null,
    opening_balance: Number(formData.get("opening_balance") ?? 0),
    sort_order: formData.get("sort_order") ? Number(formData.get("sort_order")) : 0,
  };
}

function parseTransaction(formData: FormData) {
  const matchedClientId = String(formData.get("matched_client_id") ?? "") || null;
  return {
    bank_account_id: String(formData.get("bank_account_id")),
    trans_date: String(formData.get("trans_date")),
    description: String(formData.get("description") ?? "") || null,
    direction: String(formData.get("direction") ?? "입금"),
    amount: Number(formData.get("amount") ?? 0),
    matched_client_id: matchedClientId,
    matched_client_name_raw: matchedClientId ? null : String(formData.get("matched_client_name_raw") ?? "") || null,
  };
}

export async function createBankAccountRecord(formData: FormData) {
  const supabase = await createClient();
  const { error } = await supabase.from("bank_accounts").insert(parseAccount(formData));
  if (error) return { error: error.message };
  revalidatePath("/bank");
}

export async function updateBankAccountRecord(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("id"));
  const { error } = await supabase.from("bank_accounts").update(parseAccount(formData)).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/bank");
}

export async function updateBankAccountMemo(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("id"));
  const memo = String(formData.get("memo") ?? "") || null;
  const { error } = await supabase.from("bank_accounts").update({ memo }).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/bank");
}

export async function deleteBankAccountRecord(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("id"));
  const blocked = await deleteBlockReason(
    supabase,
    BANK_ACCOUNT_LINKS,
    id,
    "이 계좌에",
    "계좌를 지우면 통장 거래가 같이 지워집니다 — 꼭 지워야 하면 통장 거래를 먼저 지워주세요."
  );
  if (blocked) return { error: blocked };
  const { error } = await supabase.from("bank_accounts").delete().eq("id", id);
  if (error) return { error: deleteErrorMessage(error) };
  revalidatePath("/bank");
}

// 한 번에 여러 건 등록 — 전부 같은 날짜(trans_date)를 공유한다.
export async function createBankTransactionsBulk(formData: FormData) {
  const supabase = await createClient();
  const transDate = String(formData.get("trans_date") ?? "");
  if (!transDate) return { error: "날짜를 입력해주세요." };

  let rows: {
    bank_account_id: string;
    direction: string;
    amount: number;
    description: string | null;
    matched_client_id: string | null;
    matched_client_name_raw: string | null;
  }[];
  try {
    rows = JSON.parse(String(formData.get("rows_json") ?? "[]"));
  } catch {
    return { error: "입력값을 처리하지 못했습니다." };
  }
  if (!Array.isArray(rows) || rows.length === 0) return { error: "등록할 내역이 없습니다." };
  // 0원 항목도 유효한 값 — 계좌 미선택이거나 금액이 아예 숫자가 아닌 경우만 막는다.
  if (rows.some((r) => !r.bank_account_id || typeof r.amount !== "number" || Number.isNaN(r.amount))) {
    return { error: "계좌와 금액을 모두 입력해주세요." };
  }

  // 한 번에 넣는 줄은 DB가 모두 같은 등록 시각을 넣어 순서가 사라짐 → 줄마다 1/1000초씩 다르게(적은 순서대로, lib/entryOrder.ts).
  const stamps = entryTimestamps(rows.map(() => transDate), Date.now());
  const inserts = rows.map((r, i) => ({ ...r, trans_date: transDate, ...(rows.length > 1 ? { created_at: stamps[i] } : {}) }));
  const { error } = await supabase.from("bank_transactions").insert(inserts);
  if (error) return { error: error.message };

  revalidatePath("/bank");
}

// 계좌 간 이체 — 보내는 계좌엔 출금, 받는 계좌엔 입금을 자동으로 한 쌍 생성한다.
export async function createBankTransferRecord(formData: FormData) {
  const supabase = await createClient();
  const fromAccountId = String(formData.get("from_account_id") ?? "");
  const toAccountId = String(formData.get("to_account_id") ?? "");
  const transDate = String(formData.get("trans_date") ?? "");
  const amount = Number(formData.get("amount") ?? 0);
  const description = String(formData.get("description") ?? "") || null;

  if (!fromAccountId || !toAccountId) return { error: "보내는 계좌와 받는 계좌를 선택해주세요." };
  if (fromAccountId === toAccountId) return { error: "같은 계좌로는 이체할 수 없습니다." };
  if (!transDate) return { error: "날짜를 입력해주세요." };
  if (!amount || amount <= 0) return { error: "금액을 입력해주세요." };

  const transferGroupId = crypto.randomUUID();
  const { error } = await supabase.from("bank_transactions").insert([
    {
      bank_account_id: fromAccountId,
      trans_date: transDate,
      direction: "출금",
      amount,
      description,
      transfer_group_id: transferGroupId,
    },
    {
      bank_account_id: toAccountId,
      trans_date: transDate,
      direction: "입금",
      amount,
      description,
      transfer_group_id: transferGroupId,
    },
  ]);
  if (error) return { error: error.message };

  revalidatePath("/bank");
}

const BANK_TX_FOR_LEDGER_SELECT = "*, bank_accounts(nickname, bank_name), clients(name)";

// 장부에 넣을 결제방식 "송금"의 id(lib/bankLedger.ts의 BANK_LEDGER_PAYMENT_METHOD) — 목록에 없거나 조회가 실패하면 null(결제방식 빈칸으로 등록,
// 등록 취소·삭제 때는 빈칸인 줄만 그대로로 봄 — 지우지 않는 쪽).
async function remitPaymentMethodId(supabase: Awaited<ReturnType<typeof createClient>>): Promise<string | null> {
  const { data, error } = await supabase
    .from("payment_methods")
    .select("id")
    .eq("name", BANK_LEDGER_PAYMENT_METHOD)
    .maybeSingle();
  if (error || !data) return null;
  return data.id as string;
}

// 은행 거래내역 체크박스 ON — 매입/매출장(transactions)에 "분류 대기 중" 상태로 자동 등록.
// 출금이면 매입, 입금이면 매출로 넣는다. 계좌 간 이체 건은 실제 매입/매출이 아니라 올릴 수 없음.
export async function promoteBankTransactionToLedger(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("id"));

  const { data: bankTx } = await supabase
    .from("bank_transactions")
    .select(BANK_TX_FOR_LEDGER_SELECT)
    .eq("id", id)
    .maybeSingle();
  if (!bankTx) return { error: "거래내역을 찾을 수 없습니다." };
  if (bankTx.promoted_transaction_id) return {};
  if (bankTx.transfer_group_id) return { error: "계좌 간 이체 내역은 매입/매출장으로 올릴 수 없습니다." };

  // 고정지출 자동 등록과 겹침(11/23 사용자 결정 "같은 날·같은 금액이면 알림") — 출금을 매입으로 올릴 때 같은 날·같은 합계의 자동 등록
  // 줄이 이미 매입장에 있으면 한 번 더 물음(force=1이면 그대로 등록). 확인 조회가 실패하면 예전처럼 등록.
  if (bankTx.direction === "출금" && formData.get("force") !== "1") {
    const { data: sameDay } = await supabase
      .from("transactions")
      .select("type, trans_date, purchase_amount, purchase_vat, note1")
      .eq("trans_date", bankTx.trans_date)
      .eq("type", "매입");
    const dup = (sameDay ?? []).find((r) => isRecurringDuplicate(r, { trans_date: bankTx.trans_date, amount: bankTx.amount }));
    if (dup) {
      return {
        confirmDuplicate: `같은 날 같은 금액(${Number(bankTx.amount).toLocaleString("ko-KR")}원)의 고정지출 자동 등록 줄이 이미 매입장에 있습니다(${dup.note1}). 그래도 등록하면 같은 지출이 두 번 들어갑니다. 등록할까요?`,
      };
    }
  }

  // 결제방식은 송금이 기본(11/12 사용자 요청) — 목록에 송금이 없으면 예전처럼 빈칸
  const paymentMethodId = await remitPaymentMethodId(supabase);
  const { data: inserted, error } = await supabase
    .from("transactions")
    .insert({ ...ledgerRowFromBank(bankTx), payment_method_id: paymentMethodId })
    .select("id")
    .single();
  if (error || !inserted) return { error: error?.message ?? "매입/매출장 등록에 실패했습니다." };

  const { error: linkError } = await supabase
    .from("bank_transactions")
    .update({ promoted_transaction_id: inserted.id })
    .eq("id", id);
  if (linkError) {
    // 연결을 못 남기면 다시 올릴 때 장부에 두 번 들어가므로 방금 넣은 거래를 되돌림
    await supabase.from("transactions").delete().eq("id", inserted.id);
    return { error: `매입/매출장 등록을 취소했습니다(연결 저장 실패): ${linkError.message}` };
  }
  revalidatePath("/bank");
  revalidatePath("/transactions");
}

// 비교 기준은 은행 거래의 현재 값이라, 등록 뒤 은행 쪽 내용·거래처·계좌 별칭만 바꿔도 "다르다"로
// 나온다 — 어느 쪽이 바뀐 건지 구분할 수 없으니 지우지 않고, 두 경우를 다 안내한다.
const CLASSIFIED_LEDGER_ERROR =
  "매입/매출장 내역이 등록 당시와 달라져서 안전을 위해 지우지 않았습니다. 장부에서 분류·수정했거나, 등록 후 은행 쪽 내용·거래처·계좌 별칭을 바꾼 경우입니다. 매입/매출장에서 해당 내역을 직접 삭제한 뒤 다시 시도해주세요.";

// 자동 등록된 장부 내역이 등록 당시 그대로인지(lib/bankLedger.ts의 isLedgerRowUntouched — 결제방식은 송금 또는 빈칸).
// 조회 자체가 실패하면 판단할 수 없으니 지우지 않는 쪽(false)으로.
async function isLedgerUntouched(
  supabase: Awaited<ReturnType<typeof createClient>>,
  ledgerId: string,
  bankTx: BankTxForLedger
) {
  const { data: ledger, error } = await supabase.from("transactions").select("*").eq("id", ledgerId).maybeSingle();
  if (error) return false;
  if (!ledger) return true;
  const remitId = ledger.payment_method_id ? await remitPaymentMethodId(supabase) : null;
  return isLedgerRowUntouched(ledger, bankTx, remitId);
}

// 체크 해제 — 자동으로 만들어졌던 매입/매출장 내역을 같이 지운다(아직 손대지 않은 경우만).
export async function unpromoteBankTransactionFromLedger(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("id"));

  const { data: bankTx } = await supabase
    .from("bank_transactions")
    .select(BANK_TX_FOR_LEDGER_SELECT)
    .eq("id", id)
    .maybeSingle();
  if (bankTx?.promoted_transaction_id) {
    if (!(await isLedgerUntouched(supabase, bankTx.promoted_transaction_id, bankTx))) {
      return { error: CLASSIFIED_LEDGER_ERROR };
    }
    const del = await supabase.from("transactions").delete().eq("id", bankTx.promoted_transaction_id);
    if (del.error) return { error: del.error.message };
    const upd = await supabase.from("bank_transactions").update({ promoted_transaction_id: null }).eq("id", id);
    if (upd.error) return { error: upd.error.message };
  }
  revalidatePath("/bank");
  revalidatePath("/transactions");
}

export async function updateBankTransactionRecord(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("id"));
  const patch = parseTransaction(formData);

  const { data: existing } = await supabase
    .from("bank_transactions")
    .select("bank_account_id, trans_date, direction, amount, transfer_group_id, promoted_transaction_id")
    .eq("id", id)
    .maybeSingle();
  if (!existing) return { error: "거래내역을 찾을 수 없습니다." };

  // 매입/매출장에 올라간 건은 금액·날짜·입출금을 바꾸면 장부와 어긋나므로 막는다.
  if (
    existing.promoted_transaction_id &&
    (patch.amount !== Number(existing.amount) ||
      patch.trans_date !== existing.trans_date ||
      patch.direction !== existing.direction)
  ) {
    return {
      error:
        "매입/매출장에 등록된 거래는 금액·날짜·입출금을 바꿀 수 없습니다. 매입/매출장에서 수정하거나, 등록을 취소한 뒤 수정해주세요.",
    };
  }

  if (existing.transfer_group_id) {
    // 이체는 입출금 방향을 바꿀 수 없고, 날짜·금액·내용은 짝에도 똑같이 반영해서 잔액이 어긋나지 않게 한다.
    const { data: pair } = await supabase
      .from("bank_transactions")
      .select("id, bank_account_id")
      .eq("transfer_group_id", existing.transfer_group_id)
      .neq("id", id)
      .maybeSingle();
    if (pair && pair.bank_account_id === patch.bank_account_id) {
      return { error: "이체의 보내는 계좌와 받는 계좌가 같아질 수 없습니다." };
    }
    if (!patch.amount || patch.amount <= 0) return { error: "금액을 입력해주세요." };

    const { error } = await supabase
      .from("bank_transactions")
      .update({ ...patch, direction: existing.direction })
      .eq("id", id);
    if (error) return { error: error.message };
    if (pair) {
      const { error: pairError } = await supabase
        .from("bank_transactions")
        .update({ trans_date: patch.trans_date, amount: patch.amount, description: patch.description })
        .eq("id", pair.id);
      if (pairError) return { error: `이체 짝 반영 실패: ${pairError.message}` };
    }
    revalidatePath("/bank");
    return;
  }

  const { error } = await supabase.from("bank_transactions").update(patch).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/bank");
}

export async function deleteBankTransactionRecord(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("id"));

  const { data: row } = await supabase
    .from("bank_transactions")
    .select(BANK_TX_FOR_LEDGER_SELECT)
    .eq("id", id)
    .maybeSingle();
  if (row?.promoted_transaction_id) {
    // 매입/매출장으로 올라가 있던 자동 등록 내역도 같이 지운다 — 장부에서 이미 손댄 건 보호.
    if (!(await isLedgerUntouched(supabase, row.promoted_transaction_id, row))) {
      return { error: CLASSIFIED_LEDGER_ERROR };
    }
    const { error } = await supabase.from("transactions").delete().eq("id", row.promoted_transaction_id);
    if (error) return { error: error.message };
  }
  if (row?.transfer_group_id) {
    // 이체로 자동 생성된 짝이 있으면 같이 지운다 — 한쪽만 남으면 잔액이 어긋나므로.
    const { error } = await supabase.from("bank_transactions").delete().eq("transfer_group_id", row.transfer_group_id);
    if (error) return { error: error.message };
  } else {
    const { error } = await supabase.from("bank_transactions").delete().eq("id", id);
    if (error) return { error: error.message };
  }
  revalidatePath("/bank");
  revalidatePath("/transactions");
}

// 통장 잔액 확인 기록(097 SQL) — 한 계좌에 하루 한 번(같은 날 다시 적으면 고쳐 씀). 비교 계산은 lib/bankReconcile.ts.
export async function saveBankBalanceCheck(formData: FormData) {
  const bankAccountId = String(formData.get("bank_account_id") ?? "");
  const checkDate = String(formData.get("check_date") ?? "");
  const rawBalance = String(formData.get("actual_balance") ?? "").trim();
  if (!bankAccountId) return { error: "계좌를 찾을 수 없습니다." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(checkDate)) return { error: "확인한 날짜를 입력해주세요." };
  if (rawBalance === "" || !Number.isFinite(Number(rawBalance))) return { error: "통장 잔액을 입력해주세요." };

  const supabase = await createClient();
  const { error } = await supabase.from("bank_balance_checks").upsert(
    {
      bank_account_id: bankAccountId,
      check_date: checkDate,
      actual_balance: Number(rawBalance),
      memo: String(formData.get("memo") ?? "").trim() || null,
    },
    { onConflict: "bank_account_id,check_date" }
  );
  if (error) return { error: error.message };
  revalidatePath("/bank");
}

export async function deleteBankBalanceCheck(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  if (!id) return { error: "잘못된 항목입니다." };
  const supabase = await createClient();
  const { error } = await supabase.from("bank_balance_checks").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/bank");
}

// 은행 거래 체크 표시(12/14 사용자 요청 "나중에 체크할 항목 표시", 118 SQL bank_transactions.flagged) — 빨간 줄. 바로 저장(실패하면 화면이 되돌림),
// 바뀐 줄이 없으면 안내(권한 없음·그새 지워짐). 계좌 간 이체도 그 줄만.
export async function setBankTransactionFlag(id: string, flagged: boolean) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("bank_transactions").update({ flagged }).eq("id", id).select("id");
  if (error) return { error: "체크 표시를 저장하지 못했습니다." };
  if (!data || data.length === 0) return { error: "바뀐 거래가 없습니다 — 바꿀 권한이 없거나 그새 지워진 거래입니다." };
  revalidatePath("/bank");
  return {};
}
