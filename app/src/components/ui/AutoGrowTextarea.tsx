"use client";

import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react";

// 적은 줄만큼 높이가 늘어나는 여러 줄 입력칸 — 엔터로 줄바꿈(11/29 사용자 요청 "작업일지 작업 내용을 여러 줄로 — 엔터키를 쓸 수가
// 없네요"). 처음엔 minRows줄, 내용이 늘면 같이 늘고 maxRows를 넘으면 칸 안에서 스크롤. 휴대폰·PC 폭이 바뀌어 줄바꿈 위치가 달라져도
// 다시 맞춤.
type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "rows"> & {
  value: string;
  minRows?: number;
  maxRows?: number;
};

export const AutoGrowTextarea = forwardRef<HTMLTextAreaElement, Props>(function AutoGrowTextarea(
  { value, minRows = 1, maxRows = 10, className, style, ...rest },
  forwardedRef
) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(forwardedRef, () => ref.current as HTMLTextAreaElement);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    function fit() {
      if (!el) return;
      const css = getComputedStyle(el);
      const lineHeight = parseFloat(css.lineHeight) || parseFloat(css.fontSize) * 1.5 || 24;
      const padding = parseFloat(css.paddingTop) + parseFloat(css.paddingBottom);
      const border = parseFloat(css.borderTopWidth) + parseFloat(css.borderBottomWidth);
      el.style.height = "auto";
      // 칸 높이(border-box) = 내용 높이(scrollHeight — 안쪽 여백 포함) + 테두리
      const wanted = el.scrollHeight + border;
      const max = lineHeight * maxRows + padding + border;
      el.style.height = `${Math.min(wanted, max)}px`;
      el.style.overflowY = wanted > max ? "auto" : "hidden";
    }
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [value, maxRows]);

  return (
    <textarea
      ref={ref}
      rows={minRows}
      value={value}
      className={className}
      style={{ resize: "none", ...style }}
      {...rest}
    />
  );
});
