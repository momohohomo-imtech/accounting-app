// IM테크 회계 — 서비스 워커(12/12 사용자 요청 "폰에서 앱처럼 + 추후 알림 등에 활용").
// 지금 하는 일: 앱 설치(홈 화면에 추가) 지원, 나중에 보낼 알림(푸시)을 받아 보여 주고 누르면 그 화면 열기.
// 화면·자료는 저장(캐시)하지 않음 — 회계 숫자가 예전 값으로 보이면 안 되므로 늘 서버에서 새로 받음(fetch 처리 없음).
// 알림 보내기(12/12): 받을 기기는 116 SQL push_subscriptions, 보내기는 lib/pushServer.ts(앱 설정 화면 — 관리자).

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

// 푸시 알림 — 보내는 쪽이 {"title","body","url"} 모양 JSON을 보냄(url은 이 앱 안 주소만)
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = typeof data.title === "string" && data.title ? data.title : "IM테크 회계";
  const url = typeof data.url === "string" && data.url.startsWith("/") && !data.url.startsWith("//") ? data.url : "/dashboard";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof data.body === "string" ? data.body : "",
      icon: "/icons/app-192.png",
      badge: "/icons/app-192.png",
      lang: "ko",
      data: { url },
    })
  );
});

// 알림을 누르면 열린 앱 창이 있으면 그 창을 그 주소로, 없으면 새로 엶
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/dashboard", self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of windows) {
        if (new URL(w.url).origin === self.location.origin) {
          await w.focus();
          return w.navigate(url);
        }
      }
      return self.clients.openWindow(url);
    })()
  );
});
