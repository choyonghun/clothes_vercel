import { getDb } from "./db";
import { decrypt, decryptJson, encrypt, encryptJson } from "./crypto";
import type { BodySize, ClothSize, PantsSize, User } from "./models";

// 기존 Java BodyStatsRepository / LoginRepository와 같은 역할 (H2 MERGE 대신 Postgres의 ON CONFLICT 사용).
// 개인 정보(치수, 이름)는 server/crypto.ts로 암호화해서 data_enc / username_enc 열에만 저장하고,
// 예전 평문 열은 NULL로 비움. 암호화 이전에 평문으로 저장된 행은 읽을 때 자동으로 암호화해서 다시 저장함.
// BIGINT는 드라이버에 따라 문자열/BigInt로 오므로 프론트가 기대하는 숫자로 변환
const id = (v: unknown) => (v === null || v === undefined ? null : Number(v));

// 암호문을 다른 행에 옮겨 붙여도 복호화되지 않도록 "테이블:주인"을 AAD로 묶음
const userAad = (loginId: string) => `users:${loginId}`;
const sizeAad = (table: SizeTable, userId: number) => `${table}:${userId}`;

// ── 사용자 ─────────────────────────────────────────────
export async function findUserByLoginId(loginId: string): Promise<User | null> {
  const db = await getDb();
  const [r] = await db.query("SELECT * FROM users WHERE login_id = $1", [loginId]);
  if (!r) return null;
  const userId = id(r.user_id)!;
  const username: string | null = r.username_enc ? decrypt(r.username_enc, userAad(r.login_id)) : r.username;
  // 암호화 이전에 가입한 사용자: 이름을 암호화해서 옮겨 둠
  if (!r.username_enc && r.username !== null) {
    await db.query("UPDATE users SET username_enc = $1, username = NULL WHERE user_id = $2", [encrypt(r.username, userAad(r.login_id)), userId]);
  }
  return { userId, loginId: r.login_id, password: r.password, username };
}

/** 회원가입 (개인정보 수집·이용 동의 시각을 함께 기록) */
export async function saveUser(user: User) {
  const db = await getDb();
  const usernameEnc = user.username === null ? null : encrypt(user.username, userAad(user.loginId));
  await db.query("INSERT INTO users (login_id, password, username_enc, privacy_agreed_at) VALUES ($1, $2, $3, now())",
    [user.loginId, user.password, usernameEnc]);
}

/** 비밀번호 변경 (해시된 값을 받음) */
export async function updatePassword(userId: number, passwordHash: string) {
  const db = await getDb();
  await db.query("UPDATE users SET password = $2 WHERE user_id = $1", [userId, passwordHash]);
}

/**
 * 회원 탈퇴: 그 사람의 치수·의견·계정을 모두 지움.
 * 치수 테이블은 users와 외래 키로 묶여 있지 않아 직접 지우고,
 * 의견(wish_comment)은 users를 지우면 ON DELETE CASCADE로 함께 지워짐 (그 의견에 달린 답글도 함께 지워짐)
 */
export async function deleteUserAndData(userId: number) {
  const db = await getDb();
  for (const table of ["body_size", "cloth_size", "pants_size"] as const) {
    await db.query(`DELETE FROM ${table} WHERE user_id = $1`, [userId]);
  }
  await db.query("DELETE FROM wish_comment WHERE user_id = $1", [userId]);
  await db.query("DELETE FROM users WHERE user_id = $1", [userId]);
}

// ── 개발자한테 바라는 목록(댓글) ─────────────────────────
// 익명 게시판이라 작성자 이름은 조회하지 않음 (user_id는 본인 수정 권한 확인에만 사용)
export interface CommentRow {
  commentId: number; userId: number; parentId: number | null; content: string; deleted: boolean;
  createdAt: string; updatedAt: string | null;
}
const iso = (v: unknown) => (v === null || v === undefined ? null : new Date(v as string).toISOString());
const toComment = (r: any): CommentRow => ({
  commentId: id(r.comment_id)!, userId: id(r.user_id)!, parentId: id(r.parent_id), content: r.content, deleted: !!r.deleted,
  createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at),
});

export async function listComments(): Promise<CommentRow[]> {
  const db = await getDb();
  const rows = await db.query("SELECT * FROM wish_comment ORDER BY created_at, comment_id");
  return rows.map(toComment);
}

export async function findComment(commentId: number): Promise<CommentRow | null> {
  const db = await getDb();
  const [r] = await db.query("SELECT * FROM wish_comment WHERE comment_id = $1", [commentId]);
  return r ? toComment(r) : null;
}

export async function insertComment(userId: number, content: string, parentId: number | null) {
  const db = await getDb();
  await db.query("INSERT INTO wish_comment (user_id, content, parent_id) VALUES ($1, $2, $3)", [userId, content, parentId]);
}

export async function updateComment(commentId: number, content: string) {
  const db = await getDb();
  await db.query("UPDATE wish_comment SET content = $2, updated_at = now() WHERE comment_id = $1", [commentId, content]);
}

/** 내용을 비우고 삭제 표시만 함 (답글이 달려 있을 수 있으므로 행은 남김) */
export async function deleteComment(commentId: number) {
  const db = await getDb();
  await db.query("UPDATE wish_comment SET deleted = TRUE, content = '' WHERE comment_id = $1", [commentId]);
}

// ── 신체 / 옷 / 바지 치수 ───────────────────────────────
type SizeTable = "body_size" | "cloth_size" | "pants_size";

// 테이블별 예전 평문 열 (DB 열 이름 → 필드 이름). 암호화 저장 시 이 열들은 NULL로 비움
const PLAIN_COLUMNS: Record<SizeTable, Record<string, string>> = {
  body_size: {
    height: "height", shoulder_width: "shoulderWidth", arm_length: "armLength", leg_length: "legLength",
    chest_circ: "chestCirc", waist_circ: "waistCirc", hip_circ: "hipCirc", thigh_circ: "thighCirc",
  },
  cloth_size: { shoulder: "shoulder", chest_width: "chestWidth", total_length: "totalLength", sleeve_length: "sleeveLength", color: "color" },
  pants_size: { pants_length: "pantsLength", waist: "waist", thigh_width: "thighWidth", rise: "rise", color: "color" },
};

async function saveSize(table: SizeTable, userId: number, data: Record<string, unknown>) {
  const db = await getDb();
  const clearPlain = Object.keys(PLAIN_COLUMNS[table]).map((c) => `${c} = NULL`).join(", ");
  await db.query(
    `INSERT INTO ${table} (user_id, data_enc) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET data_enc = EXCLUDED.data_enc, ${clearPlain}`,
    [userId, encryptJson(data, sizeAad(table, userId))]);
}

async function findSize<T>(table: SizeTable, userId: number): Promise<T | null> {
  const db = await getDb();
  const [r] = await db.query(`SELECT * FROM ${table} WHERE user_id = $1`, [userId]);
  if (!r) return null;
  if (r.data_enc) return { userId, ...decryptJson<object>(r.data_enc, sizeAad(table, userId)) } as T;

  // 암호화 이전에 평문으로 저장된 행: 값을 읽은 뒤 암호화해서 다시 저장 (평문 열은 비워짐)
  const data = Object.fromEntries(Object.entries(PLAIN_COLUMNS[table]).map(([col, field]) => [field, r[col] ?? null]));
  await saveSize(table, userId, data);
  return { userId, ...data } as T;
}

// userId는 행의 키이므로 암호문 안에는 넣지 않음
const withoutUserId = <T extends { userId: number | null }>({ userId, ...rest }: T) => rest;

export const saveBodySize = (s: BodySize) => saveSize("body_size", s.userId!, withoutUserId(s));
export const saveClothSize = (s: ClothSize) => saveSize("cloth_size", s.userId!, withoutUserId(s));
export const savePantsSize = (s: PantsSize) => saveSize("pants_size", s.userId!, withoutUserId(s));

export const findBodyById = (userId: number) => findSize<BodySize>("body_size", userId);
export const findClothById = (userId: number) => findSize<ClothSize>("cloth_size", userId);
export const findPantsById = (userId: number) => findSize<PantsSize>("pants_size", userId);
