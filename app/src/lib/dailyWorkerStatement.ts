import { formatDate } from "@/lib/format";

// 세무사 제출용 일용직 사용내역서(일용직 관리 → 세무사 제출용) 계산 — 현장마다 하루 간격 이내로 이어진 날을 한 묶음으로 소계, 근로자마다
// 그 달 몇 번째 사용일인지(한 달 7일 넘으면 경고). 표(`DailyWorkerUsageStatementTable`)·엑셀이 같이 씀. 검사: dailyWorkerStatement.test.ts

export type StatementRow = {
  id: string;
  use_date: string;
  daily_worker_id: string;
  name: string;
  resident_id: string | null;
  phone: string | null;
  /** 체류자격(119 SQL 뒤에만 — 세무사 제출용 사용내역서 칸) */
  visa_status?: string | null;
  daily_wage: number | null;
  note: string | null;
  site_id: string | null;
  site_name: string | null;
};

type BlockRow = StatementRow & { monthlyCount: number };

export type StatementBlock = { id: string; siteName: string; rows: BlockRow[]; amount: number; days: number };


const NO_SITE_LABEL = "현장 미지정";

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
// 한 사람당 한 달 최대 사용일수 — 이 날짜를 넘어가면(8일째부터) 카운트를 빨간 글씨로 경고.
export const MONTHLY_DAY_LIMIT = 7;

export function blockDateLabel(block: StatementBlock) {
  const first = block.rows[0];
  const last = block.rows[block.rows.length - 1];
  return block.rows.length > 1 ? `${formatDate(first.use_date)} ~ ${formatDate(last.use_date)}` : formatDate(first.use_date);
}

// 현장의 날짜가 하루 간격 이내로 이어지면(같은 날 여러 근로자 포함) 한 블록으로 묶어 소계를 낸다.
// 블록이 바뀌는 지점(다른 현장으로 넘어가거나 날짜가 끊길 때)마다 새 블록이 시작된다.
export function buildStatementBlocks(rows: StatementRow[]): StatementBlock[] {
  const byWorker = new Map<string, StatementRow[]>();
  const bySite = new Map<string, StatementRow[]>();
  for (const r of rows) {
    const workerList = byWorker.get(r.daily_worker_id) ?? [];
    workerList.push(r);
    byWorker.set(r.daily_worker_id, workerList);

    const siteKey = r.site_id ?? "__none__";
    const siteList = bySite.get(siteKey) ?? [];
    siteList.push(r);
    bySite.set(siteKey, siteList);
  }

  // 근로자별로 그 달 몇 번째 사용일인지(연속 여부와 무관하게 그 달 누적) 미리 계산 — 전체 달을 볼 때도 달마다 1일째부터(한 달 사용일 한도 경고용).
  const monthlyCountByRowId = new Map<string, number>();
  for (const list of byWorker.values()) {
    const sorted = [...list].sort((a, b) => a.use_date.localeCompare(b.use_date));
    const countByMonth = new Map<string, number>();
    for (const r of sorted) {
      const month = r.use_date.slice(0, 7);
      const n = (countByMonth.get(month) ?? 0) + 1;
      countByMonth.set(month, n);
      monthlyCountByRowId.set(r.id, n);
    }
  }

  const blocks: StatementBlock[] = [];
  for (const group of bySite.values()) {
    // 같은 날짜끼리는 이름을 가나다순으로 정렬.
    const sorted = [...group].sort(
      (a, b) => a.use_date.localeCompare(b.use_date) || a.name.localeCompare(b.name, "ko")
    );
    let run: StatementRow[] = [];
    let runLastDate = "";

    const flushRun = () => {
      if (run.length === 0) return;
      const blockRows = run.map((r) => ({ ...r, monthlyCount: monthlyCountByRowId.get(r.id) ?? 1 }));
      const amount = run.reduce((s, r) => s + (r.daily_wage ?? 0), 0);
      const days = new Set(run.map((r) => r.use_date)).size;
      blocks.push({
        id: `${run[0].site_id ?? "none"}:${run[0].use_date}`,
        siteName: run[0].site_name ?? NO_SITE_LABEL,
        rows: blockRows,
        amount,
        days,
      });
      run = [];
    };

    sorted.forEach((r) => {
      if (run.length === 0) {
        run.push(r);
        runLastDate = r.use_date;
        return;
      }
      const diffDays = Math.round((new Date(r.use_date).getTime() - new Date(runLastDate).getTime()) / ONE_DAY_MS);
      if (diffDays <= 1) {
        run.push(r);
        runLastDate = r.use_date;
      } else {
        flushRun();
        run.push(r);
        runLastDate = r.use_date;
      }
    });
    flushRun();
  }

  // 현장과 무관하게, 블록의 마지막(가장 최근) 날짜 기준으로 최신이 위로 오게 정렬.
  blocks.sort((a, b) => {
    const aLast = a.rows[a.rows.length - 1].use_date;
    const bLast = b.rows[b.rows.length - 1].use_date;
    return bLast.localeCompare(aLast);
  });

  return blocks;
}
