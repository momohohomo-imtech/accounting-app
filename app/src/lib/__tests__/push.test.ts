import { test } from "node:test";
import assert from "node:assert/strict";
import {
  base64UrlToBytes,
  bytesToBase64Url,
  deviceLabel,
  preparePushMessage,
  pushFailureKind,
  pushSummaryText,
  PUSH_BODY_MAX,
  PUSH_DEFAULT_TITLE,
} from "@/lib/push";

test("보낼 내용 다듬기 — 빈 제목은 기본, 내용은 꼭, 열 화면은 정해 둔 주소만", () => {
  assert.deepEqual(preparePushMessage({ title: "  ", body: " 내일 8시 집합 ", url: "/worklogs?tab=todo" }), {
    title: PUSH_DEFAULT_TITLE,
    body: "내일 8시 집합",
    url: "/worklogs?tab=todo",
  });
  assert.deepEqual(preparePushMessage({ body: "  " }), { error: "보낼 내용을 적어 주세요." });
  assert.ok("error" in preparePushMessage({ body: "가".repeat(PUSH_BODY_MAX + 1) }));
  assert.ok("error" in preparePushMessage({ title: "가".repeat(41), body: "x" }));
  // 다른 사이트·모르는 주소는 대시보드로
  for (const url of ["https://evil.example", "//evil.example", "/reports", undefined]) {
    const r = preparePushMessage({ body: "x", url });
    assert.ok(!("error" in r));
    assert.equal((r as { url: string }).url, "/dashboard");
  }
});

test("기기 이름 짐작", () => {
  assert.equal(deviceLabel("Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit Chrome/131 Mobile Safari"), "안드로이드 폰");
  assert.equal(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X)"), "아이폰");
  assert.equal(deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131"), "PC (윈도우)");
  assert.equal(deviceLabel(""), "기기");
});

test("알림 서버 응답 — 404·410만 없어진 기기", () => {
  assert.equal(pushFailureKind(410), "gone");
  assert.equal(pushFailureKind(404), "gone");
  assert.equal(pushFailureKind(403), "failed");
  assert.equal(pushFailureKind(undefined), "failed");
});

test("보낸 결과 안내", () => {
  assert.equal(pushSummaryText({ devices: 3, sent: 3, failed: 0, removed: 0, noDeviceNames: [] }), "기기 3대 중 3대에 보냈습니다");
  assert.equal(
    pushSummaryText({ devices: 2, sent: 1, failed: 0, removed: 1, noDeviceNames: ["가짜 직원"] }),
    "기기 2대 중 1대에 보냈습니다 · 알림이 꺼진 기기 1대는 목록에서 뺌 (알림 받기를 켠 기기가 없는 계정: 가짜 직원)"
  );
  assert.equal(
    pushSummaryText({ devices: 0, sent: 0, failed: 0, removed: 0, noDeviceNames: ["가짜 직원"] }),
    "알림을 받을 기기가 없어 보내지 못했습니다 (알림 받기를 켠 기기가 없는 계정: 가짜 직원)"
  );
});

test("base64url ↔ 바이트", () => {
  const bytes = new Uint8Array([0, 1, 250, 251, 252, 253, 254, 255, 62, 63]);
  const s = bytesToBase64Url(bytes);
  assert.ok(!/[+/=]/.test(s));
  assert.deepEqual([...base64UrlToBytes(s)], [...bytes]);
});
