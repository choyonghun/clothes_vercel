import { route, text } from "../../server/http";
import { getDb } from "../../server/db";
import { purgeOldFailures } from "../../server/limits";

// GET /api/cron/keepalive — Vercel Cron이 하루 한 번 호출 (vercel.json의 "crons", 매일 18:00 UTC = 한국 03:00)
//
// 왜 필요한가: Supabase 무료 플랜은 DB에 한동안(약 7일) 접속이 없으면 프로젝트를 자동으로 일시 정지함.
// 정지되면 로그인·회원가입이 "서버 내부 오류"로 실패하므로, 매일 DB에 가볍게 접속해서 정지되지 않게 함.
// 겸사겸사 하루 지난 로그인 실패 기록도 정리함.
//
// Vercel 환경변수에 CRON_SECRET을 넣어 두면 Vercel Cron만 호출할 수 있음
// (Vercel이 "Authorization: Bearer <CRON_SECRET>" 헤더를 붙여서 호출함). 없으면 누구나 호출할 수 있지만
// 하는 일이 DB 조회 한 번과 오래된 기록 정리뿐이라 위험하지 않음
export default route({
  GET: async (req) => {
    const secret = process.env.CRON_SECRET;
    if (secret && req.authorization !== `Bearer ${secret}`) return text(401, "Unauthorized");

    // 실제 테이블을 읽어야 "사용 중"으로 집계됨. 결과(가입자 수 등)는 응답에 담지 않음
    const db = await getDb();
    await db.query("SELECT 1 FROM users LIMIT 1");
    await purgeOldFailures();
    return text(200, "ok");
  },
});
