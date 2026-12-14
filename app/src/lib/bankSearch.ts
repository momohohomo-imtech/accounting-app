// 은행 거래내역 검색(12/10 사용자 요청 "은행거래 이름 검색 기능, 금액 검색과 년·달별로 색인 기능 — 같은 검색 색인 기능") — 매입매출장 검색
// (lib/ledgerSearch.ts)과 같은 방식: 고른 연도·기간·입출금·계좌 안에서 내용·매칭 거래처(등록 거래처 이름·직접 적은 이름)를 글자로 찾음 —
// 띄어 쓴 낱말은 모두 들어 있어야 하고, 띄어쓰기·대소문자는 무시. 숫자를 적으면 금액이 같은 거래도(쉼표·"원"·"만" 단위 — "150,000"·"15만원"·
// "1.5만"), "10만~20만"처럼 물결표로 범위(앞이나 뒤를 비우면 이상·이하). 연도 "전체"면 모든 해에서. 건수·입출금 합계·연·월별 색인·주소도 여기서.
// 화면 강조는 lib/searchHighlight.ts. 검사: bankSearch.test.ts

import { searchTerms } from "@/lib/ledgerSearch";

export type BankSearchRow = {
  id: string;
  trans_date: string;
  direction: string;
  description: string | null;
  amount: number;
  matched_client_name_raw: string | null;
  transfer_group_id?: string | null;
  clients?: { name: string } | null;
};

const squash = (s: string) => s.normalize("NFC").toLowerCase().replace(/\s+/g, "");

/** 검색어 → 낱말 — "15만 원"·"10만 ~ 20만"처럼 숫자 뒤 단위·물결표 옆 빈칸은 붙여서 한 낱말로 */
export function bankSearchTerms(query: string | null | undefined): string[] {
  const joined = (query ?? "")
    .slice(0, 100)
    .replace(/[～〜]/g, "~")
    .replace(/\s*~\s*/g, "~")
    .replace(/(\d)\s+(만원|만|원)(?=\s|~|$)/g, "$1$2")
    .replace(/만\s+원(?=\s|~|$)/g, "만원");
  return searchTerms(joined);
}

/** 금액 낱말 → 원 — "150,000"·"150000원"·"15만"·"15만원"·"1.5만". 금액이 아니면 null */
export function parseAmountTerm(term: string): number | null {
  const m = /^(\d+(?:\.\d+)?)(만)?원?$/.exec(term.replace(/,/g, ""));
  if (!m) return null;
  if (!m[2] && m[1].includes(".")) return null; // 원 단위는 정수만
  const n = Number(m[1]) * (m[2] ? 10000 : 1);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** 금액 범위 낱말 — "10만~20만"·"100000~200000"·"~5만"(이하)·"5만~"(이상). 범위가 아니면 null */
export function parseAmountRange(term: string): { min: number; max: number } | null {
  const parts = term.split("~");
  if (parts.length !== 2 || (parts[0] === "" && parts[1] === "")) return null;
  const min = parts[0] === "" ? 0 : parseAmountTerm(parts[0]);
  const max = parts[1] === "" ? Infinity : parseAmountTerm(parts[1]);
  if (min === null || max === null) return null;
  return min <= max ? { min, max } : { min: max, max: min };
}

/** 낱말 하나가 금액으로 맞는지(같은 금액·범위 안) — 금액 낱말이 아니면 false */
export function amountMatchesTerm(amount: number, term: string): boolean {
  const value = Math.abs(amount);
  const exact = parseAmountTerm(term);
  if (exact !== null) return value === exact;
  const range = parseAmountRange(term);
  return range !== null && value >= range.min && value <= range.max;
}

const textFields = (row: BankSearchRow) =>
  [row.description, row.clients?.name, row.matched_client_name_raw].filter((s): s is string => Boolean(s)).map(squash);

/** 한 거래가 낱말을 모두 담는지 + 금액으로 맞은 낱말이 있는지(금액 칸 강조) */
export function matchBankSearch(row: BankSearchRow, terms: string[]): { hit: boolean; amount: boolean } {
  if (terms.length === 0) return { hit: true, amount: false };
  const fields = textFields(row);
  let amount = false;
  for (const term of terms) {
    const byAmount = amountMatchesTerm(row.amount, term);
    if (byAmount) amount = true;
    if (!byAmount && !fields.some((f) => f.includes(term))) return { hit: false, amount: false };
  }
  return { hit: true, amount };
}

/** 검색어로 거른 거래 — 검색어가 없으면 그대로 */
export function applyBankSearch<T extends BankSearchRow>(rows: T[], query: string | null | undefined): T[] {
  const terms = bankSearchTerms(query);
  if (terms.length === 0) return rows;
  return rows.filter((r) => matchBankSearch(r, terms).hit);
}

/** 보이는 거래의 건수·입금·출금 합계(계좌 간 이체도 포함 — 몇 건인지 따로) */
export function bankSummary(rows: BankSearchRow[]) {
  let deposit = 0;
  let withdrawal = 0;
  let transfers = 0;
  for (const r of rows) {
    if (r.direction === "입금") deposit += r.amount;
    else withdrawal += r.amount;
    if (r.transfer_group_id) transfers += 1;
  }
  return { count: rows.length, deposit, withdrawal, transfers };
}

export type BankMonthIndexYear = { year: number; count: number; months: { month: number; count: number }[] };

/** 연·월별 색인 — 해는 최근 먼저, 달은 1월부터. 두 달 이상에 걸칠 때만(한 달뿐이면 빈 목록) */
export function bankMonthIndex(rows: BankSearchRow[]): BankMonthIndexYear[] {
  const byYear = new Map<number, Map<number, number>>();
  for (const r of rows) {
    const year = Number(r.trans_date.slice(0, 4));
    const month = Number(r.trans_date.slice(5, 7));
    if (!year || !month) continue;
    const months = byYear.get(year) ?? new Map<number, number>();
    months.set(month, (months.get(month) ?? 0) + 1);
    byYear.set(year, months);
  }
  const distinct = [...byYear.values()].reduce((n, m) => n + m.size, 0);
  if (distinct < 2) return [];
  return [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, months]) => ({
      year,
      count: [...months.values()].reduce((s, n) => s + n, 0),
      months: [...months.entries()].sort((a, b) => a[0] - b[0]).map(([month, count]) => ({ month, count })),
    }));
}

export type BankListParams = {
  year: number | "all";
  period: string;
  deposit: boolean;
  withdrawal: boolean;
  excludedAccountIds: string[];
  q?: string;
  /** 체크한 거래만(12/14 — 118 SQL 빨간 줄, ?flag=1) */
  flaggedOnly?: boolean;
};

/** 은행 거래내역 주소 — 연도·기간·입출금·계좌·검색어를 함께(필터를 바꿔도 검색어가 남게). 연도 "전체"면 기간도 전체 */
export function bankListHref(p: BankListParams): string {
  const params = new URLSearchParams({ year: String(p.year), period: p.year === "all" ? "all" : p.period });
  if (!p.deposit) params.set("deposit", "0");
  if (!p.withdrawal) params.set("withdrawal", "0");
  if (p.excludedAccountIds.length > 0) params.set("excludeAccounts", p.excludedAccountIds.join(","));
  const q = p.q?.trim();
  if (q) params.set("q", q);
  if (p.flaggedOnly) params.set("flag", "1");
  return `/bank?${params.toString()}`;
}

/** 지금 보는 범위 글자 — "모든 연도"·"2026년 전체"·"2026년 1분기"·"2026년 5월" */
export function bankScopeLabel(year: number | "all", period: string): string {
  if (year === "all") return "모든 연도";
  if (period === "all") return `${year}년 전체`;
  if (/^q[1-4]$/.test(period)) return `${year}년 ${period.slice(1)}분기`;
  return `${year}년 ${Number(period)}월`;
}
