import { createHash } from "crypto";
import { getDb } from "./db";

// 비밀번호를 계속 바꿔 넣어 보는 공격(무차별 대입)을 막는 횟수 제한.
// Vercel 함수는 요청마다 다른 인스턴스에서 돌 수 있어 메모리에 셀 수 없으므로 DB(login_failures)에 기록함.
// 아이디·IP는 해시로만 남김 (원래 값은 DB에 저장되지 않음)
//
//  - 같은 아이디로 15분 안에 5번 틀리면 → 15분 동안 그 아이디 로그인 잠시 막음
//  - 같은 IP에서 15분 안에 20번 틀리면 → 여러 아이디를 돌아가며 시도하는 경우까지 막음
//  - 같은 IP에서 1시간 안에 10번 넘게 가입하면 → 계정 대량 생성 막음

export const WINDOW_MIN = 15;
const PER_ID = 5;
const PER_IP = 20;
const REGISTER_WINDOW_MIN = 60;
const REGISTER_PER_IP = 10;

const hash = (kind: string, v: string) => `${kind}:${createHash("sha256").update(`clothes-limit:${kind}:${v}`).digest("hex").slice(0, 40)}`;
export const idKey = (loginId: string) => hash("id", loginId.trim().toLowerCase());
export const ipKey = (ip: string) => hash("ip", ip);
const regKey = (ip: string) => hash("reg", ip);

/** 최근 windowMin 분 안의 기록 수와, 가장 오래된 기록이 풀리기까지 남은 분 */
async function recent(key: string, windowMin: number): Promise<{ count: number; waitMin: number }> {
  const db = await getDb();
  const [r] = await db.query<{ count: string | number; oldest: string | Date | null }>(
    `SELECT count(*) AS count, min(failed_at) AS oldest FROM login_failures
     WHERE key = $1 AND failed_at > now() - make_interval(mins => $2)`, [key, windowMin]);
  const count = Number(r?.count ?? 0);
  const oldest = r?.oldest ? new Date(r.oldest).getTime() : Date.now();
  const waitMin = Math.max(1, Math.ceil((oldest + windowMin * 60_000 - Date.now()) / 60_000));
  return { count, waitMin };
}

const tooMany = (waitMin: number) => `로그인 시도가 너무 많습니다. ${waitMin}분 뒤에 다시 시도해 주세요.`;

/** 로그인(또는 비밀번호 확인) 전에 호출. 막아야 하면 안내 문구, 아니면 null */
export async function loginBlocked(loginId: string, ip: string): Promise<string | null> {
  const [byId, byIp] = await Promise.all([recent(idKey(loginId), WINDOW_MIN), recent(ipKey(ip), WINDOW_MIN)]);
  if (byId.count >= PER_ID) return tooMany(byId.waitMin);
  if (byIp.count >= PER_IP) return tooMany(byIp.waitMin);
  return null;
}

/** 비밀번호가 틀렸을 때 기록 */
export async function recordLoginFailure(loginId: string, ip: string) {
  const db = await getDb();
  await db.query("INSERT INTO login_failures (key) VALUES ($1), ($2)", [idKey(loginId), ipKey(ip)]);
}

/** 로그인에 성공하면 그 아이디의 실패 기록을 지움 (IP 기록은 남겨서 여러 아이디 돌려 보기는 계속 막음) */
export async function clearLoginFailures(loginId: string) {
  const db = await getDb();
  await db.query("DELETE FROM login_failures WHERE key = $1", [idKey(loginId)]);
}

/** 회원가입 전에 호출. 막아야 하면 안내 문구, 아니면 null */
export async function registerBlocked(ip: string): Promise<string | null> {
  const r = await recent(regKey(ip), REGISTER_WINDOW_MIN);
  return r.count >= REGISTER_PER_IP ? `회원가입 요청이 너무 많습니다. ${r.waitMin}분 뒤에 다시 시도해 주세요.` : null;
}

export async function recordRegister(ip: string) {
  const db = await getDb();
  await db.query("INSERT INTO login_failures (key) VALUES ($1)", [regKey(ip)]);
}

/** 하루 지난 기록 정리 (매일 Cron에서 호출) */
export async function purgeOldFailures() {
  const db = await getDb();
  await db.query("DELETE FROM login_failures WHERE failed_at < now() - interval '1 day'");
}
