import { hwaseongLayout, type HwItem } from "@/lib/hwaseongPermit";

// 원청(기아 오토랜드 화성)의 "반입/반출 확인증(부품,공구,기타)" — 12/5 사용자가 준 스캔과 똑같은 모양(사용자 요청 "완전히 동일한 형식으로").
// 예전엔 그 전 엑셀(화성 공구 명세서.xlsx — "KIA MOTORS / HAWSUNG PLANT", 반입자·단위 칸)로 만든 표였음.
// 선·글자·그림 자리는 lib/hwaseongPermit.ts(스캔에서 잰 mm 값)로만 — 여기서는 SVG 하나로 그리기만 함. SVG라서:
//  - 선은 인쇄 창의 "배경 그래픽" 설정과 상관없이 나오고(칸 배경색으로 그린 선은 그 설정을 꺼 두면 안 나옴),
//  - 글자는 스캔의 글자 폭(textLength)에 맞춰져 글꼴이 달라도 자리·폭이 스캔과 같음.
// 앱이 채우는 칸은 품명·반입수량만(나머지 업체명·성명·전화번호·반입사유·차종·부번·부품상태·반출수량은 손으로 — 사용자 결정 "추천대로").
// 실제 크기(가로 약 182mm)로 그려서 인쇄하면 스캔과 같은 크기 — 품목이 34개를 넘어 줄이 늘면 인쇄 때 한 장에 맞춰 줄임(ToolChecklistDetailReport).
const FONT = "'맑은 고딕', 'Malgun Gothic', sans-serif";
const PT_MM = 25.4 / 72;
/** 굵은 선이 양식 끝에서 잘리지 않게 둘레에 둔 여유(mm) */
const PAD = 0.5;

export type PermitItem = HwItem;

export function AccessPassPermitTable({ items }: { items: PermitItem[] }) {
  const layout = hwaseongLayout(items);
  const width = layout.width + PAD * 2;
  const height = layout.height + PAD * 2;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="반입/반출 확인증(부품,공구,기타)"
      viewBox={`${-PAD} ${-PAD} ${width} ${height}`}
      width={`${width}mm`}
      height={`${height}mm`}
      style={{ display: "block", background: "#fff", color: "#000", fontFamily: FONT }}
    >
      {layout.lines.map((l, i) => (
        <line key={`l${i}`} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke="#000" strokeWidth={l.w} />
      ))}
      {layout.images.map((img, i) => (
        <image key={`i${i}`} href={img.href} x={img.x} y={img.y} width={img.w} height={img.h} data-alt={img.alt}>
          <title>{img.alt}</title>
        </image>
      ))}
      {layout.texts.map((t, i) => (
        <text
          key={`t${i}`}
          x={t.x}
          y={t.y}
          fontSize={t.size * PT_MM}
          fontWeight={t.bold ? 700 : 400}
          textAnchor={t.anchor === "middle" ? "middle" : "start"}
          dominantBaseline="central"
          fill="#000"
          {...(t.fit ? { textLength: t.fit, lengthAdjust: "spacingAndGlyphs" } : {})}
        >
          {t.text}
        </text>
      ))}
    </svg>
  );
}
