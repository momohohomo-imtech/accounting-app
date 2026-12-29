// 일용직 근로자 일괄 변경(12/29 사용자 요청 "한 번에 여러 명 선택해서 일괄 편집", 사용자 결정 "인력사무소·상태, 등급, 국적·체류자격(·만료일)")
// — "일용직 근로자" 탭 표에서 체크한 근로자의 바꿀 칸만 한 번에. 고르지 않은 칸("그대로"·빈칸)은 안 바뀜. 이름·연락처·주민번호·계좌는
// 사람마다 달라서 여기서 안 바꿈. 체류자격·만료일은 119 SQL 뒤에만. 검사: dailyWorkerBulkEdit.test.ts
import { isVisaOption, visaLabel } from "@/lib/dailyWorkerVisa";

export const WORKER_BULK_KEEP = "__keep__";
/** 체류자격·만료일을 빈칸으로 */
export const WORKER_BULK_CLEAR = "__clear__";

export const WORKER_STATUS_OPTIONS = [
  { value: "active", label: "근무중" },
  { value: "ended", label: "종료" },
];

export type WorkerBulkPatch = {
  office_id?: string;
  status?: string;
  grade?: string;
  nationality?: string;
  visa_status?: string | null;
  visa_expiry?: string | null;
};

/** 폼 값 → 바꿀 칸. 빈칸·"그대로"는 건너뜀, 이상한 값은 아무것도 안 바꾸고 이유를 돌려줌. */
export function workerBulkPatchFromForm(
  get: (key: string) => string | null,
  officeIds: string[]
): { patch: WorkerBulkPatch; error?: string } {
  const patch: WorkerBulkPatch = {};
  const office = get("office_id");
  if (office && office !== WORKER_BULK_KEEP) {
    if (!officeIds.includes(office)) return { patch: {}, error: "인력사무소를 목록에서 골라 주세요." };
    patch.office_id = office;
  }
  const status = get("status");
  if (status && status !== WORKER_BULK_KEEP) {
    if (!WORKER_STATUS_OPTIONS.some((o) => o.value === status)) return { patch: {}, error: "상태 값이 올바르지 않습니다." };
    patch.status = status;
  }
  const grade = (get("grade") ?? "").trim();
  if (grade) patch.grade = grade;
  const nationality = (get("nationality") ?? "").trim();
  if (nationality) patch.nationality = nationality;

  const visa = get("visa_status");
  if (visa === WORKER_BULK_CLEAR) patch.visa_status = null;
  else if (visa && visa !== WORKER_BULK_KEEP) {
    if (!isVisaOption(visa)) return { patch: {}, error: "체류자격을 목록에서 골라 주세요." };
    patch.visa_status = visa;
  }
  const expiry = (get("visa_expiry") ?? "").trim();
  if (expiry === WORKER_BULK_CLEAR) patch.visa_expiry = null;
  else if (expiry) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiry) || Number.isNaN(Date.parse(`${expiry}T00:00:00Z`))) {
      return { patch: {}, error: "체류 만료일 날짜가 올바르지 않습니다." };
    }
    patch.visa_expiry = expiry;
  }
  return { patch };
}

export function workerBulkFieldCount(patch: WorkerBulkPatch) {
  return Object.keys(patch).length;
}

export function workerBulkHasVisa(patch: WorkerBulkPatch) {
  return patch.visa_status !== undefined || patch.visa_expiry !== undefined;
}

/** 바꾸기 전 확인창 글 — 바꿀 칸을 한 줄씩 */
export function workerBulkConfirmText(count: number, patch: WorkerBulkPatch, officeName: (id: string) => string): string {
  const lines = [`선택한 근로자 ${count}명을 이렇게 바꿀까요?`];
  if (patch.office_id !== undefined) lines.push(`· 인력사무소 → ${officeName(patch.office_id)}`);
  if (patch.status !== undefined) lines.push(`· 상태 → ${WORKER_STATUS_OPTIONS.find((o) => o.value === patch.status)?.label ?? patch.status}`);
  if (patch.grade !== undefined) lines.push(`· 등급 → ${patch.grade}`);
  if (patch.nationality !== undefined) lines.push(`· 국적 → ${patch.nationality}`);
  if (patch.visa_status !== undefined) lines.push(`· 체류자격 → ${patch.visa_status === null ? "(빈칸)" : visaLabel(patch.visa_status)}`);
  if (patch.visa_expiry !== undefined) lines.push(`· 체류 만료일 → ${patch.visa_expiry ?? "(빈칸)"}`);
  lines.push("이름·연락처·주민번호·계좌 등 다른 칸은 그대로예요.");
  return lines.join("\n");
}
