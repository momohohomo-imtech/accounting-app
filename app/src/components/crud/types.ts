// onlyIfCurrent: 새로 고를 수는 없고 지금 값일 때만 보이는 항목(예전 3단 귀속 자료의 가운데 프로젝트 — 고르면 서버가 거절함).
export type ProjectSearchOption = { value: string; label: string; year: number; siteLabel: string; onlyIfCurrent?: boolean };

export type RowBgColor =
  | "red"
  | "blue"
  | "green"
  | "gray"
  | "purple"
  | "amber"
  | "teal"
  | "pink"
  | "indigo"
  | "cyan"
  | "orange"
  | "fuchsia";

export type FieldConfig = {
  name: string;
  label: string;
  /** Shorter header shown in table view; falls back to `label` when omitted. */
  tableLabel?: string;
  type?: "text" | "textarea" | "date" | "tel" | "email" | "number" | "select" | "checkbox" | "time" | "project-search" | "color-swatch";
  required?: boolean;
  /** `color` on an option renders that option's text in that color in the table view. */
  options?: { value: string; label: string; color?: "red" | "blue" | "green" | "orange" }[];
  /** Options for type "project-search", grouped/filterable by year + site. */
  projectSearchOptions?: ProjectSearchOption[];
  step?: string;
  placeholder?: string;
  readOnly?: boolean;
  display?: "progress";
  /** Format numbers with thousands separators in the table view. "won" also appends "원". */
  format?: "currency" | "won";
  /** Hide this column from the table view (still available in the create/edit form). */
  hideInTable?: boolean;
  /** Hide this field from the "새로 추가" create form (still available when editing an existing row). */
  hideInCreate?: boolean;
  /** CSS width (e.g. "8%") applied to this column when present. */
  width?: string;
  /** When the row's value at this field name is truthy, render this cell's text in red (table view only). */
  colorField?: string;
  /** When the row's value at this field name is truthy, render this cell's text in green (table view only). Checked after colorField. */
  secondaryColorField?: string;
  /** When the row's value at this field name is truthy, render this cell's text in amber (table view only). Checked after secondaryColorField. */
  tertiaryColorField?: string;
  /** When this field's own raw value equals this string, render its cell's text in red (table view only). */
  redValue?: string;
  /** For type "checkbox": checking this field unchecks the named sibling checkbox field in the form (mutual exclusivity). */
  exclusiveWith?: string;
  /**
   * For type "checkbox": also send a hidden "<name>__shown" marker so the server can tell "unchecked" from "this checkbox wasn't on the
   * form" (a checkbox sends nothing when unchecked) — for a column that exists only after a SQL file is run (projects.po_issued, 110).
   */
  presenceMarker?: boolean;
  /** Render the whole row with a light background color keyed by this field's raw value (table view only). A value not present in the map gets no special background. */
  rowBackgroundByValue?: Record<string, RowBgColor>;
  /** Like `rowBackgroundByValue` but with a more saturated shade, and checked first (wins over any `rowBackgroundByValue` match on the same row). Meant for a user-chosen override. */
  strongRowBackgroundByValue?: Record<string, RowBgColor>;
  /** Render a small colored dot after this cell's text, colored by the row's value at this field name (a RowBgColor). Table view only. */
  dotColorField?: string;
  /**
   * Render the row's value at this field name (a short string, e.g. "2026년") as a small badge before this cell's text — empty = no badge.
   * Table view only (프로젝트 목록의 다른 귀속 연도 표시, 12/31).
   */
  badgeField?: string;
  /** Show a checkbox (above the table) letting the user show/hide this column — state is remembered per table. */
  toggleable?: boolean;
  /** Initial shown/hidden state for a `toggleable` column before the user changes it. Defaults to true. */
  defaultVisible?: boolean;
};
