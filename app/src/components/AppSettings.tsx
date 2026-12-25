"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { fieldClass, inlineFieldClass, labelClass } from "@/components/ui/field";
import { useGlobalPending } from "@/components/GlobalPendingProvider";
import { useConfirm } from "@/components/ConfirmProvider";
import { cx } from "@/lib/cx";
import { START_PAGE_COOKIE, START_PAGE_COOKIE_MAX_AGE, type StartPage, type StartPageKey } from "@/lib/startPage";
import {
  PUSH_BODY_MAX,
  PUSH_DEFAULT_TITLE,
  PUSH_OPEN_PAGES,
  PUSH_TITLE_MAX,
  base64UrlToBytes,
  bytesToBase64Url,
  deviceLabel,
} from "@/lib/push";
import { removePushSubscription, savePushSubscription, sendPushToUsers, sendTestPush } from "@/lib/actions/push";
import type { PushAccount } from "@/lib/pushLoad";

// 앱 설정 화면(12/12 사용자 요청 — 시작 화면 고르기·휴대폰 알림). 시작 화면은 이 기기 쿠키(lib/startPage.ts),
// 알림은 116 SQL + lib/actions/push.ts.

/* ───────────── 시작 화면 ───────────── */

/** 이 기기 쿠키에 시작 화면 저장(서버 /start가 읽음) */
function saveStartPageCookie(key: StartPageKey) {
  const secure = window.location.protocol === "https:" ? "; secure" : "";
  document.cookie = `${START_PAGE_COOKIE}=${key}; path=/; max-age=${START_PAGE_COOKIE_MAX_AGE}; samesite=lax${secure}`;
}

export function StartPagePicker({ options, current }: { options: StartPage[]; current: StartPageKey | null }) {
  const [value, setValue] = useState<StartPageKey | null>(current);
  const [saved, setSaved] = useState(false);
  const choose = (key: StartPageKey) => {
    saveStartPageCookie(key);
    setValue(key);
    setSaved(true);
  };
  const shown = value ?? options[0]?.key;
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">
        앱을 열 때·로그인한 뒤 처음 보일 화면입니다. <b>이 기기에만</b> 저장되어 휴대폰과 PC를 따로 고를 수 있습니다.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {options.map((o) => (
          <label
            key={o.key}
            className={cx(
              "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm transition-colors",
              shown === o.key ? "border-brand bg-brand-soft font-semibold text-slate-900" : "border-slate-200 text-slate-600 hover:bg-slate-50"
            )}
          >
            <input type="radio" name="start-page" checked={shown === o.key} onChange={() => choose(o.key)} />
            {o.label}
          </label>
        ))}
      </div>
      {saved && <p className="text-xs text-emerald-700">저장했습니다 — 다음에 앱을 열 때부터 이 화면으로 시작합니다.</p>}
    </div>
  );
}

/* ───────────── 이 기기 알림 받기 ───────────── */

type DeviceState =
  | { kind: "checking" }
  | { kind: "unsupported"; ios: boolean }
  | { kind: "denied" }
  | { kind: "off" }
  | { kind: "on"; endpoint: string };

function pushSupported() {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

async function swRegistration() {
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  return navigator.serviceWorker.ready;
}

function sameKey(sub: PushSubscription, publicKey: string) {
  const key = sub.options.applicationServerKey;
  return key ? bytesToBase64Url(key) === publicKey : false;
}

export function PushDeviceCard({
  ready,
  publicKey,
  myEndpoints,
  morningTodo = false,
}: {
  ready: boolean;
  publicKey: string | null;
  myEndpoints: string[];
  /** 관리자 계정 — 아침 1순위 할 일 알림(크론 /api/cron/todo-push) 안내 한 줄 */
  morningTodo?: boolean;
}) {
  const router = useRouter();
  const pending = useGlobalPending();
  const [state, setState] = useState<DeviceState>({ kind: "checking" });
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const endpointsKey = myEndpoints.join("\n");

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!pushSupported()) {
        if (alive) setState({ kind: "unsupported", ios: /iPhone|iPad/i.test(navigator.userAgent) });
        return;
      }
      if (Notification.permission === "denied") {
        if (alive) setState({ kind: "denied" });
        return;
      }
      try {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        const on = sub && publicKey && sameKey(sub, publicKey) && endpointsKey.split("\n").includes(sub.endpoint);
        if (alive) setState(on && sub ? { kind: "on", endpoint: sub.endpoint } : { kind: "off" });
      } catch {
        if (alive) setState({ kind: "off" });
      }
    })();
    return () => {
      alive = false;
    };
  }, [publicKey, endpointsKey]);

  const turnOn = async () => {
    setError(null);
    setMessage(null);
    if (!publicKey) return;
    // 허용 묻기는 단추를 누른 그 순간에(브라우저가 그때만 묻는 창을 띄움)
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      setState(permission === "denied" ? { kind: "denied" } : { kind: "off" });
      setError("알림을 허용해야 받을 수 있습니다.");
      return;
    }
    let sub: PushSubscription | null;
    try {
      const reg = await swRegistration();
      sub = await reg.pushManager.getSubscription();
      if (sub && !sameKey(sub, publicKey)) {
        await sub.unsubscribe();
        sub = null;
      }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) });
    } catch {
      setError("이 기기에서 알림 받기를 켜지 못했습니다. 잠시 뒤 다시 눌러 주세요.");
      return;
    }
    const json = sub.toJSON();
    const result = await pending.run(() =>
      savePushSubscription({
        endpoint: sub.endpoint,
        p256dh: json.keys?.p256dh ?? "",
        auth: json.keys?.auth ?? "",
        device: deviceLabel(navigator.userAgent),
      })
    );
    if (result.error) {
      setError(result.error);
      return;
    }
    setState({ kind: "on", endpoint: sub.endpoint });
    setMessage("이 기기에서 알림을 받습니다. \"시험 알림\"으로 확인해 보세요.");
    router.refresh();
  };

  const turnOff = async () => {
    if (state.kind !== "on") return;
    setError(null);
    setMessage(null);
    const result = await pending.run(() => removePushSubscription(state.endpoint));
    if (result.error) {
      setError(result.error);
      return;
    }
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      await sub?.unsubscribe();
    } catch {
      // 목록에서 이미 빠졌으니 알림은 안 옴 — 브라우저 쪽 정리가 안 돼도 그대로
    }
    setState({ kind: "off" });
    setMessage("이 기기 알림을 껐습니다.");
    router.refresh();
  };

  const test = async () => {
    setError(null);
    setMessage(null);
    const result = await pending.run(() => sendTestPush());
    if (result.error) setError(result.error);
    else setMessage(`${result.message ?? "보냈습니다."} — 몇 초 안에 알림이 오지 않으면 폰 설정에서 이 앱 알림이 켜져 있는지 확인해 주세요.`);
  };

  let body: React.ReactNode;
  if (!ready) {
    body = <p className="text-sm text-slate-600">관리자가 알림 준비(SQL 116)를 마치면 쓸 수 있습니다.</p>;
  } else if (!publicKey) {
    body = <p className="text-sm text-slate-600">관리자가 알림 키를 넣으면 쓸 수 있습니다.</p>;
  } else if (state.kind === "checking") {
    body = <p className="text-sm text-slate-500">확인 중...</p>;
  } else if (state.kind === "unsupported") {
    body = state.ios ? (
      <p className="text-sm text-slate-600">
        아이폰은 사파리에서 <b>공유(□↑) → 홈 화면에 추가</b>로 앱을 설치한 뒤, 홈 화면의 앱 아이콘으로 열어서 여기서 &ldquo;알림 받기&rdquo;를 눌러
        주세요(iOS 16.4 이상).
      </p>
    ) : (
      <p className="text-sm text-slate-600">이 브라우저는 알림 받기를 지원하지 않습니다. 크롬·엣지·삼성 인터넷에서 열어 주세요.</p>
    );
  } else if (state.kind === "denied") {
    body = (
      <p className="text-sm text-slate-600">
        이 기기에서 알림이 막혀 있습니다. 폰(또는 브라우저) 설정 → 알림에서 이 앱(또는 이 사이트)의 알림을 허용한 뒤 다시 열어 주세요.
      </p>
    );
  } else if (state.kind === "on") {
    body = (
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm font-semibold text-emerald-700">● 이 기기: 알림 받는 중</span>
        <Button size="sm" variant="secondary" onClick={test}>
          시험 알림
        </Button>
        <Button size="sm" variant="danger" onClick={turnOff}>
          알림 끄기
        </Button>
      </div>
    );
  } else {
    body = (
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-1 text-sm text-slate-600">이 기기: 알림 꺼짐</span>
        <Button size="sm" onClick={turnOn}>
          알림 받기
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {body}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {message && <p className="text-sm text-emerald-700">{message}</p>}
      <p className="text-xs text-slate-500">
        알림은 기기마다 따로 켭니다(휴대폰·PC 각각). 다른 계정으로 로그인해 &ldquo;알림 받기&rdquo;를 누르면 이 기기는 그 계정으로 옮겨집니다.
      </p>
      {morningTodo && (
        <p className="text-xs text-slate-500">
          관리자 계정 기기에는 매일 아침 6시쯤 &ldquo;오늘 1순위 할 일&rdquo; 알림이 옵니다(지난 날 안 끝낸 1순위 포함, 1순위 할 일이 없는 날은 안 옴).
        </p>
      )}
    </div>
  );
}

/* ───────────── 관리자: 알림 키 ───────────── */

export function PushKeySetup({ keyState }: { keyState: "missing" | "invalid" | "ok" }) {
  const [key, setKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (keyState === "ok") {
    return (
      <p className="text-sm text-slate-600">
        알림 키: <b className="text-emerald-700">있음</b>{" "}
        <span className="text-xs text-slate-500">(키를 바꾸면 모든 기기에서 &ldquo;알림 받기&rdquo;를 다시 눌러야 합니다)</span>
      </p>
    );
  }

  const make = async () => {
    setError(null);
    try {
      // 이 브라우저 안에서만 만듦 — 어디에도 보내거나 저장하지 않음(Vercel에 직접 붙여 넣을 값)
      const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
      const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
      if (!jwk.d) throw new Error("no key");
      setKey(jwk.d);
      setCopied(false);
    } catch {
      setError("이 브라우저에서 키를 만들지 못했습니다. PC 크롬에서 다시 눌러 주세요.");
    }
  };
  const copy = async () => {
    if (!key) return;
    try {
      await navigator.clipboard.writeText(key);
      setCopied(true);
    } catch {
      setError("복사하지 못했습니다. 칸의 글자를 길게 눌러 직접 복사해 주세요.");
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-slate-700">
      <p className="font-semibold text-amber-800">
        {keyState === "invalid" ? "알림 키 모양이 틀립니다 — 새로 만들어 다시 넣어 주세요." : "알림 키가 아직 없습니다 (처음 한 번만)."}
      </p>
      <ol className="list-decimal space-y-1 pl-5">
        <li>
          아래 <b>알림 키 만들기</b>를 누르고 <b>복사</b>합니다.
        </li>
        <li>
          Vercel → 이 프로젝트 → Settings → Environment Variables에서 Key는 <code className="rounded bg-white px-1">VAPID_PRIVATE_KEY</code>,
          Value에 복사한 값을 붙여 넣고 저장합니다.
        </li>
        <li>Deployments → 맨 위 배포의 ⋯ → Redeploy로 다시 배포합니다.</li>
        <li>이 화면을 새로고침하면 &ldquo;알림 키: 있음&rdquo;으로 바뀝니다.</li>
      </ol>
      <p className="text-xs text-amber-800">
        이 값은 비밀번호와 같습니다 — Vercel 말고 다른 곳(채팅·메신저·메모)에 붙여 넣지 마세요. 이 화면은 값을 어디에도 저장하지 않습니다.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" onClick={make}>
          {key ? "다시 만들기" : "알림 키 만들기"}
        </Button>
        {key && (
          <>
            <input readOnly value={key} className={`${inlineFieldClass} w-72 font-mono text-xs`} onFocus={(e) => e.currentTarget.select()} aria-label="알림 키" />
            <Button size="sm" onClick={copy}>
              {copied ? "복사됨" : "복사"}
            </Button>
          </>
        )}
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  );
}

/* ───────────── 관리자: 알림 보내기 ───────────── */

export function PushSendPanel({ accounts, canSend }: { accounts: PushAccount[]; canSend: boolean }) {
  const pending = useGlobalPending();
  const confirm = useConfirm();
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [url, setUrl] = useState("/dashboard");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const allIds = accounts.map((a) => a.id);
  const allOn = allIds.length > 0 && allIds.every((id) => selected.has(id));
  const chosen = accounts.filter((a) => selected.has(a.id));
  const deviceCount = chosen.reduce((s, a) => s + a.devices.length, 0);

  const send = async () => {
    setError(null);
    setMessage(null);
    if (chosen.length === 0) return setError("받을 계정을 골라 주세요.");
    if (!body.trim()) return setError("보낼 내용을 적어 주세요.");
    const names = chosen.map((a) => a.label).join(", ");
    if (!(await confirm(`${names}에게 알림을 보낼까요? (기기 ${deviceCount}대)`, { confirmLabel: "보내기" }))) return;
    const result = await pending.run(() => sendPushToUsers({ userIds: chosen.map((a) => a.id), title, body, url }));
    if (result.error) {
      setError(result.error);
      router.refresh();
      return;
    }
    setMessage(result.message ?? "보냈습니다.");
    setBody("");
    router.refresh();
  };

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <p className={labelClass}>받을 계정</p>
          <button
            type="button"
            className="text-xs text-brand hover:underline"
            onClick={() => setSelected(allOn ? new Set() : new Set(allIds))}
          >
            {allOn ? "모두 풀기" : "모두 고르기"}
          </button>
        </div>
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {accounts.map((a) => (
            <label key={a.id} className="flex cursor-pointer items-start gap-2.5 px-3 py-2.5 text-sm hover:bg-slate-50">
              <input type="checkbox" className="mt-0.5" checked={selected.has(a.id)} onChange={() => toggle(a.id)} />
              <span className="min-w-0 flex-1">
                <span className="font-medium text-slate-900">{a.label}</span>
                <span className="ml-1.5 text-xs text-slate-500">{a.role}</span>
                <span className={cx("block text-xs", a.devices.length ? "text-slate-500" : "text-amber-700")}>
                  {a.devices.length ? `알림 받는 기기 ${a.devices.length}대 — ${a.devices.join(", ")}` : "알림 받기를 켠 기기 없음"}
                </span>
              </span>
            </label>
          ))}
          {accounts.length === 0 && <p className="px-3 py-2.5 text-sm text-slate-500">계정이 없습니다.</p>}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
        <label className="block">
          <span className={labelClass}>제목 (비우면 &ldquo;{PUSH_DEFAULT_TITLE}&rdquo;)</span>
          <input className={`${fieldClass} mt-1`} value={title} maxLength={PUSH_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} placeholder={PUSH_DEFAULT_TITLE} />
        </label>
        <label className="block">
          <span className={labelClass}>알림을 누르면 열 화면</span>
          <select className={`${fieldClass} mt-1`} value={url} onChange={(e) => setUrl(e.target.value)}>
            {PUSH_OPEN_PAGES.map((p) => (
              <option key={p.key} value={p.path}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block">
        <span className={labelClass}>
          내용 ({body.length}/{PUSH_BODY_MAX})
        </span>
        <textarea
          className={`${fieldClass} mt-1 min-h-[5rem]`}
          value={body}
          maxLength={PUSH_BODY_MAX}
          onChange={(e) => setBody(e.target.value)}
          placeholder="예: 내일 아침 8시 현장 집합입니다."
        />
      </label>
      <p className="text-xs text-amber-700">
        알림은 잠금 화면에도 보일 수 있습니다 — 금액·거래처 이름 같은 회사 자료는 적지 말고 &ldquo;앱에서 확인해 주세요&rdquo;처럼 보내 주세요.
      </p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {message && <p className="text-sm text-emerald-700">{message}</p>}
      <div className="flex justify-end">
        <Button onClick={send} disabled={!canSend}>
          {chosen.length > 0 ? `${chosen.length}개 계정에 알림 보내기` : "알림 보내기"}
        </Button>
      </div>
      {!canSend && <p className="text-right text-xs text-slate-500">알림 키를 넣은 뒤 보낼 수 있습니다.</p>}
    </div>
  );
}
