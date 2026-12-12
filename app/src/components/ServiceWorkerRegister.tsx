"use client";

import { useEffect } from "react";

// 서비스 워커 등록(public/sw.js — 12/12 "폰에서 앱처럼 + 추후 알림") — 브라우저가 지원할 때만, 실패해도 앱은 그대로(조용히 넘어감).
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
  }, []);
  return null;
}
