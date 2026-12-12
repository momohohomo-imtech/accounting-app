import type { MetadataRoute } from "next";

// 휴대폰 "홈 화면에 추가" 때 앱처럼(주소창 없이 전체 화면, IM테크 로고 아이콘) — 12/12 사용자 요청 "개인 폰에서 회계 페이지를 앱처럼".
// 앱 스토어 앱이 아니라 웹 앱 정보만(로그인·자료·기능은 그대로, 고치면 모든 폰에 바로 반영). 이 주소(/manifest.webmanifest)와 아이콘은
// 로그인 전에도 읽혀야 해서 proxy.ts 거름에서 뺐음. 아이콘은 public/icons(로고를 파란 바탕에 — maskable은 안쪽 여백), 아이폰은 app/apple-icon.png.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "IM테크 회계 관리 시스템",
    short_name: "IM테크 회계",
    description: "현장/거래/작업일지/인력 통합 관리",
    id: "/",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    lang: "ko",
    background_color: "#0e6eb8",
    theme_color: "#0e6eb8",
    icons: [
      { src: "/icons/app-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/app-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/app-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
