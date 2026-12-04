import bcrypt from "bcryptjs";
import { route, text, badRequest, denyUnlessOwner, type ApiRequest, type ApiResult } from "../../server/http";
import { clearLoginFailures, loginBlocked, recordLoginFailure } from "../../server/limits";
import { newPasswordError, type User } from "../../server/models";
import { deleteUserAndData, findUserByLoginId, updatePassword } from "../../server/repository";
import { clearSessionCookie } from "../../server/session";

// /api/login/account — 로그인한 본인 계정 관리
//   PUT    { currentPassword, newPassword }   비밀번호 변경
//   DELETE { password }                       회원 탈퇴 (치수·의견·계정 모두 삭제)
// 둘 다 지금 비밀번호를 다시 확인함 (자리를 비운 사이 다른 사람이 바꾸거나 탈퇴시키지 못하게).
// 비밀번호 확인이 틀린 횟수도 로그인과 같은 제한을 받음.
// (Vercel 무료 플랜은 함수 개수 제한이 있어 한 파일에서 메서드로 나눔)

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** 세션의 사용자와 비밀번호를 확인. 맞으면 사용자, 아니면 오류 응답 */
async function verify(req: ApiRequest, password: string): Promise<{ error: ApiResult } | { user: User }> {
  const denied = denyUnlessOwner(req, null);
  if (denied) return { error: denied };
  const loginId = req.session!.loginId;
  if (!password) return { error: badRequest({ password: "지금 비밀번호를 입력해주세요." }) };

  const blocked = await loginBlocked(loginId, req.ip);
  if (blocked) return { error: text(429, blocked) };
  const user = await findUserByLoginId(loginId);
  if (!user || user.userId !== req.session!.userId) return { error: text(401, "로그인 정보가 없습니다. 다시 로그인해 주세요.") };
  if (!(await bcrypt.compare(password, user.password))) {
    await recordLoginFailure(loginId, req.ip);
    return { error: text(400, "지금 비밀번호가 틀렸습니다.") };
  }
  await clearLoginFailures(loginId);
  return { user };
}

export default route({
  PUT: async (req) => {
    const currentPassword = str(req.body?.currentPassword), newPassword = str(req.body?.newPassword);
    const r = await verify(req, currentPassword);
    if ("error" in r) return r.error;

    const err = newPasswordError(newPassword, r.user.loginId);
    if (err) return badRequest({ newPassword: err });
    if (newPassword === currentPassword) return badRequest({ newPassword: "지금 비밀번호와 다른 비밀번호를 입력해 주세요." });

    await updatePassword(r.user.userId!, await bcrypt.hash(newPassword, 10));
    return text(200, "비밀번호가 변경되었습니다.");
  },

  DELETE: async (req) => {
    const r = await verify(req, str(req.body?.password));
    if ("error" in r) return r.error;

    await deleteUserAndData(r.user.userId!);
    // 로그인 쿠키도 지워서 바로 로그아웃 상태로
    return { ...text(200, "회원 탈퇴가 완료되었습니다. 저장된 정보는 모두 삭제되었습니다."), cookies: [clearSessionCookie(req.secure)] };
  },
});
