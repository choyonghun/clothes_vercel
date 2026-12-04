import React from "react";

// 개인정보 처리방침 (#/privacy). 로그인하지 않아도 볼 수 있음.
//
// ⚠ 공개 전에 아래 OPERATOR의 [ ] 부분을 실제 정보로 바꿔 주세요.
//   개인정보 보호법상 처리방침에는 개인정보 보호책임자(또는 담당 부서)의 연락처가 들어가야 합니다.
//   SUPABASE_REGION은 Supabase 대시보드 → Project Settings → General의 Region 값입니다.
//   내용이 실제 운영과 달라지면(수집 항목 추가 등) 이 문서도 함께 고치고 시행일을 바꿔야 합니다.
const OPERATOR = {
  service: "옷핏 확인",
  name: "[운영자 이름을 입력하세요]",
  email: "[연락받을 이메일을 입력하세요]",
};
const SUPABASE_REGION = "[Supabase 프로젝트 지역을 입력하세요 (예: 서울 ap-northeast-2)]";
const EFFECTIVE_DATE = "2026년 12월 4일";

export default function PrivacyPage({ onBack }: { onBack: () => void }) {
  return (
    <div style={{ backgroundColor: "#f8f9fa", minHeight: "100vh", padding: "20px 12px", boxSizing: "border-box" }}>
      <article style={{ maxWidth: 760, margin: "0 auto", background: "#fff", borderRadius: 16, padding: "24px 22px 32px",
                        boxShadow: "0 10px 25px rgba(0,0,0,0.05)", color: "#3c4043", fontSize: 14, lineHeight: 1.75, boxSizing: "border-box" }}>
        <button onClick={onBack} style={{ background: "none", border: "none", color: "#1a73e8", cursor: "pointer", padding: 0, fontSize: 13, fontWeight: 600 }}>
          ← 핏 화면으로 돌아가기
        </button>
        <h1 style={{ fontSize: 22, color: "#202124", margin: "14px 0 4px" }}>개인정보 처리방침</h1>
        <p style={{ margin: "0 0 18px", color: "#80868b", fontSize: 13 }}>시행일: {EFFECTIVE_DATE}</p>

        <p>{OPERATOR.service}(이하 "서비스")는 이용자의 개인정보를 소중히 다루며, 「개인정보 보호법」에 따라 아래와 같이 처리합니다.
          회원가입 없이도 핏 비교 기능은 모두 쓸 수 있고, 이때 입력한 치수는 이용자의 브라우저에서만 계산되며 서버에 저장되지 않습니다.</p>

        <H>1. 수집하는 항목과 목적</H>
        <Table rows={[
          ["회원가입 (필수)", "아이디, 비밀번호", "회원 식별, 로그인"],
          ["회원가입 (선택)", "이름", "화면에 환영 문구 표시"],
          ["치수 저장 시", "신체 치수(키, 어깨 너비, 팔·다리 길이, 가슴·허리·엉덩이·허벅지 둘레), 상의·바지 치수와 색상", "저장한 치수를 다시 불러와 핏 비교"],
          ["의견 남길 때", "작성한 의견 내용 (화면에는 익명으로 표시)", "서비스 개선 요청 확인·답변"],
          ["자동 생성", "로그인 유지 쿠키, 로그인 실패·회원가입 시 아이디·접속 IP의 해시값", "로그인 상태 유지, 비밀번호 무단 대입·계정 대량 생성 차단"],
        ]} />
        <p>신체 치수는 체형을 알 수 있는 정보이므로 아래 5번과 같이 암호화해서 보관합니다.</p>

        <H>2. 보유 기간과 파기</H>
        <ul>
          <li>회원 정보·치수·의견: <b>회원 탈퇴 시 즉시 삭제</b>합니다. 탈퇴는 로그인 후 [내 계정] → [회원 탈퇴]에서 할 수 있습니다.</li>
          <li>로그인 실패·회원가입 기록(해시값): 24시간이 지나면 자동으로 삭제합니다.</li>
          <li>로그인 유지 쿠키: 마지막 사용 후 30분이 지나거나 로그아웃하면 삭제됩니다.</li>
        </ul>

        <H>3. 제3자 제공</H>
        <p>이용자의 개인정보를 제3자에게 제공하지 않습니다. 법령에 따라 수사기관 등이 적법한 절차로 요청하는 경우는 예외입니다.</p>

        <H>4. 처리 위탁과 국외 보관</H>
        <p>서비스 운영을 위해 아래 업체의 클라우드를 이용하며, 개인정보는 이 업체들의 서버에 저장·처리됩니다.</p>
        <Table head={["받는 자", "국가·지역", "맡기는 일", "항목"]} rows={[
          ["Vercel Inc.", "미국", "웹사이트·서버 실행", "1번의 모든 항목 (처리 과정에서 전달)"],
          ["Supabase Inc.", SUPABASE_REGION, "데이터베이스 보관", "1번의 모든 항목 (치수·이름은 암호화된 상태)"],
        ]} />
        <p>정보는 이용자가 서비스를 이용할 때 인터넷(암호화된 HTTPS 연결)을 통해 전송되며, 보유 기간은 2번과 같습니다.
          국외 보관을 원하지 않으면 회원가입 없이 서비스를 이용하거나 탈퇴할 수 있습니다.</p>

        <H>5. 안전하게 지키기 위한 조치</H>
        <ul>
          <li>이름과 모든 치수는 AES-256-GCM으로 <b>암호화</b>해서 저장합니다. 데이터베이스가 유출되더라도 암호화 키 없이는 읽을 수 없습니다.</li>
          <li>비밀번호는 되돌릴 수 없는 방식(bcrypt 해시)으로만 저장하므로 운영자도 알 수 없습니다.</li>
          <li>모든 통신은 HTTPS로 암호화됩니다.</li>
          <li>같은 아이디로 비밀번호를 여러 번 틀리면 잠시 로그인을 막아 무단 접근을 차단합니다.</li>
          <li>로그인한 본인만 자신의 치수를 조회·수정할 수 있습니다.</li>
        </ul>

        <H>6. 이용자의 권리</H>
        <ul>
          <li><b>열람·정정:</b> 로그인하면 저장한 치수가 화면에 표시되며, 고친 뒤 다시 저장하면 바뀝니다.</li>
          <li><b>삭제·처리 정지:</b> [내 계정] → [회원 탈퇴]로 모든 정보를 즉시 삭제할 수 있습니다.</li>
          <li><b>비밀번호 변경:</b> [내 계정] → [비밀번호 변경]에서 할 수 있습니다.</li>
          <li>그 밖의 요청은 아래 연락처로 보내 주시면 지체 없이 처리합니다.</li>
        </ul>

        <H>7. 쿠키</H>
        <p>로그인 상태를 유지하기 위한 쿠키 1개(clothes_session)만 사용하며, 광고·추적용 쿠키는 쓰지 않습니다.
          브라우저 설정에서 쿠키를 막을 수 있지만, 그러면 로그인이 유지되지 않습니다.</p>

        <H>8. 개인정보 보호책임자</H>
        <ul>
          <li>이름: {OPERATOR.name}</li>
          <li>연락처: {OPERATOR.email}</li>
        </ul>
        <p>개인정보 침해에 대한 상담이 필요하면 개인정보침해신고센터(privacy.kisa.or.kr, 국번 없이 118),
          개인정보분쟁조정위원회(kopico.go.kr, 1833-6972)에 문의할 수 있습니다.</p>

        <H>9. 처리방침의 변경</H>
        <p>이 처리방침이 바뀌면 시행 7일 전부터 이 페이지를 통해 알립니다.</p>
      </article>
    </div>
  );
}

const H = ({ children }: { children: React.ReactNode }) => (
  <h2 style={{ fontSize: 16, color: "#202124", margin: "26px 0 8px", paddingBottom: 6, borderBottom: "1px solid #e8eaed" }}>{children}</h2>
);

function Table({ head = ["구분", "항목", "목적"], rows }: { head?: string[]; rows: string[][] }) {
  const cell: React.CSSProperties = { border: "1px solid #e8eaed", padding: "7px 9px", verticalAlign: "top", textAlign: "left" };
  return (
    <div style={{ overflowX: "auto", margin: "8px 0" }}>
      <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13, minWidth: 420 }}>
        <thead><tr>{head.map((h) => <th key={h} style={{ ...cell, background: "#f8f9fa", fontWeight: 700 }}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} style={cell}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
