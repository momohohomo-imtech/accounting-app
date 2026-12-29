// 일용직 근로자 체류자격·체류 만료일(12/29 사용자 요청, 119 SQL `daily_workers.visa_status`·`visa_expiry`, 사용자 결정 "목록에서 고르기" +
// "만료일도 넣기"). 체류자격은 아래 목록의 값(코드)을 그대로 저장 — 표·명단 엑셀/PDF·세무사 제출용 사용내역서는 visaLabel로 보여 줌.
// 만료일이 지났으면 빨강, VISA_SOON_DAYS일 안이면 주황(내국인은 만료일과 상관없이 표시 안 함). 119 실행 전엔 칸을 숨김(visaReady).
// 검사: dailyWorkerVisa.test.ts

export const VISA_DOMESTIC = "내국인";

export const VISA_OPTIONS: { value: string; label: string }[] = [
  { value: VISA_DOMESTIC, label: "내국인(해당 없음)" },
  { value: "E-9", label: "E-9 비전문취업" },
  { value: "H-2", label: "H-2 방문취업" },
  { value: "F-4", label: "F-4 재외동포" },
  { value: "F-5", label: "F-5 영주" },
  { value: "F-6", label: "F-6 결혼이민" },
  { value: "F-2", label: "F-2 거주" },
  { value: "E-7", label: "E-7 특정활동" },
  { value: "D-2", label: "D-2 유학" },
  { value: "G-1", label: "G-1 기타" },
  { value: "기타", label: "기타" },
];

/** 표·문서에 보일 글자 — 목록 값이면 이름까지, 목록에 없는 글자(예전 값)는 그대로, 빈칸은 "" */
export function visaLabel(value: string | null | undefined): string {
  const v = (value ?? "").trim();
  if (!v) return "";
  if (v === VISA_DOMESTIC) return VISA_DOMESTIC;
  return VISA_OPTIONS.find((o) => o.value === v)?.label ?? v;
}

export function isVisaOption(value: string): boolean {
  return VISA_OPTIONS.some((o) => o.value === value);
}

/**
 * 수정 칸의 체류자격 고르기 항목 — 맨 앞 빈칸(없으면 체류자격을 안 적은 근로자를 고칠 때 첫 항목이 저절로 저장됨) + 목록 +
 * 근로자에게 저장돼 있는데 목록에 없는 값(목록을 바꾸기 전 값·SQL 편집기로 넣은 값). 없는 값을 항목에서 빼면 그 근로자를 고칠 때
 * 고르기 칸이 빈칸으로 보여 다른 칸만 고쳐도 체류자격이 지워졌음(메모장 구분 memoCategoryTabs와 같은 이유).
 */
export function visaSelectOptions(storedValues: (string | null | undefined)[]): { value: string; label: string }[] {
  const extra = Array.from(
    new Set(storedValues.map((v) => (v ?? "").trim()).filter((v) => v && !isVisaOption(v)))
  ).sort((a, b) => a.localeCompare(b, "ko"));
  return [{ value: "", label: "— 선택 안 함 —" }, ...VISA_OPTIONS, ...extra.map((v) => ({ value: v, label: `${v} (목록에 없음)` }))];
}

/** "YYYY-MM-DD" 모양이고 실제 있는 날짜인지(2026-02-30 같은 날은 아님) — 체류 만료일 저장 전 검사 */
export function isDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const t = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === value;
}

export const VISA_SOON_DAYS = 30;

export type VisaExpiryState = { kind: "none" } | { kind: "expired"; days: number } | { kind: "soon"; days: number } | { kind: "ok"; days: number };

const DAY_MS = 24 * 60 * 60 * 1000;

/** 만료일 상태 — today는 한국 날짜 "YYYY-MM-DD". 만료일 당일까지는 체류 가능(0일 남음 = 주황), 다음 날부터 만료(빨강). */
export function visaExpiryState(
  visaStatus: string | null | undefined,
  expiry: string | null | undefined,
  today: string
): VisaExpiryState {
  const e = (expiry ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e) || (visaStatus ?? "").trim() === VISA_DOMESTIC) return { kind: "none" };
  const days = Math.round((Date.parse(`${e}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
  if (days < 0) return { kind: "expired", days: -days };
  if (days <= VISA_SOON_DAYS) return { kind: "soon", days };
  return { kind: "ok", days };
}

/** 표 위 안내 한 줄 — 근무중 근로자만 셈. 없으면 null */
export function visaAlertSummary(
  workers: { status?: string | null; visa_status?: unknown; visa_expiry?: unknown }[],
  today: string
): { expired: number; soon: number } | null {
  let expired = 0;
  let soon = 0;
  for (const w of workers) {
    if ((w.status ?? "active") !== "active") continue;
    const st = visaExpiryState(
      typeof w.visa_status === "string" ? w.visa_status : null,
      typeof w.visa_expiry === "string" ? w.visa_expiry : null,
      today
    );
    if (st.kind === "expired") expired++;
    else if (st.kind === "soon") soon++;
  }
  return expired + soon > 0 ? { expired, soon } : null;
}

type ProbeClient = {
  from: (table: string) => { select: (columns: string) => { limit: (n: number) => PromiseLike<{ error: unknown }> } };
};

/** 119 SQL을 실행했는지(체류자격 칸이 있는지) — 없으면 칸·일괄 변경의 체류자격·사용내역서 칸을 숨김 */
export async function visaReady(supabase: ProbeClient): Promise<boolean> {
  try {
    const { error } = await supabase.from("daily_workers").select("visa_status").limit(1);
    return !error;
  } catch {
    return false;
  }
}
