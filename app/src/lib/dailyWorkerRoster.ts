// 일용직 근로자 명단 엑셀·PDF(인쇄)(12/29 사용자 요청 "일용직 근로자 명단 엑셀·pdf로 다운", 사용자 결정 — 주민번호·은행·계좌번호는 받을 때마다
// 고르기(기본 빼기), PDF는 인쇄 창에서 "PDF로 저장"). 엑셀과 인쇄 표가 같은 칸·같은 줄을 쓰게 여기서만 만듦. 줄 순서는 화면 기본 순서 그대로
// (근무중 먼저 → 이름순 — `dailyWorkersOrder`), 인력사무소를 고른 화면이면 그 사무소만. 체류자격·체류 만료일(119 SQL)은 칸이 있을 때만(visa).
import { visaLabel } from "@/lib/dailyWorkerVisa";

export type RosterWorker = {
  name?: string | null;
  grade?: string | null;
  birth_date?: string | null;
  resident_id?: string | null;
  phone?: string | null;
  nationality?: string | null;
  visa_status?: string | null;
  visa_expiry?: string | null;
  current_location?: string | null;
  status?: string | null;
  language_ability?: string | null;
  other_ability?: string | null;
  bank_name?: string | null;
  account_number?: string | null;
  memo?: string | null;
  registered_at?: string | null;
  daily_worker_offices?: { name?: string | null } | null;
};

type Column = { label: string; value: (w: RosterWorker) => string; private?: boolean; wide?: boolean; visa?: boolean };

const text = (v: string | null | undefined) => (v ?? "").trim();

export function workerStatusLabel(status: string | null | undefined): string {
  if (status === "active") return "근무중";
  if (status === "ended") return "종료";
  return text(status);
}

const COLUMNS: Column[] = [
  { label: "인력사무소", value: (w) => text(w.daily_worker_offices?.name) },
  { label: "이름", value: (w) => text(w.name) },
  { label: "등급", value: (w) => text(w.grade) },
  { label: "생년월일", value: (w) => text(w.birth_date) },
  { label: "주민번호", value: (w) => text(w.resident_id), private: true },
  { label: "연락처", value: (w) => text(w.phone) },
  { label: "국적", value: (w) => text(w.nationality) },
  { label: "체류자격", value: (w) => visaLabel(w.visa_status), visa: true },
  { label: "체류 만료일", value: (w) => text(w.visa_expiry), visa: true },
  { label: "상태", value: (w) => workerStatusLabel(w.status) },
  { label: "현재 위치", value: (w) => text(w.current_location) },
  { label: "언어능력", value: (w) => text(w.language_ability) },
  { label: "기타능력", value: (w) => text(w.other_ability) },
  { label: "은행", value: (w) => text(w.bank_name), private: true },
  { label: "계좌번호", value: (w) => text(w.account_number), private: true },
  { label: "메모", value: (w) => text(w.memo), wide: true },
  { label: "등록일", value: (w) => text(w.registered_at) },
];

export type Roster = { headers: string[]; rows: string[][]; wide: boolean[] };

/** 명단 칸·줄 — 맨 앞 "번호"(1부터). includePrivate가 아니면 주민번호·은행·계좌번호 칸을 아예 뺌, visa가 아니면(119 전) 체류 칸을 뺌 */
export function rosterTable(workers: RosterWorker[], includePrivate: boolean, visa = false): Roster {
  const cols = COLUMNS.filter((c) => (includePrivate || !c.private) && (visa || !c.visa));
  return {
    headers: ["번호", ...cols.map((c) => c.label)],
    rows: workers.map((w, i) => [String(i + 1), ...cols.map((c) => c.value(w))]),
    wide: [false, ...cols.map((c) => c.wide === true)],
  };
}

/** 파일·인쇄 제목 — "일용직 근로자 명단(가짜 인력)_2026-12-29" */
export function rosterTitle(officeName: string | null, today: string, selectedCount = 0): string {
  return `일용직 근로자 명단${officeName ? `(${officeName})` : ""}${selectedCount > 0 ? `(선택 ${selectedCount}명)` : ""}_${today}`;
}

/**
 * 받을 명단(12/29 사용자 요청 "선택한 일용공만 다운·인쇄") — 표에서 체크한 사람이 있으면 그 사람만(화면 순서 그대로),
 * 없으면 지금 보이는 명단 전부. 체크한 id 중 지금 명단에 없는 것은 무시.
 */
export function pickRosterWorkers<T extends { id: string }>(workers: T[], selectedIds: string[]): T[] {
  if (selectedIds.length === 0) return workers;
  const chosen = new Set(selectedIds);
  return workers.filter((w) => chosen.has(w.id));
}

/** 근무중·종료 인원 요약 — "총 5명 (근무중 3 · 종료 2)" */
export function rosterSummary(workers: Pick<RosterWorker, "status">[]): string {
  const active = workers.filter((w) => workerStatusLabel(w.status) === "근무중").length;
  const ended = workers.filter((w) => workerStatusLabel(w.status) === "종료").length;
  const other = workers.length - active - ended;
  const parts = [`근무중 ${active}`, `종료 ${ended}`];
  if (other > 0) parts.push(`기타 ${other}`);
  return `총 ${workers.length}명 (${parts.join(" · ")})`;
}
