// 할 일 줄 강조(12/1 사용자 요청 "오늘 할 일과 수정·삭제가 너무 떨어져서 보기 힘들어요 — 마우스 커서가 올라가면 색으로") — PC는 칸이 넓어
// 내용(왼쪽)과 단추(오른쪽 끝)가 멀어서, 마우스를 올린 줄 전체를 칠하고(앱 표 줄과 같은 색 — ui/Table) 그 줄 단추 글자를 진하게. 키보드로 줄 안
// 단추에 오면 그 줄도. 휴대폰은 마우스가 없어 그대로(단추가 내용 바로 아래). 할 일 탭(오늘·고른 날·지난 일)·대시보드 할 일 창·반복 할 일 표가 같이 씀.
// 단추 하나에 같은 종류(글자색 등) 클래스를 겹치지 않게 단추마다 따로 둠 — 겹치면 어느 쪽이 이길지 빌드 순서에 달림.

/** 줄(li·tr)에 — 마우스를 올리면 칠함, 안의 단추는 group-hover로 진하게 */
export const rowHoverClass = "group transition-colors hover:bg-brand-soft has-focus-visible:bg-brand-soft";

const rowButtonBase =
  "rounded px-1.5 py-0.5 text-xs transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";

/** 수정·일시 중지 등 */
export const rowButtonClass = `${rowButtonBase} text-slate-500 group-hover:text-slate-800 hover:text-slate-900`;
/** 삭제 */
export const rowDeleteButtonClass = `${rowButtonBase} text-slate-500 group-hover:text-slate-800 hover:text-red-600`;
/** 오늘로 */
export const rowTodayButtonClass = `${rowButtonBase} text-brand-dark`;
/** 순서 ▲▼(할 일 탭 그날 목록 — 12/2 순서 바꾸기) — 휴대폰에서 누르기 쉽게 폭을 조금 넓힘 */
export const rowMoveButtonClass = `${rowButtonBase} min-w-7 text-center text-slate-500 group-hover:text-slate-800 hover:text-slate-900`;

// 1순위 줄(12/4 사용자 요청 "1순위 할 일은 빨간색 배경색에 흰 BOLD 글씨") — 안 끝낸 1순위 줄 전체를 빨갛게, 글씨는 흰 굵은 글씨. 마우스를 올리면
// 조금 더 진한 빨강(위 rowHoverClass의 연한 파랑으로 바뀌지 않게 따로), 줄 안 단추도 빨간 바탕에 맞게 흰 글씨.

/** 1순위 줄(li)에 — rowHoverClass 대신 */
export const rowPriorityClass = "group bg-red-600 text-white transition-colors hover:bg-red-700 has-focus-visible:bg-red-700";
/** 1순위 줄의 내용 글씨 */
export const priorityTextClass = "font-bold text-white";
/** 1순위 줄 안 단추(수정·삭제·날짜·오늘로·▲▼) */
export const rowPriorityButtonClass =
  "rounded px-1.5 py-0.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";
/** 1순위 줄의 순서 ▲▼ */
export const rowPriorityMoveButtonClass = `${rowPriorityButtonClass} min-w-7 text-center`;
