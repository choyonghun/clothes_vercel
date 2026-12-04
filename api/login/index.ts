import bcrypt from "bcryptjs";
import { route, text, badRequest } from "../../server/http";
import { clearLoginFailures, loginBlocked, recordLoginFailure } from "../../server/limits";
import { parseUser } from "../../server/models";
import { findUserByLoginId } from "../../server/repository";
import { sessionCookie } from "../../server/session";

// POST /api/login — 로그인 (Java LoginController.login)
export default route({
  POST: async (req) => {
    const { value, errors } = parseUser(req.body);
    if (Object.keys(errors).length) return badRequest(errors);

    // 같은 아이디·IP로 너무 많이 틀렸으면 잠시 막음 (비밀번호 무차별 대입 방지, server/limits.ts)
    const blocked = await loginBlocked(value.loginId, req.ip);
    if (blocked) return text(429, blocked);

    const user = await findUserByLoginId(value.loginId);
    // 사용자가 존재하고 비밀번호가 일치하는지 확인 (BCrypt 비교)
    if (!user || !(await bcrypt.compare(value.password, user.password))) {
      await recordLoginFailure(value.loginId, req.ip);
      return text(401, "아이디 또는 비밀번호가 틀렸습니다.");
    }
    await clearLoginFailures(value.loginId);

    const session = { userId: user.userId!, loginId: user.loginId, username: user.username };
    // 성공 시 사용자 정보 반환 (비밀번호 제외)
    return { json: { ...user, password: null }, cookies: [sessionCookie(session, req.secure)] };
  },
});
