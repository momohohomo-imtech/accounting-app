// 일용직 "사용내역 비교"(11/30 사용자 요청 "일용직 사용내역과 세무사 제출용 내역의 차이를 보고 싶어요" + "달 지정해서요 예를 들어 9-11월") —
// 고른 달 범위에서 매입장의 인력사무소 매입(일용직 사용내역 탭 — lib/dailyWorkerUsage.ts)과 세무사 제출용 사용내역서(직접 등록한 근로자·날짜·일급)를
// 달마다·인력사무소마다 나란히. 매입장은 거래일, 사용내역서는 일한 날로 달을 나눔. 차이 = 매입장 공급가액 − 일급 합계(일급엔 부가세가 없어서 공급가액과
// 비교). 고치거나 맞추지는 않고 보여 주기만. 검사: dailyWorkerCompare.test.ts

export const NON_OFFICE_LABEL = "인력사무소 아님(품목 \"인건비\")";
export const NO_OFFICE_LABEL = "소속 사무소 없음";

export type CompareLedgerRow = { trans_date: string; client_name: string; is_office: boolean; supply: number; vat: number };
export type CompareLogRow = { use_date: string; daily_worker_id: string; daily_wage: number | null; office_name: string | null };

export type CompareRow = {
  key: string;
  label: string;
  /** 매입장 줄 수 */
  ledgerCount: number;
  /** 매입장 공급가액 */
  ledgerSupply: number;
  /** 매입장 합계(부가세 포함) */
  ledgerTotal: number;
  /** 사용내역서 인원(같은 사람은 한 명) */
  workers: number;
  /** 사용내역서 일수 — 사람마다 일한 날을 더한 수(연인원) */
  workDays: number;
  /** 일급 합계 */
  wageTotal: number;
  /** 일급을 안 넣은(0원) 날 수 */
  wageMissing: number;
  /** 매입장 공급가액 − 일급 합계 */
  diff: number;
};

type Acc = { ledgerCount: number; ledgerSupply: number; ledgerTotal: number; workerIds: Set<string>; workDays: number; wageTotal: number; wageMissing: number };

function emptyAcc(): Acc {
  return { ledgerCount: 0, ledgerSupply: 0, ledgerTotal: 0, workerIds: new Set(), workDays: 0, wageTotal: 0, wageMissing: 0 };
}

function addLedger(acc: Acc, r: CompareLedgerRow) {
  acc.ledgerCount += 1;
  acc.ledgerSupply += r.supply;
  acc.ledgerTotal += r.supply + r.vat;
}

function addLog(acc: Acc, r: CompareLogRow) {
  acc.workerIds.add(r.daily_worker_id);
  acc.workDays += 1;
  acc.wageTotal += r.daily_wage ?? 0;
  if (!r.daily_wage) acc.wageMissing += 1;
}

function toRow(key: string, label: string, acc: Acc): CompareRow {
  return {
    key,
    label,
    ledgerCount: acc.ledgerCount,
    ledgerSupply: acc.ledgerSupply,
    ledgerTotal: acc.ledgerTotal,
    workers: acc.workerIds.size,
    workDays: acc.workDays,
    wageTotal: acc.wageTotal,
    wageMissing: acc.wageMissing,
    diff: acc.ledgerSupply - acc.wageTotal,
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** 고른 해의 달 범위(둘 다 포함) 첫날·끝날 */
export function monthRangeDates(year: number, startMonth: number, endMonth: number): { from: string; to: string } {
  const lastDay = new Date(Date.UTC(year, endMonth, 0)).getUTCDate();
  return { from: `${year}-${pad(startMonth)}-01`, to: `${year}-${pad(endMonth)}-${pad(lastDay)}` };
}

/**
 * 달마다(범위 안 모든 달 — 둘 다 없는 달도 0으로)·인력사무소마다·전체 합계. 범위 밖 날짜는 뺌. 인력사무소 줄은 이름순, 인력사무소가 아닌
 * 매입("인건비" 품목)·소속 사무소 없는 근로자는 맨 뒤.
 */
export function compareDailyWorkerUsage({
  ledger,
  logs,
  year,
  startMonth,
  endMonth,
}: {
  ledger: CompareLedgerRow[];
  logs: CompareLogRow[];
  year: number;
  startMonth: number;
  endMonth: number;
}): { months: CompareRow[]; offices: CompareRow[]; total: CompareRow } {
  const { from, to } = monthRangeDates(year, startMonth, endMonth);
  const inRange = (d: string) => d >= from && d <= to;
  const byMonth = new Map<string, Acc>();
  for (let m = startMonth; m <= endMonth; m += 1) byMonth.set(`${year}-${pad(m)}`, emptyAcc());
  const byOffice = new Map<string, Acc>();
  const total = emptyAcc();
  const officeAcc = (key: string) => {
    let acc = byOffice.get(key);
    if (!acc) byOffice.set(key, (acc = emptyAcc()));
    return acc;
  };

  for (const r of ledger) {
    if (!inRange(r.trans_date)) continue;
    const month = byMonth.get(r.trans_date.slice(0, 7));
    if (month) addLedger(month, r);
    addLedger(officeAcc(r.is_office ? r.client_name : NON_OFFICE_LABEL), r);
    addLedger(total, r);
  }
  for (const r of logs) {
    if (!inRange(r.use_date)) continue;
    const month = byMonth.get(r.use_date.slice(0, 7));
    if (month) addLog(month, r);
    addLog(officeAcc(r.office_name ?? NO_OFFICE_LABEL), r);
    addLog(total, r);
  }

  const months = [...byMonth].map(([key, acc]) => toRow(key, `${Number(key.slice(5, 7))}월`, acc));
  const last = (k: string) => (k === NON_OFFICE_LABEL ? 2 : k === NO_OFFICE_LABEL ? 1 : 0);
  const offices = [...byOffice]
    .sort(([a], [b]) => last(a) - last(b) || a.localeCompare(b, "ko"))
    .map(([key, acc]) => toRow(key, key, acc));
  return { months, offices, total: toRow("total", "합계", total) };
}

/** 차이 글자 — "같음" / "매입장이 ○원 많음" / "사용내역서가 ○원 많음" */
export function diffText(diff: number): string {
  if (diff === 0) return "같음";
  const won = `${Math.abs(diff).toLocaleString("ko-KR")}원`;
  return diff > 0 ? `매입장이 ${won} 많음` : `사용내역서가 ${won} 많음`;
}
