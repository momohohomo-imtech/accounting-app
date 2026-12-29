"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { deleteBlockReason, deleteErrorMessage, DAILY_WORKER_LINKS } from "@/lib/deleteGuard";
import { isDateString, isVisaOption, visaReady } from "@/lib/dailyWorkerVisa";
import { workerBulkFieldCount, workerBulkHasVisa, workerBulkPatchFromForm } from "@/lib/dailyWorkerBulkEdit";
import { updateInChunks } from "@/lib/bulkUpdate";

/** currentVisa: 수정할 때 그 근로자에게 지금 저장된 체류자격 — 목록에 없는 예전 값이어도 그대로 두는 건 허용 */
function parse(formData: FormData, currentVisa: string | null = null) {
  const row: Record<string, string | null> = {
    office_id: String(formData.get("office_id")),
    name: String(formData.get("name") ?? ""),
    birth_date: String(formData.get("birth_date") ?? "") || null,
    phone: String(formData.get("phone") ?? "") || null,
    nationality: String(formData.get("nationality") ?? "") || null,
    current_location: String(formData.get("current_location") ?? "") || null,
    status: String(formData.get("status") ?? "active"),
    memo: String(formData.get("memo") ?? "") || null,
    grade: String(formData.get("grade") ?? "") || null,
    resident_id: String(formData.get("resident_id") ?? "") || null,
    language_ability: String(formData.get("language_ability") ?? "") || null,
    other_ability: String(formData.get("other_ability") ?? "") || null,
    bank_name: String(formData.get("bank_name") ?? "") || null,
    account_number: String(formData.get("account_number") ?? "") || null,
  };
  // 체류자격·만료일(119 SQL) — 칸이 폼에 있을 때만(119 실행 전엔 화면이 칸을 숨겨서 안 보냄 → 없는 칸을 저장하지 않음)
  if (formData.has("visa_status")) {
    const visa = String(formData.get("visa_status") ?? "").trim();
    if (visa && !isVisaOption(visa) && visa !== (currentVisa ?? "").trim()) return { error: "체류자격을 목록에서 골라 주세요." as const };
    row.visa_status = visa || null;
  }
  if (formData.has("visa_expiry")) {
    const expiry = String(formData.get("visa_expiry") ?? "").trim();
    if (expiry && !isDateString(expiry)) return { error: "체류 만료일 날짜가 올바르지 않습니다." as const };
    row.visa_expiry = expiry || null;
  }
  return { row };
}

export async function createDailyWorkerRecord(formData: FormData) {
  const supabase = await createClient();
  const parsed = parse(formData);
  if ("error" in parsed) return { error: parsed.error };
  const { error } = await supabase.from("daily_workers").insert(parsed.row);
  if (error) return { error: error.message };
  revalidatePath("/daily-workers");
}

export async function updateDailyWorkerRecord(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("id"));
  // 목록에 없는 체류자격이 오면 지금 저장된 값인지 확인(예전 값은 그대로 두기만 허용 — 새로 고르는 건 목록에서만)
  const visaIn = formData.has("visa_status") ? String(formData.get("visa_status") ?? "").trim() : "";
  let currentVisa: string | null = null;
  if (visaIn && !isVisaOption(visaIn)) {
    const { data: current, error: currentError } = await supabase.from("daily_workers").select("visa_status").eq("id", id).maybeSingle();
    if (currentError) return { error: currentError.message };
    currentVisa = (current?.visa_status as string | null | undefined) ?? null;
  }
  const parsed = parse(formData, currentVisa);
  if ("error" in parsed) return { error: parsed.error };
  const { error } = await supabase.from("daily_workers").update(parsed.row).eq("id", id);
  if (error) return { error: error.message };
  revalidatePath("/daily-workers");
}

export async function deleteDailyWorkerRecord(formData: FormData) {
  const supabase = await createClient();
  const id = String(formData.get("id"));
  const blocked = await deleteBlockReason(
    supabase,
    DAILY_WORKER_LINKS,
    id,
    "이 일용직에게",
    "그만둔 일용직은 지우지 말고 상태를 \"종료\"로 바꿔 두세요(지우면 사용내역이 같이 지워짐)."
  );
  if (blocked) return { error: blocked };
  const { error } = await supabase.from("daily_workers").delete().eq("id", id);
  if (error) return { error: deleteErrorMessage(error) };
  revalidatePath("/daily-workers");
}

// 일용직 일괄 변경(12/29 사용자 요청 "한 번에 여러 명 선택해서 일괄 편집") — 체크한 근로자의 고른 칸만(lib/dailyWorkerBulkEdit.ts).
// 100명씩 나눠 바꾸고 바뀐 줄 수 확인(권한이 없거나 이미 지워진 근로자면 모자란 만큼 안내).
export async function bulkUpdateDailyWorkerFields(formData: FormData): Promise<{ error?: string; changed?: number }> {
  try {
    const ids = Array.from(new Set(formData.getAll("ids").map(String).filter(Boolean)));
    if (ids.length === 0) return { error: "바꿀 근로자를 체크해 주세요." };
    const supabase = await createClient();
    const { data: offices, error: officeError } = await supabase.from("daily_worker_offices").select("id");
    if (officeError) return { error: officeError.message };
    const { patch, error: invalid } = workerBulkPatchFromForm(
      (k) => {
        const v = formData.get(k);
        return v === null ? null : String(v);
      },
      (offices ?? []).map((o) => o.id as string)
    );
    if (invalid) return { error: invalid };
    if (workerBulkFieldCount(patch) === 0) return { error: "바꿀 칸을 하나 이상 고르세요." };
    if (workerBulkHasVisa(patch) && !(await visaReady(supabase))) {
      return { error: "체류자격·만료일은 Supabase에서 119 SQL을 실행한 뒤에 쓸 수 있습니다." };
    }
    const result = await updateInChunks(
      ids,
      (chunk) => supabase.from("daily_workers").update(patch).in("id", chunk).select("id"),
      undefined,
      "근로자"
    );
    revalidatePath("/daily-workers");
    return result.error ? { error: result.error, changed: result.changed } : { changed: result.changed };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
