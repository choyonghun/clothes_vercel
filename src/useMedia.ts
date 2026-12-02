import { useEffect, useState } from "react";

// 화면 크기·입력 방식에 따라 배치를 바꾸기 위한 미디어 쿼리 훅 (휴대폰 대응)

/** 휴대폰: 세 칸(입력·그림·핏 가이드)을 위아래로 쌓음 */
export const PHONE = "(max-width: 760px)";
/** 태블릿·좁은 창: 입력·그림은 나란히, 핏 가이드는 아래 줄로 */
export const TABLET = "(max-width: 1120px)";
/** 마우스처럼 "올려 두기(hover)"가 되는 기기. 아니면(터치) 탭으로 열고 닫음 */
export const CAN_HOVER = "(hover: hover) and (pointer: fine)";

const query = (q: string) => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(q) : null);

export function useMedia(q: string, fallback = false): boolean {
  const [match, setMatch] = useState(() => query(q)?.matches ?? fallback);
  useEffect(() => {
    const mql = query(q);
    if (!mql) return;
    const on = () => setMatch(mql.matches);
    on();
    mql.addEventListener("change", on);
    return () => mql.removeEventListener("change", on);
  }, [q]);
  return match;
}
