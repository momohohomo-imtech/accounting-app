// 앱 시작 화면 고르기(12/12 사용자 요청 "시작 페이지 사용자가 직접 고르기 — 대시보드·매입매출·작업일지·할 일·프로젝트·은행 중").
// 이 기기(브라우저·휴대폰 앱)마다 쿠키 하나에 고른 화면 이름만 저장 — DB 변경 없음. 휴대폰 앱(manifest start_url)·로그인 직후·첫 주소("/")가
// 모두 /start(app/start/route.ts)를 거쳐 여기서 정한 주소로 감. 세무사 계정은 볼 수 있는 화면(매입매출·은행)만.

export const START_PAGE_COOKIE = "app_start_page";
// 1년 — 다시 고르면 바뀜
export const START_PAGE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export type StartPageKey = "dashboard" | "transactions" | "worklogs" | "todo" | "projects" | "bank";

export type StartPage = { key: StartPageKey; label: string; path: string };

export const START_PAGES: StartPage[] = [
  { key: "dashboard", label: "대시보드", path: "/dashboard" },
  { key: "transactions", label: "매입매출", path: "/transactions" },
  { key: "worklogs", label: "작업일지", path: "/worklogs" },
  { key: "todo", label: "할 일", path: "/worklogs?tab=todo" },
  { key: "projects", label: "프로젝트", path: "/projects" },
  { key: "bank", label: "은행 거래내역", path: "/bank" },
];

/** 그 역할의 기본 첫 화면 — 고른 게 없거나 못 여는 화면일 때 */
export function defaultStartPath(role: string | null): string {
  return role === "tax_agent" ? "/transactions" : "/dashboard";
}

/** 그 역할이 고를 수 있는 시작 화면 — 세무사는 매입매출과 은행(115 SQL을 실행해 은행이 보일 때만) */
export function startPageOptions(role: string | null, taxAgentBank = false): StartPage[] {
  if (role === "tax_agent") {
    return START_PAGES.filter((p) => p.key === "transactions" || (taxAgentBank && p.key === "bank"));
  }
  return START_PAGES;
}

export function isStartPageKey(value: unknown): value is StartPageKey {
  return typeof value === "string" && START_PAGES.some((p) => p.key === value);
}

/** 쿠키 값 → 갈 주소. 모르는 값·그 역할이 못 여는 화면이면 기본 첫 화면(세무사는 은행을 골랐어도 은행 메뉴가 없으면 화면이 막히니 여기선
 *  은행까지는 보냄 — 미들웨어가 은행을 열어 두고, 115 전이면 빈 목록이 보임). */
export function startPathFor(value: string | undefined | null, role: string | null): string {
  const page = START_PAGES.find((p) => p.key === value);
  if (!page) return defaultStartPath(role);
  if (role === "tax_agent" && page.key !== "transactions" && page.key !== "bank") return defaultStartPath(role);
  return page.path;
}
