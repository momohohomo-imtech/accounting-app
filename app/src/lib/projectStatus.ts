export const PROJECT_STATUS_OPTIONS = [
  { value: "review", label: "검토중" },
  { value: "ongoing", label: "진행중" },
  // 선지급 공사(12/31 사용자 요청 "공사 완료 전에 선지급 공사 추가") — 공사 완료 전에 돈을 미리 받은 공사. 사용자 결정: 수금 예정액·미수 금액에는
  // 안 넣고(RECEIVABLE_STATUSES 밖), 예상 이익·미발행·프로젝트 고르기 기본 목록은 진행중과 같게(isUnderConstruction), 목록 색 주황.
  { value: "prepaid", label: "선지급 공사", color: "orange" as const },
  { value: "done", label: "공사 완료", color: "green" as const },
  { value: "done_awaiting_payment", label: "완료 수금대기", color: "blue" as const },
  { value: "collected", label: "수금 완료", color: "red" as const },
  { value: "merged", label: "타 프로젝트 귀속" },
  { value: "etc", label: "기타" },
];

// 수금 완료 전(= 이 값이 아닌) 프로젝트 행을 목록에서 옅은 빨강 배경으로 강조하는 데 씀.
export const PROJECT_STATUS_COLLECTED = "collected";
// 완료 수금대기 상태는 목록에서 옅은 파랑 배경으로 별도 강조하는 데 씀.
export const PROJECT_STATUS_AWAITING_PAYMENT = "done_awaiting_payment";
// 검토중(아직 수주 전) — 발주액은 예상 매출·예상 이익 같은 합계 계산에 넣지 않음(사용자 요청, lib/projectProfit.ts).
export const PROJECT_STATUS_REVIEW = "review";
export const PROJECT_STATUS_PREPAID = "prepaid";
// 아직 공사 중인 상태(진행중·선지급 공사) — 거래 등록·작업일지의 프로젝트 고르기 기본 목록, 대시보드 "추가 매출·매입이 더 생길 수 있음" 판단.
export function isUnderConstruction(status: string | null | undefined) {
  return status === "ongoing" || status === PROJECT_STATUS_PREPAID;
}
// 끝나지 않은 프로젝트 = 수금 완료 전(진행중·선지급 공사·공사 완료·완료 수금대기 — 12/31 사용자 결정 "수금 완료 전까지"). 귀속 연도가 지나도
// 올해(와 다음 해) 프로젝트 목록에 "○○년" 표시와 함께 계속 보임 — 수금 완료로 바꾸면 빠짐. 검토중·기타·타 프로젝트 귀속(어미를 따라감)은 아님.
export const OPEN_PROJECT_STATUSES = ["ongoing", PROJECT_STATUS_PREPAID, "done", PROJECT_STATUS_AWAITING_PAYMENT] as const;
// 타 프로젝트 귀속 — 자기 상태가 없어 어미 프로젝트의 상태를 물려받음(목록 상태색·이익 예상 계산).
export const PROJECT_STATUS_MERGED = "merged";

export function projectStatusLabel(status: string | null | undefined) {
  return PROJECT_STATUS_OPTIONS.find((o) => o.value === status)?.label ?? status ?? "-";
}
