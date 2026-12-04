import bcrypt from "bcryptjs";
import { route, text, badRequest } from "../../server/http";
import { recordRegister, registerBlocked } from "../../server/limits";
import { isReservedLoginId, newPasswordError, parseUser } from "../../server/models";
import { findUserByLoginId, saveUser } from "../../server/repository";

const DUPLICATE = "이미 존재하는 로그인 ID입니다.";

// POST /api/login/register — 회원가입 (비밀번호는 BCrypt 해싱 후 저장)
//   body: { loginId, password, username?, agreePrivacy: true }
export default route({
  POST: async (req) => {
    const { value, errors } = parseUser(req.body);
    const pwError = errors.password ? null : newPasswordError(value.password, value.loginId);
    if (pwError) errors.password = pwError;
    if (Object.keys(errors).length) return badRequest(errors);
    // 개인정보 수집·이용 동의는 필수 (화면의 체크박스를 거치지 않은 요청도 막음)
    if (req.body?.agreePrivacy !== true) return text(400, "개인정보 수집·이용에 동의해야 가입할 수 있습니다.");
    // 관리자 아이디는 가입으로 만들 수 없음 (먼저 가입한 사람이 관리자 권한을 가져가지 않도록)
    if (isReservedLoginId(value.loginId)) return text(400, "사용할 수 없는 아이디입니다.");

    // 같은 IP에서 계정을 대량으로 만드는 것을 막음
    const blocked = await registerBlocked(req.ip);
    if (blocked) return text(429, blocked);

    if (await findUserByLoginId(value.loginId)) return text(400, DUPLICATE);
    try {
      await saveUser({ ...value, password: await bcrypt.hash(value.password, 10) });
    } catch (e: any) {
      // 동시에 같은 아이디로 가입한 경우 (UNIQUE 제약 위반)
      if (e?.code === "23505") return text(400, DUPLICATE);
      throw e;
    }
    await recordRegister(req.ip);
    return text(200, "회원가입 성공");
  },
});
