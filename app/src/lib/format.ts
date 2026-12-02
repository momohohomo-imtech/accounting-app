import { nowKstParts } from "@/lib/kstDate";

export function formatWon(amount: number | null | undefined) {
  if (amount === null || amount === undefined) return "0원";
  return new Intl.NumberFormat("ko-KR").format(amount) + "원";
}

// 마이너스 금액을 빨간색으로 — 대시보드·부가세 표·이익 계산 상세 등 금액 표시 여러 곳에서 공용.
export function moneyClass(amount: number) {
  return amount < 0 ? "text-red-600" : "";
}

export function formatNumber(amount: number | string | null | undefined) {
  if (amount === null || amount === undefined || amount === "") return "-";
  return new Intl.NumberFormat("ko-KR").format(Number(amount));
}

export function formatDate(date: string | null | undefined) {
  if (!date) return "-";
  return date.slice(0, 10);
}

// 오늘 날짜 "YYYY-MM-DD" — 한국 시각 기준(lib/kstDate.ts, 기기·서버 시간대와 무관). new Date().toISOString().slice(0, 10)는
// UTC라 한국 자정~오전 9시엔 전날이 나옴. 예전엔 기기 시간대 기준이라, 서버(UTC)가 먼저 그린 화면의 날짜칸에 그 시간엔 전날이 잠깐
// 보였음(1월 1일 새벽이면 전년도 12월 31일 — 화면이 뜬 뒤엔 브라우저 시간으로 바뀌어 저장은 맞았음, 12/2 연말 점검에서 가짜 시계로 확인).
export function todayString() {
  return nowKstParts().date;
}

export function formatFileSize(bytes: number | null | undefined) {
  if (!bytes) return "-";
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

/** Sorts by employee_no ascending (numeric-aware); entries without a numeric employee_no go last. */
export function sortByEmployeeNo<T extends { employee_no: string | null }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const na = Number(a.employee_no);
    const nb = Number(b.employee_no);
    const aValid = a.employee_no !== null && a.employee_no !== "" && !Number.isNaN(na);
    const bValid = b.employee_no !== null && b.employee_no !== "" && !Number.isNaN(nb);
    if (aValid && bValid) return na - nb;
    if (aValid) return -1;
    if (bValid) return 1;
    return 0;
  });
}
