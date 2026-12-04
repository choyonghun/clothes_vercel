import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import LoginPage from "./LoginPage";
import AccountDialog from "./AccountDialog";
import { analyzeOutfit, bySeverity } from "./fit/analyze";
import { bodyGeometry, drawnBody } from "./fit/geometry";
import {
  BODY_PRESETS, BODY_RANGES, Body, DEFAULT_BODY, DEFAULT_DRESS, DEFAULT_PANTS, DEFAULT_SKIRT, DEFAULT_TOP,
  DRESS_RANGES, Dress, FitItem, Level, PANTS_RANGES, PANTS_TOTAL_RANGE, Pants, PartId, Range, SKIRT_RANGES, Skirt, TOP_RANGES, Top,
  presetForHeight, rangeError, withDefaults,
} from "./fit/types";
import FitFigure, { LEVEL_COLOR } from "./figure/FitFigure";
import { CAN_HOVER, PHONE, TABLET, useMedia } from "./useMedia";
import {
  BODY_FIELDS, DRESS_FIELDS, FieldSpec, InfoHint, PANTS_FIELDS, SKIRT_FIELDS, TOP_FIELDS,
} from "./figure/MeasureHint";

// 입력 중에는 칸이 비어 있을 수 있으므로 "" 허용
type Form<T> = { [K in keyof T]: number | "" };
type OutfitType = "separate" | "dress";
type BottomType = "pants" | "skirt";

const MY_PRESET = "내 치수";

const round1 = (v: number) => Math.round(v * 10) / 10;
/** 바지 안쪽 기장 = 총장 − 밑위 (쇼핑몰 실측표는 총장으로 적으므로 총장을 입력받아 계산). 둘 중 하나라도 비어 있으면 빈 칸 */
const inseamOf = (total: number | "", rise: number | ""): number | "" => (total === "" || rise === "" ? "" : round1(total - rise));
const PANTS_FORM_RANGES = { ...PANTS_RANGES, pantsTotal: PANTS_TOTAL_RANGE };

/** 입력이 멈춘 뒤 delay(ms)가 지나면 값을 반영 (타이핑 도중 "1"→"17"→"175"마다 그림이 요동치지 않게) */
function useDebounced<T>(value: T, delay = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);
  return v;
}

/**
 * 그림·판정에 쓸 값: 허용 범위 안의 값만 반영하고, 빈 칸이거나 범위를 벗어난 칸은 직전의 정상 값을 유지 (처음엔 기본값).
 * 예) 어깨에 1231을 넣으면 그 칸만 오류로 표시하고 그림은 이전 어깨 값으로 계속 그림 (옷이 화면 밖으로 튀지 않게)
 */
function useInRange<T extends object>(form: Form<T>, ranges: Record<keyof T, Range>, defaults: T): T {
  const last = useRef<T>(defaults);
  return useMemo(() => {
    const next = { ...last.current };
    for (const k of Object.keys(ranges) as (keyof T)[]) {
      const v = form[k];
      if (typeof v === "number" && Number.isFinite(v) && !rangeError(v, ranges[k])) (next as any)[k] = v;
    }
    last.current = next;
    return next;
  }, [form, ranges]);
}

/** 범위를 벗어난 칸 목록 ("라벨: 안내" 형태, 저장 전 확인용) */
function outOfRange<T>(form: Form<T>, fields: FieldSpec[], ranges: Record<keyof T, Range>, prefix: string): string[] {
  return fields.flatMap((f) => {
    const v = form[f.key as keyof T];
    const err = v === "" ? null : rangeError(Number(v), ranges[f.key as keyof T]);
    return err ? [`${prefix} ${f.label}: ${err}`] : [];
  });
}

/** 서버에 저장된 값 중 양수인 것만 기본값 위에 덮어씀 (구버전 데이터에 없는 항목은 기본값 유지) */
function mergeSaved<T extends object>(saved: any, defaults: T): { value: T; missing: boolean } {
  const value = { ...defaults };
  let missing = false;
  for (const k of Object.keys(defaults) as (keyof T)[]) {
    const n = Number(saved?.[k]);
    if (Number.isFinite(n) && n > 0) (value as any)[k] = n;
    else missing = true;
  }
  return { value, missing };
}

interface FittingPageProps {
  /** 로그인하지 않았으면 null — 측정·핏 비교는 그대로 쓸 수 있고 서버 저장·위시리스트만 로그인이 필요 */
  userId: number | null;
  username: string | null;
  onLogin: (userId: number, username: string) => void;
  onLogout: () => void;
  onOpenWishlist: () => void;
}

// 로그인 팝업을 연 이유 (로그인 직후 이어서 할 일이 다름)
type LoginReason = "header" | "save" | "wishlist";
const LOGIN_NOTICE: Record<LoginReason, string | undefined> = {
  header: undefined,
  save: "치수를 저장하려면 로그인해 주세요. 로그인하면 지금 입력한 값이 바로 저장됩니다.",
  wishlist: "의견을 남기려면 로그인해 주세요.",
};

export default function FittingPage({ userId, username, onLogin, onLogout, onOpenWishlist }: FittingPageProps) {
  const [body, setBody] = useState<Form<Body>>(DEFAULT_BODY);
  const [top, setTop] = useState<Form<Top>>(DEFAULT_TOP);
  const [pants, setPants] = useState<Form<Pants>>(DEFAULT_PANTS);
  // 화면에서 입력받는 바지 총장. 저장·판정에는 pants.pantsLength(= 총장 − 밑위)를 씀
  const [pantsTotal, setPantsTotal] = useState<number | "">(DEFAULT_PANTS.pantsLength + DEFAULT_PANTS.rise);
  const [skirt, setSkirt] = useState<Form<Skirt>>(DEFAULT_SKIRT);
  const [dress, setDress] = useState<Form<Dress>>(DEFAULT_DRESS);
  const [colors, setColors] = useState({ top: "#ff7043", pants: "#1565c0", skirt: "#e91e63", dress: "#9c27b0" });

  const [bodyExpanded, setBodyExpanded] = useState(true);
  const [outfitType, setOutfitType] = useState<OutfitType>("separate");
  const [bottomType, setBottomType] = useState<BottomType>("pants");
  const [showTop, setShowTop] = useState(true);
  const [showBottom, setShowBottom] = useState(true);
  const [activePreset, setActivePreset] = useState<string | null>("평균");
  const [savedBody, setSavedBody] = useState<Body | null>(null);
  const [legacyNotice, setLegacyNotice] = useState(false);
  const [focus, setFocus] = useState<PartId | null>(null);
  const [showOk, setShowOk] = useState(false);
  // 로그인 팝업: null이면 닫힘
  const [loginOpen, setLoginOpen] = useState<LoginReason | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  // 휴대폰이면 세 칸을 위아래로, 태블릿이면 핏 가이드만 아래 줄로
  const phone = useMedia(PHONE);
  const tablet = useMedia(TABLET);
  const canHover = useMedia(CAN_HOVER, true);
  // 로그인 직후 바로 저장하는 경우엔 서버의 예전 값을 불러와 입력값을 덮어쓰지 않도록 건너뜀
  const skipLoad = useRef(false);

  useEffect(() => {
    if (userId === null) return;
    if (skipLoad.current) { skipLoad.current = false; return; }
    (async () => {
      try {
        const { data } = await axios.get(`/api/bodycheck/allstats/${userId}`);
        if (data.body?.height > 0) {
          const { value, missing } = mergeSaved(data.body, DEFAULT_BODY);
          setBody(value); setSavedBody(value); setActivePreset(MY_PRESET);
          setLegacyNotice(missing);
          setBodyExpanded(missing);
        }
        if (data.cloth?.shoulder > 0) {
          setTop(mergeSaved(data.cloth, DEFAULT_TOP).value);
          if (data.cloth.color) setColors((c) => ({ ...c, top: data.cloth.color }));
        }
        if (data.pants?.pantsLength > 0) {
          const saved = mergeSaved(data.pants, DEFAULT_PANTS).value;
          setPants(saved);
          setPantsTotal(round1(saved.pantsLength + saved.rise));
          if (data.pants.color) setColors((c) => ({ ...c, pants: data.pants.color }));
        }
      } catch (e) { console.error("데이터 로딩 실패:", e); }
    })();
  }, [userId]);

  // ── 입력 → (300ms 뒤) 그림·핏 판정 자동 갱신. 계산은 브라우저에서 바로 하므로 서버 왕복이 없음 ──
  //    범위를 벗어난 값은 그림·판정에 쓰지 않음 (useInRange)
  const bodyValue = useDebounced(useInRange(body, BODY_RANGES, DEFAULT_BODY));
  const dTop = useDebounced(useInRange(top, TOP_RANGES, DEFAULT_TOP));
  const dPants = useDebounced(useInRange(pants, PANTS_RANGES, DEFAULT_PANTS));
  const dSkirt = useDebounced(useInRange(skirt, SKIRT_RANGES, DEFAULT_SKIRT));
  const dDress = useDebounced(useInRange(dress, DRESS_RANGES, DEFAULT_DRESS));
  const outfit = useMemo(() => ({
    top: outfitType === "separate" && showTop ? dTop : null,
    pants: outfitType === "separate" && showBottom && bottomType === "pants" ? dPants : null,
    skirt: outfitType === "separate" && showBottom && bottomType === "skirt" ? dSkirt : null,
    dress: outfitType === "dress" ? dDress : null,
  }), [outfitType, showTop, showBottom, bottomType, dTop, dPants, dSkirt, dDress]);
  const items = useMemo(() => analyzeOutfit(bodyValue, outfit).sort(bySeverity), [bodyValue, outfit]);
  const issues = items.filter((i) => i.level !== "ok");
  const oks = items.filter((i) => i.level === "ok");

  const onField = <T,>(setter: React.Dispatch<React.SetStateAction<Form<T>>>, after?: () => void) =>
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const { name, value } = e.target;
      setter((prev) => ({ ...prev, [name]: value === "" ? "" : Number(value) }));
      after?.();
    };

  // 총장·밑위가 바뀌면 안쪽 기장을 다시 계산 (실측표의 총장·밑위를 어떤 순서로 넣어도 같은 결과)
  const onPantsField = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    const v = value === "" ? "" : Number(value);
    if (name === "pantsTotal") {
      setPantsTotal(v);
      setPants((p) => ({ ...p, pantsLength: inseamOf(v, p.rise) }));
    } else if (name === "rise") {
      setPants((p) => ({ ...p, rise: v, pantsLength: inseamOf(pantsTotal, v) }));
    } else {
      setPants((p) => ({ ...p, [name]: v }));
    }
  };
  const pantsForm = { ...pants, pantsTotal };
  const inseamError = pants.pantsLength === "" ? null : rangeError(pants.pantsLength, PANTS_RANGES.pantsLength);
  const inseamHint = pants.pantsLength === "" ? null
    : inseamError ? null : `→ 안쪽 기장 ${pants.pantsLength}cm (총장 − 밑위)`;
  const inseamNote = inseamError ? `안쪽 기장(총장 − 밑위)이 ${pants.pantsLength}cm라 반영할 수 없습니다. 총장과 밑위를 확인해 주세요` : null;

  const sendToServer = () => {
    const missing = BODY_FIELDS.filter((f) => body[f.key as keyof Body] === "");
    if (missing.length) {
      setBodyExpanded(true);
      alert(`신체 치수는 필수 입력 항목입니다. 빠진 값: ${missing.map((f) => f.label).join(", ")}`);
      return;
    }
    // 저장하는 신체·상의·바지 치수 중 범위를 벗어난 값이 있으면 저장하지 않음 (서버도 같은 범위로 거부함)
    const wrong = [
      ...outOfRange(body, BODY_FIELDS, BODY_RANGES, "신체"),
      ...outOfRange(top, TOP_FIELDS, TOP_RANGES, "상의"),
      ...outOfRange(pantsForm, PANTS_FIELDS, PANTS_FORM_RANGES, "바지"),
      ...(inseamError ? [`바지 안쪽 기장(총장 − 밑위): ${inseamError}`] : []),
    ];
    if (wrong.length) {
      alert(`입력 범위를 벗어난 값이 있어 저장할 수 없습니다.\n\n${wrong.join("\n")}`);
      return;
    }
    // 로그인하지 않았으면 로그인 팝업을 띄우고, 로그인되면 handleLoggedIn에서 이어서 저장
    if (userId === null) { setLoginOpen("save"); return; }
    save(userId);
  };

  // 위시리스트는 로그인한 사용자만 → 로그인 안 했으면 로그인 팝업 후 이동
  const openWishlist = () => {
    if (userId === null) { setLoginOpen("wishlist"); return; }
    onOpenWishlist();
  };

  const handleLoggedIn = (id: number, name: string) => {
    const reason = loginOpen;
    setLoginOpen(null);
    if (reason === "save") skipLoad.current = true;
    onLogin(id, name);
    if (reason === "save") save(id);
    if (reason === "wishlist") onOpenWishlist();
  };
  const closeLogin = useCallback(() => setLoginOpen(null), []);

  const save = async (uid: number) => {
    try {
      await axios.post("/api/bodycheck/body", { ...body, userId: uid });
      await axios.post("/api/bodycheck/cloth", { ...top, userId: uid, color: colors.top });
      await axios.post("/api/bodycheck/pants", { ...pants, userId: uid, color: colors.pants });
      setSavedBody(withDefaults(body, DEFAULT_BODY));
      setActivePreset(MY_PRESET);
      setLegacyNotice(false);
      alert("치수가 암호화되어 저장되었습니다!");
    } catch (error: any) {
      const status = error?.response?.status;
      const data = error?.response?.data;
      // 검증 실패(400)는 { 필드명: 메시지 } 형태 → 화면 라벨로 바꿔서 보여줌
      const labels = Object.fromEntries([...BODY_FIELDS, ...TOP_FIELDS, ...PANTS_FIELDS].map((f) => [f.key, f.label]));
      labels.pantsLength = "바지 안쪽 기장(총장 − 밑위)";
      const msg = data && typeof data === "object"
        ? Object.entries(data).map(([field, m]) => `${labels[field] || field}: ${m}`).join("\n")
        : data || error?.message || "알 수 없는 오류";
      alert(`서버 저장 실패 [${status}]: ${msg}`);
    }
  };

  // 입력값을 몸 구조상 그대로 그릴 수 없는 조합(예: 다리가 키에 비해 너무 길어 몸통을 침범)이면 실제 반영값을 알려줌
  const drawn = useMemo(() => drawnBody(bodyGeometry(bodyValue)), [bodyValue]);
  const bodyNote = (key: string): string | null => {
    const k = key as keyof typeof drawn;
    if (!(k in drawn) || body[k] !== bodyValue[k]) return null;   // 입력 중이거나 범위 밖이면 다른 안내가 우선
    const v = Math.round(drawn[k] * 10) / 10;
    return Math.abs(v - bodyValue[k]) >= 0.1 ? `키 ${Math.round(drawn.height)}cm 몸에서는 그림·판정에 ${v}cm로 반영됩니다` : null;
  };

  // ── 화면 조각 ──
  const fieldRow = <T,>(spec: FieldSpec, form: Form<T>, ranges: Record<keyof T, Range>, onChange: (e: React.ChangeEvent<HTMLInputElement>) => void, required = false, note?: string | null, hint?: string | null) => {
    const value = form[spec.key as keyof T] as number | "";
    const [min, max] = ranges[spec.key as keyof T];
    const error = value === "" ? null : rangeError(value, [min, max]);
    const invalid = !!error || (required && value === "");
    return (
      <div key={spec.key} style={{ marginBottom: 7 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <label htmlFor={`f-${spec.key}`} style={{ fontSize: 13, fontWeight: 600, color: "#5f6368", display: "inline-flex", alignItems: "center", whiteSpace: "nowrap" }}>
            {spec.label}{required && <span style={{ color: "#d93025" }}>&nbsp;*</span>}
            <InfoHint spec={spec} />
          </label>
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <input id={`f-${spec.key}`} name={spec.key} type="number" inputMode="decimal" min={min} max={max} value={value} onChange={onChange}
              aria-invalid={invalid}
              style={{ width: 70, padding: "5px 8px", borderRadius: 6, fontSize: 13, textAlign: "right",
                       border: `1px solid ${invalid ? "#d93025" : "#dadce0"}`, background: error ? "#fce8e6" : undefined }} />
            <span style={{ fontSize: 12, color: "#9aa0a6" }}>cm</span>
          </div>
        </div>
        {error && (
          <div role="alert" style={{ textAlign: "right", fontSize: 11, color: "#d93025", marginTop: 2, lineHeight: 1.4 }}>
            {error}<br /><span style={{ color: "#9aa0a6" }}>그림에는 이전 값을 사용합니다</span>
          </div>
        )}
        {note && !error && (
          <div style={{ textAlign: "right", fontSize: 11, color: "#b06000", marginTop: 2, lineHeight: 1.4 }}>{note}</div>
        )}
        {hint && !error && !note && (
          <div style={{ textAlign: "right", fontSize: 11, color: "#5f6368", marginTop: 2 }}>{hint}</div>
        )}
        {spec.flat && value !== "" && !error && (
          <div style={{ textAlign: "right", fontSize: 11, color: "#9aa0a6", marginTop: 2 }}>둘레 환산 {Math.round(Number(value) * 2 * 10) / 10}cm</div>
        )}
      </div>
    );
  };

  const colorRow = (label: string, key: keyof typeof colors) => (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
      <label style={{ fontSize: 13, fontWeight: 600, color: "#5f6368" }}>{label}</label>
      <input type="color" value={colors[key]} onChange={(e) => setColors((c) => ({ ...c, [key]: e.target.value }))}
        style={{ width: 60, height: 30, border: "1px solid #dadce0", borderRadius: 6, cursor: "pointer", padding: 2 }} />
    </div>
  );

  return (
    <div style={{ padding: phone ? 10 : 20, backgroundColor: "#f8f9fa", minHeight: "100vh", boxSizing: "border-box" }}>

      {/* ── 상단 안내 바: 무료 사용 + 로그인 시 암호화 저장 안내 ── */}
      <div style={{ ...panel, padding: phone ? "12px 14px" : "12px 20px", marginBottom: phone ? 10 : 20, display: "flex", alignItems: "center", gap: phone ? 10 : 16, flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: phone ? 0 : 260, fontSize: 13.5, color: "#3c4043", lineHeight: 1.6 }}>
          {userId === null ? (
            <>
              로그인 없이 <b>무료로</b> 바로 사용할 수 있어요.{" "}
              <span style={{ color: "#188038", fontWeight: 600 }}>🔒 로그인하면 입력한 치수가 저장되며, 저장되는 정보는 암호화됩니다.</span>
            </>
          ) : (
            <>
              <span style={{ fontWeight: "bold", color: "#1a73e8" }}>{username || "회원"}</span>님 환영합니다!{" "}
              <span style={{ color: "#188038", fontWeight: 600 }}>🔒 저장한 치수는 암호화되어 보관됩니다.</span>
            </>
          )}
        </div>
        {userId === null ? (
          <button onClick={() => setLoginOpen("header")} style={{ padding: "8px 16px", fontSize: 13, fontWeight: "bold", backgroundColor: "#1a73e8", color: "white", border: "none", borderRadius: 8, cursor: "pointer" }}>
            로그인 / 회원가입
          </button>
        ) : (
          <div style={{ display: "flex", gap: 6 }}>
            <button onClick={() => setAccountOpen(true)} style={{ padding: "7px 14px", fontSize: 12, fontWeight: "bold", backgroundColor: "#fff", color: "#1a73e8", border: "1px solid #d2e3fc", borderRadius: 6, cursor: "pointer" }}>
              내 계정
            </button>
            <button onClick={onLogout} style={{ padding: "7px 14px", fontSize: 12, fontWeight: "bold", backgroundColor: "#fff", color: "#5f6368", border: "1px solid #dadce0", borderRadius: 6, cursor: "pointer" }}>
              로그아웃
            </button>
          </div>
        )}
      </div>

      <div style={{ display: "flex", gap: phone ? 10 : 24, flexDirection: phone ? "column" : "row", flexWrap: tablet ? "wrap" : "nowrap" }}>

      {/* ── 입력 패널 ── */}
      <div style={{ ...panel, ...(phone ? { padding: "8px 14px 16px" } : { width: 320, flex: "none" }) }}>
        <SectionTitle onClick={() => setBodyExpanded((v) => !v)} right={bodyExpanded ? "▲" : "▼"}>
          신체 치수 <span style={{ fontSize: 11, fontWeight: 400, color: "#d93025" }}>(필수)</span>
        </SectionTitle>
        {bodyExpanded && (
          <>
            <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
              {Object.keys(BODY_PRESETS).map((label) => (
                <ToggleBtn key={label} label={label} active={activePreset === label}
                  onClick={() => { setBody((prev) => presetForHeight(BODY_PRESETS[label], prev.height)); setActivePreset(label); }} />
              ))}
              <ToggleBtn label={MY_PRESET} active={activePreset === MY_PRESET} disabled={!savedBody}
                title={savedBody ? "서버에 저장한 내 신체 치수 불러오기" : "저장한 치수가 없습니다"}
                onClick={() => { if (savedBody) { setBody(savedBody); setActivePreset(MY_PRESET); } }} />
            </div>
            {legacyNotice && (
              <div style={{ fontSize: 11.5, color: "#b06000", background: "#fef7e0", borderRadius: 6, padding: "6px 8px", marginBottom: 8, lineHeight: 1.5 }}>
                측정 기준이 둘레로 바뀌었습니다. 이전에 저장한 치수에 없는 항목은 기본값으로 채웠으니 확인 후 다시 저장해 주세요.
              </div>
            )}
            {BODY_FIELDS.map((f) => fieldRow(f, body, BODY_RANGES, onField(setBody, () => setActivePreset(null)), true, bodyNote(f.key)))}
          </>
        )}

        <SectionTitle>복장</SectionTitle>
        <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
          {/* 복장 종류를 바꾸면 항상 다 입은 상태로 시작 (원피스 ↔ 상의+하의를 오갈 때 옷이 빠진 채로 남지 않게) */}
          <ToggleBtn label="상의 + 하의" active={outfitType === "separate"} onClick={() => { setOutfitType("separate"); setShowTop(true); setShowBottom(true); }} />
          <ToggleBtn label="원피스" active={outfitType === "dress"} onClick={() => setOutfitType("dress")} />
        </div>

        {outfitType === "separate" && (
          <>
            <div style={{ display: "flex", gap: 6, marginBottom: 4 }}>
              <ToggleBtn label={`상의 ${showTop ? "보이기" : "숨김"}`} active={showTop} onClick={() => setShowTop((v) => !v)} />
              <ToggleBtn label={`하의 ${showBottom ? "보이기" : "숨김"}`} active={showBottom} onClick={() => setShowBottom((v) => !v)} />
            </div>

            <SectionTitle>상의 치수 <Sub>평면 실측</Sub></SectionTitle>
            {colorRow("색상", "top")}
            {TOP_FIELDS.map((f) => fieldRow(f, top, TOP_RANGES, onField(setTop)))}

            <SectionTitle>하의 치수 <Sub>평면 실측</Sub></SectionTitle>
            <div style={{ display: "flex", gap: 6, marginBottom: 10 }}>
              <ToggleBtn label="바지" active={bottomType === "pants"} onClick={() => setBottomType("pants")} />
              <ToggleBtn label="치마" active={bottomType === "skirt"} onClick={() => setBottomType("skirt")} />
            </div>
            {bottomType === "pants" && <>{colorRow("색상", "pants")}{PANTS_FIELDS.map((f) => f.key === "pantsTotal"
              ? fieldRow(f, pantsForm, PANTS_FORM_RANGES, onPantsField, false, inseamNote, inseamHint)
              : fieldRow(f, pantsForm, PANTS_FORM_RANGES, onPantsField))}</>}
            {bottomType === "skirt" && <>{colorRow("색상", "skirt")}{SKIRT_FIELDS.map((f) => fieldRow(f, skirt, SKIRT_RANGES, onField(setSkirt)))}</>}
          </>
        )}

        {outfitType === "dress" && (
          <>
            <SectionTitle>원피스 치수 <Sub>평면 실측</Sub></SectionTitle>
            {colorRow("색상", "dress")}
            {DRESS_FIELDS.map((f) => fieldRow(f, dress, DRESS_RANGES, onField(setDress)))}
          </>
        )}

        <button onClick={sendToServer} style={{ marginTop: 24, width: "100%", padding: 14, backgroundColor: "#1a73e8", color: "white", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: "bold" }}>
          {userId === null ? "로그인하고 치수 저장하기" : "측정 데이터 서버 저장"}
        </button>
        <p style={{ fontSize: 11, color: "#9aa0a6", margin: "8px 0 0", lineHeight: 1.5 }}>
          {userId === null && "저장은 로그인이 필요합니다. "}신체·상의·바지 치수가 암호화되어 저장됩니다. (치마·원피스는 저장되지 않음)
        </p>
      </div>

      {/* ── 핏 다이어그램 ── */}
      <div style={{ ...panel, boxSizing: "border-box", ...(phone
        ? { height: 600, padding: "12px 8px" }
        : { flex: 1, minWidth: 420, height: 860, padding: "16px 20px" }) }}>
        <FitFigure body={bodyValue} outfit={outfit} colors={colors} items={items} focus={focus} onFocus={setFocus} />
      </div>

      {/* ── 핏 가이드 ── */}
      <div style={{ ...panel, ...(phone ? { padding: 14 } : tablet ? { flex: "1 1 100%" } : { width: 280, flex: "none" }), display: "flex", flexDirection: "column", gap: 10 }}>
        <button onClick={openWishlist} style={{
          width: "100%", padding: "9px 0", fontSize: 13, fontWeight: 700, backgroundColor: "#e8f0fe", color: "#1967d2",
          border: "1px solid #d2e3fc", borderRadius: 8, cursor: "pointer",
        }}>
          💬 개발자한테 바라는 목록
        </button>

        <div>
          <h3 style={{ margin: "0 0 4px", fontSize: 15, color: "#202124" }}>핏 가이드</h3>
          <p style={{ margin: 0, fontSize: 12, color: "#9aa0a6", lineHeight: 1.5 }}>
            치수를 바꾸면 자동으로 다시 계산됩니다. 항목에 {canHover ? "마우스를 올리면" : "누르면"} 그림에서 위치를 보여줍니다.
          </p>
        </div>

        {items.length === 0 ? (
          <div style={{ textAlign: "center", color: "#bdbdbd", fontSize: 12, marginTop: 20 }}>보이는 옷이 없습니다</div>
        ) : (
          <>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {(["danger", "warning", "info", "ok"] as Level[]).map((l) => {
                const n = items.filter((i) => i.level === l).length;
                return n ? <span key={l} style={{ fontSize: 11.5, fontWeight: 600, color: LEVEL_COLOR[l], background: `${LEVEL_COLOR[l]}14`, borderRadius: 10, padding: "2px 8px" }}>
                  {{ danger: "맞지 않음", warning: "주의", info: "참고", ok: "적정" }[l]} {n}
                </span> : null;
              })}
            </div>

            {issues.map((it) => <FitCard key={it.id} item={it} active={focus === it.id} onHover={setFocus} canHover={canHover} />)}
            {issues.length === 0 && (
              <div style={{ fontSize: 13, color: "#188038", background: "#e6f4ea", borderRadius: 10, padding: "10px 12px" }}>모든 항목이 적정합니다 👍</div>
            )}

            {oks.length > 0 && (
              <>
                <button onClick={() => setShowOk((v) => !v)} style={{ background: "none", border: "none", padding: "4px 0", textAlign: "left", fontSize: 12.5, color: "#5f6368", cursor: "pointer", fontWeight: 600 }}>
                  {showOk ? "▾" : "▸"} 적정 항목 {oks.length}개 {showOk ? "접기" : "보기"}
                </button>
                {showOk && oks.map((it) => <FitCard key={it.id} item={it} active={focus === it.id} onHover={setFocus} canHover={canHover} compact />)}
              </>
            )}
          </>
        )}
      </div>
      </div>

      <footer style={{ textAlign: "center", fontSize: 12, color: "#9aa0a6", padding: "18px 0 6px", lineHeight: 1.6 }}>
        <a href="#/privacy" style={{ color: "#5f6368", fontWeight: 600 }}>개인정보 처리방침</a>
        <span style={{ margin: "0 8px" }}>·</span>
        핏 판정은 입력한 치수로 계산한 참고용이며, 원단의 신축성·두께는 반영되지 않습니다.
      </footer>

      {loginOpen && <LoginPage onLoginSuccess={handleLoggedIn} onClose={closeLogin} notice={LOGIN_NOTICE[loginOpen]} />}
      {/* 탈퇴하면 서버가 로그인 쿠키를 지웠으므로 화면도 로그아웃 상태로 (onLogout) */}
      {accountOpen && userId !== null && (
        <AccountDialog username={username} onClose={() => setAccountOpen(false)} onDeleted={() => { setAccountOpen(false); onLogout(); }} />
      )}
    </div>
  );
}

const panel: React.CSSProperties = { background: "white", padding: 20, borderRadius: 16, boxShadow: "0 10px 25px rgba(0,0,0,0.05)" };

function SectionTitle({ children, onClick, right }: { children: React.ReactNode; onClick?: () => void; right?: string }) {
  return (
    <h3 onClick={onClick} style={{
      margin: "18px 0 10px", fontSize: 15, color: "#202124", borderBottom: "1px solid #e8eaed", paddingBottom: 8,
      display: "flex", alignItems: "center", justifyContent: "space-between", cursor: onClick ? "pointer" : "default", userSelect: "none",
    }}>
      <span>{children}</span>{right && <span style={{ fontSize: 12, color: "#80868b" }}>{right}</span>}
    </h3>
  );
}

const Sub = ({ children }: { children: React.ReactNode }) => <span style={{ fontSize: 11, fontWeight: 400, color: "#80868b" }}>{children}</span>;

// 같은 성격의 토글은 모두 같은 중립 스타일 + 켜짐/꺼짐 상태로만 구분 (색에 의미가 없으면 색을 쓰지 않음)
function ToggleBtn({ label, active, onClick, disabled, title }: { label: string; active: boolean; onClick: () => void; disabled?: boolean; title?: string }) {
  return (
    <button onClick={onClick} disabled={disabled} title={title} aria-pressed={active} style={{
      flex: 1, padding: "6px 0", fontSize: 12, fontWeight: 600, borderRadius: 6, transition: "all 0.15s",
      cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.45 : 1,
      backgroundColor: active ? "#e8f0fe" : "#fff",
      color: active ? "#1967d2" : "#5f6368",
      border: `1px solid ${active ? "#aecbfa" : "#dadce0"}`,
    }}>{label}</button>
  );
}

function FitCard({ item, active, onHover, canHover, compact }: { item: FitItem; active: boolean; onHover: (id: PartId | null) => void; canHover: boolean; compact?: boolean }) {
  const c = LEVEL_COLOR[item.level];
  // 마우스: 올려 두는 동안 표시 / 터치: 누를 때마다 켜고 끔
  return (
    <div onMouseEnter={canHover ? () => onHover(item.id) : undefined} onMouseLeave={canHover ? () => onHover(null) : undefined}
         onClick={canHover ? undefined : () => onHover(active ? null : item.id)} style={{
      borderRadius: 10, border: `1px solid ${active ? c : "#e8eaed"}`, borderLeft: `4px solid ${c}`,
      background: active ? `${c}0d` : "#fff", padding: compact ? "7px 10px" : "10px 12px", cursor: "default", transition: "all .12s",
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ fontSize: 12.5, fontWeight: 700, color: "#202124" }}>{item.category}</span>
        {item.diffLabel && <span style={{ marginLeft: "auto", fontSize: 12, fontWeight: 700, color: c, fontVariantNumeric: "tabular-nums" }}>{item.diffLabel}</span>}
      </div>
      <p style={{ margin: "3px 0 0", fontSize: 12, color: "#5f6368", lineHeight: 1.5 }}>{item.message}</p>
    </div>
  );
}
