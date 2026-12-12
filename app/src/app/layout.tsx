import type { Metadata, Viewport } from "next";
import "./fonts/pretendard/pretendardvariable-dynamic-subset.css";
import "./globals.css";
import { ServiceWorkerRegister } from "@/components/ServiceWorkerRegister";

export const metadata: Metadata = {
  title: "IM테크 회계 관리 시스템",
  description: "현장/거래/작업일지/인력 통합 관리",
  // 아이폰 "홈 화면에 추가" 때 주소창 없이 앱처럼(안드로이드는 app/manifest.ts) — 12/12
  appleWebApp: { capable: true, title: "IM테크 회계", statusBarStyle: "default" },
};

// 휴대폰 위쪽 알림줄 색(앱처럼 열 때) — 로고 파랑
export const viewport: Viewport = { themeColor: "#0e6eb8" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-slate-50">
        {children}
        <ServiceWorkerRegister />
      </body>
    </html>
  );
}
