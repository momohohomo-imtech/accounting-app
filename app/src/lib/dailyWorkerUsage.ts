// 일용직 사용내역(매입장에서 자동으로 모은 인력사무소 매입) 고르기 — 일용직 관리 "일용직 사용내역" 탭과 "사용내역 비교" 탭이 같은 기준을 쓰게.
// 매입 중 거래처(등록 거래처 이름, 없으면 직접 입력 이름)가 인력사무소 이름과 같거나 품목에 "인건비"가 들어간 줄. 정산 전 외상은 부르는 쪽에서
// 먼저 뺌(isLedgerVisible — 대시보드·보고서와 같은 기준). 검사: dailyWorkerUsage.test.ts

export type UsageTxInput = {
  id: string;
  trans_date: string;
  item_name: string | null;
  note1: string | null;
  note2: string | null;
  purchase_amount: number;
  purchase_vat: number;
  client_name: string | null; // 등록 거래처 이름
  client_name_raw: string | null; // 직접 입력 이름
  project_name: string | null;
};

export type UsageRow = {
  id: string;
  trans_date: string;
  client_name: string;
  /** 공급가액 */
  supply: number;
  vat: number;
  /** 합계(공급가액 + 부가세) — 사용내역 탭 "금액" */
  amount: number;
  project_name: string;
  note: string;
  item_name: string;
  /** 거래처가 인력사무소인지(아니면 품목 "인건비"로 들어온 줄) */
  is_office: boolean;
};

export function pickUsageRows(rows: UsageTxInput[], officeNames: ReadonlySet<string>): UsageRow[] {
  return rows
    .map((t) => {
      const client_name = t.client_name ?? t.client_name_raw ?? "-";
      return {
        id: t.id,
        trans_date: t.trans_date,
        client_name,
        supply: t.purchase_amount,
        vat: t.purchase_vat,
        amount: t.purchase_amount + t.purchase_vat,
        project_name: t.project_name ?? "",
        note: t.note1 ?? t.note2 ?? "",
        item_name: t.item_name ?? "",
        is_office: officeNames.has(client_name),
      };
    })
    .filter((t) => t.is_office || t.item_name.includes("인건비"));
}
