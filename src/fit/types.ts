// 클라이언트(React)와 서버(Vercel 함수)가 함께 쓰는 치수 정의.
// DOM/Node 전용 API를 쓰지 않아야 양쪽 tsconfig에서 모두 컴파일됨
//
// 측정 기준 (기준축을 섞지 않기 위한 약속)
// - 신체: 너비·길이는 직선 거리, 굵기는 "둘레"(줄자로 한 바퀴)
// - 의류: 평평하게 놓고 잰 "실측". 가슴·허리·허벅지는 단면(반둘레)이라 내부에서 둘레 = 단면 × 2 로 정규화
// - 어깨 너비는 신체(어깨끝점~어깨끝점)와 의류(어깨솔기~어깨솔기)가 같은 축이라 그대로 비교

export interface Body {
  height: number;        // 키
  shoulderWidth: number; // 어깨 너비 (어깨끝점 사이 직선)
  armLength: number;     // 팔 길이 (어깨끝점 → 손목)
  legLength: number;     // 다리 길이 (가랑이 → 바닥, 안쪽)
  chestCirc: number;     // 가슴 둘레
  waistCirc: number;     // 허리 둘레
  hipCirc: number;       // 엉덩이 둘레
  thighCirc: number;     // 허벅지 둘레
}

export interface Top {
  shoulder: number;      // 어깨 너비 실측 (솔기~솔기)
  chestWidth: number;    // 가슴 단면 (겨드랑이~겨드랑이)
  totalLength: number;   // 총장 (옆목점 → 밑단)
  sleeveLength: number;  // 소매 길이 (어깨솔기 → 소매끝)
}

export interface Pants {
  pantsLength: number;   // 안쪽 기장 (가랑이 → 밑단)
  waist: number;         // 허리 단면
  thighWidth: number;    // 허벅지 단면
  rise: number;          // 앞 밑위 (가랑이 → 허리밴드 위)
}

export interface Skirt {
  skirtLength: number;   // 치마 길이 (허리밴드 위 → 밑단)
  waist: number;         // 허리 단면
}

export interface Dress {
  shoulder: number;
  totalLength: number;   // 총장 (옆목점 → 밑단)
  sleeveLength: number;
  waist: number;         // 허리 단면
}

export interface Outfit {
  top?: Top | null;
  pants?: Pants | null;
  skirt?: Skirt | null;
  dress?: Dress | null;
}

export type Level = "ok" | "info" | "warning" | "danger";

/** 화면의 부위 표시(hotspot)와 핏 가이드 카드를 잇는 키 */
export type PartId =
  | "top.shoulder" | "top.chest" | "top.sleeve" | "top.hem"
  | "pants.waist" | "pants.rise" | "pants.thigh" | "pants.length"
  | "skirt.waist" | "skirt.length"
  | "dress.shoulder" | "dress.sleeve" | "dress.waist" | "dress.length";

export interface FitItem {
  id: PartId;
  category: string;
  message: string;
  level: Level;
  /** 옷 − 몸 (cm). 길이 분류처럼 차이로 표현하기 어려운 항목은 없음 */
  diff?: number;
  /** 화면에 그대로 보여줄 짧은 수치 ("−5cm", "여유 +9cm") */
  diffLabel?: string;
}

export const DEFAULT_BODY: Body = {
  height: 175, shoulderWidth: 45, armLength: 60, legLength: 80,
  chestCirc: 95, waistCirc: 80, hipCirc: 95, thighCirc: 55,
};
export const DEFAULT_TOP: Top = { shoulder: 46, chestWidth: 52, totalLength: 70, sleeveLength: 61 };
export const DEFAULT_PANTS: Pants = { pantsLength: 80, waist: 41, thighWidth: 30, rise: 27 };
export const DEFAULT_SKIRT: Skirt = { skirtLength: 55, waist: 41 };
export const DEFAULT_DRESS: Dress = { shoulder: 44, totalLength: 105, sleeveLength: 58, waist: 42 };

export const BODY_PRESETS: Record<string, Body> = {
  마른:   { height: 175, shoulderWidth: 41, armLength: 60, legLength: 81, chestCirc: 86,  waistCirc: 70,  hipCirc: 88,  thighCirc: 48 },
  평균:   { ...DEFAULT_BODY },
  통통한: { height: 175, shoulderWidth: 49, armLength: 61, legLength: 78, chestCirc: 110, waistCirc: 100, hipCirc: 108, thighCirc: 64 },
};

/**
 * 체형 버튼(마른·평균·통통한)을 눌러도 지금 입력한 키는 유지함.
 * 팔·다리 길이는 키에 비례하므로 키 비율만큼 늘이거나 줄이고, 어깨·둘레(체형)는 버튼 값을 그대로 씀.
 * 키 칸이 비어 있거나 범위를 벗어났으면 버튼 값(175cm 기준) 그대로.
 */
export function presetForHeight(preset: Body, height: unknown): Body {
  const [min, max] = BODY_RANGES.height;
  if (typeof height !== "number" || !Number.isFinite(height) || height < min || height > max) return { ...preset };
  const k = height / preset.height;
  return { ...preset, height, armLength: Math.round(preset.armLength * k), legLength: Math.round(preset.legLength * k) };
}

// ─── 입력 허용 범위 [최소, 최대] (cm) ───────────────────────────
// 화면(입력 칸 검사, 범위를 벗어난 값은 그림·판정에 쓰지 않음)과 서버(저장 시 검사, server/models.ts)가 같은 값을 씀.
// 범위 밖 값(예: 어깨 1231cm)을 그대로 그리면 옷 외곽선이 화면 밖·바닥 아래로 튀어 그림이 무너짐
export type Range = readonly [number, number];
export const BODY_RANGES: Record<keyof Body, Range> = {
  height: [50, 250], shoulderWidth: [20, 100], armLength: [20, 120], legLength: [20, 150],
  chestCirc: [40, 200], waistCirc: [35, 200], hipCirc: [40, 200], thighCirc: [20, 120],
};
// 옷 어깨 너비는 아주 큰 오버핏(드롭숄더)까지 200cm 허용. 몸 어깨보다 많이 넓으면 어깨솔기가 팔을 따라 내려가게 그려짐
export const TOP_RANGES: Record<keyof Top, Range> = {
  shoulder: [20, 200], chestWidth: [20, 120], totalLength: [20, 200], sleeveLength: [5, 120],
};
// 바지 길이는 안쪽 기장이라 반바지면 10cm 안팎도 가능
export const PANTS_RANGES: Record<keyof Pants, Range> = {
  pantsLength: [5, 200], waist: [15, 100], thighWidth: [8, 60], rise: [10, 60],
};
// 치마·원피스는 서버에 저장하지 않지만 그림이 무너지지 않도록 같은 기준으로 제한
export const SKIRT_RANGES: Record<keyof Skirt, Range> = { skirtLength: [5, 150], waist: [15, 100] };
export const DRESS_RANGES: Record<keyof Dress, Range> = {
  shoulder: [20, 200], totalLength: [20, 200], sleeveLength: [5, 120], waist: [15, 100],
};

/** 범위를 벗어나면 안내 문구, 정상이면 null */
/** 바지 총장(허리밴드 위~밑단) 입력 범위. 저장·판정은 안쪽 기장(= 총장 − 밑위)으로 함 */
export const PANTS_TOTAL_RANGE: Range = [20, 260];

export function rangeError(v: number, [min, max]: Range): string | null {
  return v < min || v > max ? `${min}~${max}cm 사이로 입력해 주세요` : null;
}

/** 0·빈값·숫자가 아닌 값이면 기본값 (입력 중인 빈 칸 때문에 그림이 무너지지 않도록) */
export function pos(v: unknown, fallback: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function withDefaults<T extends object>(v: Partial<Record<keyof T, unknown>> | null | undefined, d: T): T {
  const out = { ...d };
  for (const k of Object.keys(d) as (keyof T)[]) (out as any)[k] = pos(v?.[k], d[k] as unknown as number);
  return out;
}
