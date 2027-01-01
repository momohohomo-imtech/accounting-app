// 거래 등록 카테고리 자동 선택(1/1 사용자 요청 "거래처 자유입력 시·거래처 선택 시 이전 카테고리를 기본 선택해 주고, 자동 지정 시 빨간 바탕으로
// 한눈에 — 자동으로 선택 처음만", 사용자 결정 "기본 카테고리 먼저" + "비어 있을 때만", DB 변경 없음).
// - 고를 카테고리: 등록 거래처에 정해 둔 기본 카테고리(거래처 관리) → 없으면 그 거래처(등록 거래처는 id, 직접 입력은 같은 이름)의 같은 구분
//   (매입·매출) 가장 최근 거래 카테고리(최근 3년 — lib/actions/clientItemHistory.ts). 카테고리 목록에 없는 id는 안 씀.
// - 카테고리 칸이 비어 있을 때만 자동으로 고름 — 직접 고른 카테고리는 거래처를 바꿔도 그대로. 자동으로 고른 칸은 빨간 바탕(직접 바꾸면 보통 색).
// - 거래처(또는 구분)가 바뀌면 자동으로 고른 값만 빼고 새 거래처 것으로 다시(직접 입력 이름을 치는 중 잠깐 맞은 다른 이름의 카테고리가 남지 않게).
// - 화면을 열 때(수정 화면 포함)는 아무것도 안 바꿈 — 지금 거래처는 이미 살펴본 것으로 시작(initialAutoMark).
// TransactionForm의 위쪽 카테고리(품목 1줄)·줄 카테고리(2줄 이상)가 같은 규칙. 검사: autoCategory.test.ts

/** 거래처의 구분별 가장 최근 거래 카테고리(없으면 null) */
export type LastCategoryByType = { 매입: string | null; 매출: string | null };

export type AutoCategorySource = "default" | "last";

/** 고를 카테고리 — id와 어디서 왔는지(거래처 기본·최근 거래). null = 없음, undefined = 아직 불러오는 중 */
export type CategorySuggestion = { id: string; from: AutoCategorySource } | null | undefined;

export type AutoCategoryMark = {
  /** 마지막으로 살펴본 열쇠(구분 + 거래처) — 같은 열쇠면 다시 고르지 않음 */
  seen: string | null;
  /** 자동으로 고른 카테고리 id(직접 바꾸면 null) — 칸 값이 이것과 같을 때만 빨간 바탕 */
  auto: string | null;
  from: AutoCategorySource | null;
};

export const NO_AUTO_MARK: AutoCategoryMark = { seen: null, auto: null, from: null };

/** 살펴볼 열쇠 — 구분이 바뀌어도 다시(매입·매출은 최근 거래 카테고리가 다름). clientKey = lib/transactionLines.ts의 clientHistoryKey */
export function autoCategoryKey(type: string, clientKey: string | null): string | null {
  return clientKey ? `${type}|${clientKey}` : null;
}

/** 화면을 열 때의 표시 — 지금 거래처는 이미 살펴본 것으로(열자마자 카테고리를 바꾸지 않게) */
export function initialAutoMark(key: string | null): AutoCategoryMark {
  return { seen: key, auto: null, from: null };
}

/** 칸 값이 자동으로 고른 그 값인지(빨간 바탕) */
export function isAutoPicked(mark: AutoCategoryMark | undefined, current: string): boolean {
  return Boolean(mark && mark.auto !== null && mark.auto === current);
}

/** 직접 바꿨을 때 — 자동 표시만 지움(살펴본 열쇠는 그대로라 같은 거래처에선 다시 안 고름) */
export function clearAutoMark(mark: AutoCategoryMark | undefined): AutoCategoryMark {
  return { seen: mark?.seen ?? null, auto: null, from: null };
}

/**
 * 고를 카테고리: 등록 거래처의 기본 카테고리 먼저 → 같은 구분 가장 최근 거래 카테고리.
 * clientDefault는 등록 거래처일 때만 넘김. last가 없으면 아직 불러오는 중(undefined).
 */
export function categorySuggestion(input: {
  clientKey: string | null;
  type: "매입" | "매출";
  clientDefault?: string | null;
  last?: LastCategoryByType;
  validIds: ReadonlySet<string>;
}): CategorySuggestion {
  if (!input.clientKey) return null;
  if (input.clientDefault && input.validIds.has(input.clientDefault)) return { id: input.clientDefault, from: "default" };
  if (!input.last) return undefined;
  const id = input.last[input.type];
  return id && input.validIds.has(id) ? { id, from: "last" } : null;
}

/**
 * 거래처(또는 구분)가 바뀌었을 때 카테고리 칸을 한 번 살핌. 바꿀 게 없으면 null.
 * - 이미 살펴본 열쇠면 그대로(직접 비운 칸도 같은 거래처에선 다시 안 채움).
 * - 열쇠가 바뀌면: 자동으로 고른 값이 칸에 그대로 있으면 먼저 뺌(예전 거래처 것) → 새 거래처 카테고리를 빈칸에만.
 * - 아직 불러오는 중이면 예전 자동 값만 빼 두고 살펴본 것으로 치지 않음(불러오면 다시 — 그사이 직접 고르면 그 값 그대로).
 */
export function stepAutoCategory(
  mark: AutoCategoryMark,
  key: string | null,
  suggestion: CategorySuggestion,
  current: string
): { category: string; mark: AutoCategoryMark } | null {
  if (key === mark.seen) return null;
  const stale = isAutoPicked(mark, current);
  const base = stale ? "" : current;
  if (key !== null && suggestion === undefined) {
    if (mark.auto === null && mark.seen === null) return null;
    return { category: base, mark: NO_AUTO_MARK };
  }
  if (suggestion && base === "") return { category: suggestion.id, mark: { seen: key, auto: suggestion.id, from: suggestion.from } };
  return { category: base, mark: { seen: key, auto: null, from: null } };
}

type MarkedLine = {
  category_id: string;
  client_id: string;
  client_name_raw: string;
  cat_mark?: AutoCategoryMark;
};

const carried = (m: AutoCategoryMark | undefined, category: string): AutoCategoryMark =>
  m ? { seen: m.seen, ...(isAutoPicked(m, category) ? { auto: m.auto, from: m.from } : { auto: null, from: null }) } : NO_AUTO_MARK;

/**
 * 품목 줄 수가 바뀔 때(lib/transactionLines.ts의 splitLineCommons) 자동 표시도 카테고리를 따라 옮김.
 * - 1줄 → 여러 줄: 위쪽 카테고리를 받은 줄은 위쪽 표시를 받음(거래처가 위쪽과 같으면 살펴본 열쇠도 같이 — 다른 거래처 줄은 다시 살핌).
 * - 여러 줄 → 1줄: 남은 줄의 카테고리·거래처가 위쪽으로 가니 표시도 위쪽으로. 1줄 → 1줄(영수증·엑셀 한 줄)은 줄에 카테고리가 왔을 때만.
 * next·common: splitLineCommons에 넣은 줄·공통 칸(commonMark = 공통 칸의 표시), split: 그 결과.
 */
export function carryAutoMarks<L extends MarkedLine>(input: {
  wasPerLine: boolean;
  next: L[];
  common: { client_id: string; client_name_raw: string };
  commonMark: AutoCategoryMark;
  split: { lines: L[]; common: { category_id: string } };
}): { lines: L[]; commonMark: AutoCategoryMark } {
  const { wasPerLine, next, common, commonMark, split } = input;
  if (split.lines.length > 1) {
    const lines = split.lines.map((li, i) => {
      const src = next[i];
      if (!wasPerLine && src && !src.category_id) {
        const otherClient =
          Boolean(src.client_id || src.client_name_raw) &&
          !(src.client_id === common.client_id && src.client_name_raw === common.client_name_raw);
        return { ...li, cat_mark: { ...carried(commonMark, li.category_id), seen: otherClient ? null : commonMark.seen } };
      }
      return { ...li, cat_mark: carried(src?.cat_mark, li.category_id) };
    });
    return { lines, commonMark: NO_AUTO_MARK };
  }
  if (split.lines.length === 1) {
    const src = next[0];
    const topCategory = split.common.category_id;
    const nextCommon = wasPerLine || (src && src.category_id) ? carried(src?.cat_mark, topCategory) : commonMark;
    return { lines: [{ ...split.lines[0], cat_mark: undefined }], commonMark: nextCommon };
  }
  return { lines: split.lines, commonMark };
}
