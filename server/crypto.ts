import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

// 개인 정보(신체·옷 치수, 이름)를 DB에 저장하기 전에 AES-256-GCM으로 암호화함.
// DB가 유출되더라도 키(DATA_ENCRYPTION_KEY)가 없으면 내용을 읽을 수 없음.
// GCM은 위·변조 검출도 함께 하므로, 누군가 DB 값을 바꾸면 복호화가 실패함.
// AAD(추가 인증 데이터)로 "테이블:사용자"를 묶어서, 다른 사람 행의 암호문을 복사해 넣어도 복호화되지 않음.
//
// 저장 형식: "v1." + base64url(IV 12바이트 | 인증 태그 16바이트 | 암호문)
// (비밀번호는 여기서 다루지 않음 — 복호화할 필요가 없으므로 기존대로 BCrypt 해시로 저장)

const VERSION = "v1";
const IV_LEN = 12;
const TAG_LEN = 16;

let cachedKey: Buffer | null = null;

function key(): Buffer {
  if (cachedKey) return cachedKey;
  // Vercel 화면에 값을 붙여 넣을 때 섞이기 쉬운 앞뒤 공백·줄바꿈·따옴표는 무시
  const k = process.env.DATA_ENCRYPTION_KEY?.trim().replace(/^["']|["']$/g, "").trim();
  if (k) {
    const buf = /^[0-9a-fA-F]{64}$/.test(k) ? Buffer.from(k, "hex") : Buffer.from(k, "base64");
    if (buf.length !== 32) throw new Error("DATA_ENCRYPTION_KEY는 32바이트 값(16진수 64자)이어야 합니다.");
    return (cachedKey = buf);
  }
  // 배포 환경이거나 실제 Postgres(DATABASE_URL)에 연결할 때는 키가 반드시 있어야 함.
  // (예: create-admin 스크립트를 배포 DB에 대고 실행하면서 키를 빠뜨리면, 아래 개발용 키로 암호화되어
  //  배포 서버에서는 복호화가 안 되므로 미리 막음)
  if (process.env.VERCEL || process.env.DATABASE_URL || process.env.POSTGRES_URL)
    throw new Error("DATA_ENCRYPTION_KEY 환경변수가 설정되지 않았습니다. (배포 서버와 같은 값을 지정해야 합니다)");
  // 로컬 파일 DB(.data/) 전용 개발 키 (session.ts의 local-dev-only-secret과 같은 방식)
  return (cachedKey = createHash("sha256").update("local-dev-only-data-key").digest());
}

export function encrypt(plain: string, aad: string): string {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(aad));
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return `${VERSION}.${Buffer.concat([iv, cipher.getAuthTag(), enc]).toString("base64url")}`;
}

export function decrypt(token: string, aad: string): string {
  const [ver, data] = token.split(".");
  if (ver !== VERSION || !data) throw new Error("알 수 없는 암호문 형식입니다.");
  const buf = Buffer.from(data, "base64url");
  const iv = buf.subarray(0, IV_LEN);
  const tag = buf.subarray(IV_LEN, IV_LEN + TAG_LEN);
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(buf.subarray(IV_LEN + TAG_LEN)), decipher.final()]).toString("utf8");
}

export const encryptJson = (value: unknown, aad: string) => encrypt(JSON.stringify(value), aad);
export const decryptJson = <T>(token: string, aad: string): T => JSON.parse(decrypt(token, aad));
