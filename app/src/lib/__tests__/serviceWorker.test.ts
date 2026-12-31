// 서비스 워커(public/sw.js) 알림 주소 — 이 앱 안 주소만 열기(12/31 심층 점검). 파일을 가짜 self로 실행해 push·알림 누르기를 흉내 냄.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

type Listener = (event: unknown) => void;

function loadServiceWorker() {
  const listeners: Record<string, Listener> = {};
  const shown: { title: string; url: string }[] = [];
  const opened: string[] = [];
  const self = {
    location: { origin: "https://app.example" },
    addEventListener: (type: string, fn: Listener) => {
      listeners[type] = fn;
    },
    skipWaiting: () => {},
    clients: { claim: async () => {}, matchAll: async () => [], openWindow: async (u: string) => void opened.push(u) },
    registration: {
      showNotification: async (title: string, options: { data: { url: string } }) => void shown.push({ title, url: options.data.url }),
    },
  };
  runInNewContext(readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8"), { self, URL });
  const push = async (payload: unknown) => {
    const waits: Promise<unknown>[] = [];
    listeners.push({ data: { json: () => payload, text: () => "" }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    return shown[shown.length - 1];
  };
  const click = async (url: unknown) => {
    const waits: Promise<unknown>[] = [];
    listeners.notificationclick({ notification: { close: () => {}, data: { url } }, waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
    return opened[opened.length - 1];
  };
  return { push, click };
}

test("알림 주소: 앱 안 주소는 그대로", async () => {
  const sw = loadServiceWorker();
  assert.deepEqual(await sw.push({ title: "가짜 제목", url: "/worklogs?tab=todo" }), { title: "가짜 제목", url: "/worklogs?tab=todo" });
  assert.equal(await sw.click("/worklogs?tab=todo"), "https://app.example/worklogs?tab=todo");
});

test("알림 주소: 다른 사이트로 읽히는 주소·이상한 값은 대시보드로", async () => {
  const sw = loadServiceWorker();
  for (const bad of ["//evil.example/x", "/\\evil.example", "https://evil.example/", "evil", 123, null, undefined]) {
    assert.equal((await sw.push({ url: bad })).url, "/dashboard", String(bad));
    assert.equal(await sw.click(bad), "https://app.example/dashboard", String(bad));
  }
  assert.equal((await sw.push({ url: "/x" })).title, "IM테크 회계");
});
