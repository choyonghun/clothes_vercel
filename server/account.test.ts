import { test } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { PGlite } from "@electric-sql/pglite";
import { SCHEMA, setLocalDb, getDb } from "./db";
import { sessionCookie } from "./session";
import { findBodyById, findUserByLoginId, insertComment, saveBodySize, saveUser } from "./repository";
import register from "../api/login/register";
import login from "../api/login/index";
import account from "../api/login/account";
import keepalive from "../api/cron/keepalive";

/**
 * 회원가입 규칙·로그인 횟수 제한·비밀번호 변경·회원 탈퇴·DB 자동 접속(Cron)을 메모리 DB(PGlite)로 끝까지 호출해 봄
 */
setLocalDb(async () => {
  const pg = new PGlite();
  await pg.exec(SCHEMA);
  return { query: async (sql, params) => (await pg.query<any>(sql, params)).rows };
});

async function call(fn: any, method: string, opts: { body?: unknown; cookie?: string; ip?: string; auth?: string } = {}) {
  const headers: Record<string, string> = { "x-forwarded-for": opts.ip ?? "10.0.0.1" };
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.auth) headers.authorization = opts.auth;
  const req: any = { method, headers, body: opts.body === undefined ? "" : JSON.stringify(opts.body), query: {} };
  let status = 200, out = "", cookies: string[] = [];
  const res: any = {
    setHeader(k: string, v: any) { if (k === "Set-Cookie") cookies = v; },
    end(b: string) { out = b; }, set statusCode(v: number) { status = v; }, get statusCode() { return status; },
  };
  await fn(req, res);
  let json: any = null;
  try { json = JSON.parse(out); } catch { json = out; }
  return { status, json, cookies };
}

const sessionOf = async (loginId: string) => {
  const u = (await findUserByLoginId(loginId))!;
  return sessionCookie({ userId: u.userId!, loginId, username: u.username }, false).split(";")[0];
};

test("회원가입: 약한 비밀번호는 거절", async () => {
  for (const [password, why] of [["abc123", "8자 미만"], ["abcdefgh", "숫자 없음"], ["12345678", "영문 없음"], ["weakuser1", "아이디와 같음"]]) {
    const r = await call(register, "POST", { body: { loginId: "weakuser1", password, agreePrivacy: true } });
    assert.equal(r.status, 400, why);
    assert.ok(r.json.password, why);
  }
  assert.equal(await findUserByLoginId("weakuser1"), null);
});

test("회원가입: 개인정보 동의 없으면 거절, 동의하면 동의 시각 기록", async () => {
  const no = await call(register, "POST", { body: { loginId: "consent_user", password: "goodpass1" } });
  assert.equal(no.status, 400);
  assert.equal(no.json, "개인정보 수집·이용에 동의해야 가입할 수 있습니다.");

  const yes = await call(register, "POST", { body: { loginId: "consent_user", password: "goodpass1", agreePrivacy: true } });
  assert.equal(yes.status, 200);
  const [row] = await (await getDb()).query("SELECT privacy_agreed_at FROM users WHERE login_id = 'consent_user'");
  assert.ok(row.privacy_agreed_at);
});

test("규칙이 생기기 전 4자 비밀번호로 가입한 사람도 로그인은 됨", async () => {
  await saveUser({ loginId: "old_user", password: await bcrypt.hash("1234", 4), username: null });
  const r = await call(login, "POST", { body: { loginId: "old_user", password: "1234" }, ip: "10.0.0.9" });
  assert.equal(r.status, 200);
});

test("로그인: 같은 아이디로 5번 틀리면 맞는 비밀번호도 잠시 막힘 (429)", async () => {
  await saveUser({ loginId: "victim", password: await bcrypt.hash("rightpass1", 4), username: null });
  for (let i = 0; i < 5; i++) {
    // 매번 다른 IP에서 시도해도 아이디 기준으로 막혀야 함
    const r = await call(login, "POST", { body: { loginId: "victim", password: `wrong${i}` }, ip: `10.1.0.${i}` });
    assert.equal(r.status, 401);
  }
  const blocked = await call(login, "POST", { body: { loginId: "victim", password: "rightpass1" }, ip: "10.1.0.99" });
  assert.equal(blocked.status, 429);
  assert.match(blocked.json, /분 뒤에 다시 시도/);

  // 대소문자만 바꿔도 같은 아이디로 셈
  assert.equal((await call(login, "POST", { body: { loginId: "VICTIM", password: "x1234" } })).status, 429);
  // 다른 아이디는 영향 없음
  assert.equal((await call(login, "POST", { body: { loginId: "old_user", password: "1234" }, ip: "10.2.0.1" })).status, 200);
});

test("로그인: 같은 IP에서 여러 아이디로 20번 틀리면 막힘, 성공하면 아이디 기록은 지워짐", async () => {
  for (let i = 0; i < 20; i++) {
    const r = await call(login, "POST", { body: { loginId: `nouser${i}`, password: "wrong1" }, ip: "10.3.3.3" });
    assert.equal(r.status, 401);
  }
  assert.equal((await call(login, "POST", { body: { loginId: "old_user", password: "1234" }, ip: "10.3.3.3" })).status, 429);
  assert.equal((await call(login, "POST", { body: { loginId: "old_user", password: "1234" }, ip: "10.3.3.4" })).status, 200);

  // 4번 틀린 뒤 성공하면 다시 5번의 기회가 생김
  await saveUser({ loginId: "forgetful", password: await bcrypt.hash("rightpass1", 4), username: null });
  for (let i = 0; i < 4; i++) await call(login, "POST", { body: { loginId: "forgetful", password: "nope1" }, ip: "10.4.0.1" });
  assert.equal((await call(login, "POST", { body: { loginId: "forgetful", password: "rightpass1" }, ip: "10.4.0.1" })).status, 200);
  assert.equal((await call(login, "POST", { body: { loginId: "forgetful", password: "nope1" }, ip: "10.4.0.1" })).status, 401);
});

test("로그인 실패 기록에는 아이디·IP 원문이 남지 않음", async () => {
  const rows = await (await getDb()).query("SELECT key FROM login_failures");
  assert.ok(rows.length > 0);
  for (const { key } of rows) assert.ok(!/victim|nouser|10\.\d/.test(key), key);
});

test("비밀번호 변경", async () => {
  await call(register, "POST", { body: { loginId: "changer", password: "firstpass1", agreePrivacy: true }, ip: "10.5.0.1" });
  const cookie = await sessionOf("changer");

  assert.equal((await call(account, "PUT", { body: { currentPassword: "firstpass1", newPassword: "secondpass2" } })).status, 401); // 로그인 안 함
  const wrong = await call(account, "PUT", { cookie, body: { currentPassword: "nope", newPassword: "secondpass2" } });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.json, "지금 비밀번호가 틀렸습니다.");
  const weak = await call(account, "PUT", { cookie, body: { currentPassword: "firstpass1", newPassword: "short1" } });
  assert.equal(weak.status, 400);
  assert.ok(weak.json.newPassword);
  const same = await call(account, "PUT", { cookie, body: { currentPassword: "firstpass1", newPassword: "firstpass1" } });
  assert.equal(same.status, 400);

  const ok = await call(account, "PUT", { cookie, body: { currentPassword: "firstpass1", newPassword: "secondpass2" } });
  assert.equal(ok.status, 200);
  assert.equal((await call(login, "POST", { body: { loginId: "changer", password: "firstpass1" }, ip: "10.5.0.2" })).status, 401);
  assert.equal((await call(login, "POST", { body: { loginId: "changer", password: "secondpass2" }, ip: "10.5.0.2" })).status, 200);
});

test("회원 탈퇴: 비밀번호 확인 후 계정·치수·의견 모두 삭제, 로그인 쿠키 삭제", async () => {
  await call(register, "POST", { body: { loginId: "leaver", password: "leavepass1", username: "떠나는 사람", agreePrivacy: true }, ip: "10.6.0.1" });
  await call(register, "POST", { body: { loginId: "stayer", password: "staypass1", agreePrivacy: true }, ip: "10.6.0.1" });
  const leaver = (await findUserByLoginId("leaver"))!, stayer = (await findUserByLoginId("stayer"))!;
  const body = { height: 170, shoulderWidth: 44, armLength: 58, legLength: 78, chestCirc: 92, waistCirc: 78, hipCirc: 94, thighCirc: 54 };
  await saveBodySize({ userId: leaver.userId!, ...body });
  await saveBodySize({ userId: stayer.userId!, ...body });
  await insertComment(leaver.userId!, "탈퇴할 사람의 의견", null);
  await insertComment(stayer.userId!, "남는 사람의 의견", null);
  const cookie = await sessionOf("leaver");

  const wrong = await call(account, "DELETE", { cookie, body: { password: "nope" } });
  assert.equal(wrong.status, 400);
  assert.ok(await findUserByLoginId("leaver"));

  const ok = await call(account, "DELETE", { cookie, body: { password: "leavepass1" } });
  assert.equal(ok.status, 200);
  assert.match(ok.cookies[0], /Max-Age=0/);

  const db = await getDb();
  assert.equal(await findUserByLoginId("leaver"), null);
  assert.equal(await findBodyById(leaver.userId!), null);
  assert.equal((await db.query("SELECT 1 FROM wish_comment WHERE user_id = $1", [leaver.userId])).length, 0);
  // 다른 사람 데이터는 그대로
  assert.ok(await findBodyById(stayer.userId!));
  assert.equal((await db.query("SELECT 1 FROM wish_comment WHERE user_id = $1", [stayer.userId])).length, 1);
  // 탈퇴한 아이디로는 로그인 불가
  assert.equal((await call(login, "POST", { body: { loginId: "leaver", password: "leavepass1" }, ip: "10.6.0.2" })).status, 401);
});

test("DB 자동 접속(Cron): CRON_SECRET이 있으면 맞는 헤더만 허용, 하루 지난 실패 기록 정리", async () => {
  const db = await getDb();
  await db.query("INSERT INTO login_failures (key, failed_at) VALUES ('id:old', now() - interval '2 days')");

  process.env.CRON_SECRET = "test-cron-secret";
  assert.equal((await call(keepalive, "GET")).status, 401);
  assert.equal((await call(keepalive, "GET", { auth: "Bearer wrong" })).status, 401);
  const ok = await call(keepalive, "GET", { auth: "Bearer test-cron-secret" });
  assert.equal(ok.status, 200);
  assert.equal(ok.json, "ok");
  delete process.env.CRON_SECRET;
  assert.equal((await call(keepalive, "GET")).status, 200);

  assert.equal((await db.query("SELECT 1 FROM login_failures WHERE key = 'id:old'")).length, 0);
});
