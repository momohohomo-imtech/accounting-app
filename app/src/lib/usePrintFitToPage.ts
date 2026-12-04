"use client";

import { useEffect, useRef } from "react";

// 인쇄 내용이 얼마나 되든(공구 1개든 142개든) 항상 1페이지 안에 들어가도록,
// 인쇄 직전에 실제 렌더링된 높이를 측정해서 필요한 만큼만 축소 배율을 적용함
// (엑셀의 "1페이지에 맞추기"와 같은 방식). 미리 픽셀 값을 계산해서 맞추는
// 것보다, 실제 브라우저 폰트 렌더링·여백 설정에 안전하게 대응함 — 이미
// 1페이지에 들어가면 축소하지 않음(글자 크기 그대로 유지).
//
// CSS transform:scale()은 화면에는 작게 "보이기만" 할 뿐 인쇄 페이지 분할 계산은
// 축소 전 크기 그대로 이뤄져서, 내용이 넘치면 스케일과 무관하게 2페이지로
// 갈라지는 문제가 있었음. zoom은(transform과 달리) 실제 레이아웃 크기 자체를
// 줄여서 페이지 분할 계산에도 반영되므로 이 용도에 맞음(크롬/엣지 기준 — 이
// 앱은 실질적으로 그 환경에서만 씀).
// disabled: 이 훅을 쓰는 컴포넌트가 여러 페이지로 나뉘는 게 정상인 출력(예: 동희
// 반입반출증처럼 품목 수에 따라 페이지가 늘어나는 양식)을 렌더링할 때 쓴다 — 켜져
// 있으면 전체 내용을 무조건 1페이지 높이로 욱여넣으려 하므로, 의도한 페이지 나눔을
// 깨버린다.
// maxScale: 늘 이 배율 이하로 인쇄(엑셀이 저장해 둔 인쇄 배율을 그대로 쓰는 양식 — 출입신청서 89%), 넘치면 그보다 더 줄임.
// measureWidthMm: 높이를 인쇄 칸 폭(mm)으로 놓고 잼 — 화면이 좁으면(휴대폰) 글자가 줄바꿈돼 화면 높이가 인쇄 때보다 커서 쓸데없이
// 작게 인쇄됐음(화성 반입반출증, 12/4). 잰 뒤 바로 원래 폭으로 되돌림(화면에 그려지기 전이라 보이지 않음).
export function usePrintFitToPage<T extends HTMLElement>(pageHeightMm = 270, disabled = false, maxScale = 1, measureWidthMm?: number) {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || disabled) return;

    function beforePrint() {
      if (!el) return;
      el.style.removeProperty("zoom");
      const pageHeightPx = (pageHeightMm / 25.4) * 96;
      if (measureWidthMm) el.style.setProperty("width", `${measureWidthMm}mm`);
      const contentHeight = el.scrollHeight;
      if (measureWidthMm) el.style.removeProperty("width");
      const scale = Math.min(maxScale, pageHeightPx / contentHeight);
      if (scale < 1) el.style.setProperty("zoom", String(scale));
    }
    function afterPrint() {
      if (!el) return;
      el.style.removeProperty("zoom");
    }

    window.addEventListener("beforeprint", beforePrint);
    window.addEventListener("afterprint", afterPrint);
    return () => {
      window.removeEventListener("beforeprint", beforePrint);
      window.removeEventListener("afterprint", afterPrint);
      // beforeprint가 zoom을 걸어둔 상태에서 afterprint 전에 disabled가 true로
      // 바뀌면(예: 동희 모드로 전환) 리스너만 떼고 zoom은 안 지워져서, 이후 동희
      // 인쇄에 이전(다른 양식) 콘텐츠 기준으로 계산된 배율이 그대로 눌러붙어 있었음
      // — 이펙트가 재실행/언마운트될 때마다 항상 같이 지워서 이 잔존 배율을 없앰.
      el.style.removeProperty("zoom");
    };
  }, [pageHeightMm, disabled, maxScale, measureWidthMm]);

  return ref;
}
