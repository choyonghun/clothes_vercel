import React, { useEffect, useState } from "react";
import axios from "axios";
import { passwordRuleError } from "./AccountDialog";

interface LoginPageProps {
  onLoginSuccess: (userId: number, username: string) => void;
  onClose: () => void;
  /** 팝업 위쪽에 보여줄 안내 (예: 저장 버튼을 눌러서 열린 경우) */
  notice?: string;
}

// 로그인 없이도 측정 화면을 쓸 수 있고, 저장하고 싶을 때만 이 팝업으로 로그인/회원가입함
export default function LoginPage({ onLoginSuccess, onClose, notice }: LoginPageProps) {
  const [isRegister, setIsRegister] = useState(false);
  const [form, setForm] = useState({ loginId: "", password: "", username: "" });
  const [busy, setBusy] = useState(false);
  // 회원가입: 개인정보 수집·이용 동의 (필수, 서버도 확인함)
  const [agree, setAgree] = useState(false);

  // Esc 키로 닫기
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      if (isRegister) {
        // --- [회원가입 로직] ---
        const rule = passwordRuleError(form.password);
        if (rule) { alert(rule); return; }
        if (!agree) { alert("개인정보 수집·이용에 동의해야 가입할 수 있습니다."); return; }
        await axios.post("/api/login/register", { ...form, agreePrivacy: true });
        alert("회원가입이 완료되었습니다! 이제 로그인해주세요.");
        setIsRegister(false);
        setAgree(false);
        setForm({ loginId: form.loginId, password: "", username: "" });
      } else {
        // --- [로그인 로직] ---
        const response = await axios.post("/api/login", {
          loginId: form.loginId,
          password: form.password,
        });
        const user = response.data;
        onLoginSuccess(user.userId, user.username);
      }
    } catch (error: any) {
      let errorMessage = "요청 중 오류가 발생했습니다.";
      const data = error.response?.data;
      if (typeof data === "string" && data) errorMessage = data;
      // 입력 검증 실패(400)는 { 필드명: 메시지 } 형태
      else if (data && typeof data === "object") errorMessage = data.message || Object.values(data).join("\n") || errorMessage;
      alert(errorMessage);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} style={{
      position: "fixed", inset: 0, backgroundColor: "rgba(0,0,0,0.45)",
      display: "flex", justifyContent: "center", alignItems: "center", zIndex: 9000,
    }}>
      <form onSubmit={handleSubmit} role="dialog" aria-modal="true" aria-label={isRegister ? "회원가입" : "로그인"} style={{
        position: "relative", padding: "36px 40px 28px", background: "white", borderRadius: 16,
        boxShadow: "0 24px 64px rgba(0,0,0,0.25)", width: 350, maxWidth: "90vw", boxSizing: "border-box",
      }}>
        <button type="button" onClick={onClose} aria-label="닫기" style={{
          position: "absolute", top: 12, right: 14, background: "none", border: "none", fontSize: 20, color: "#9aa0a6", cursor: "pointer",
        }}>×</button>

        <h2 style={{ textAlign: "center", color: "#1a73e8", margin: "0 0 12px" }}>
          {isRegister ? "회원가입" : "로그인"}
        </h2>

        {notice && (
          <p style={{ fontSize: 13, color: "#202124", textAlign: "center", margin: "0 0 12px", lineHeight: 1.5 }}>{notice}</p>
        )}

        <div style={{ fontSize: 12, color: "#188038", background: "#e6f4ea", borderRadius: 8, padding: "8px 10px", marginBottom: 18, lineHeight: 1.5 }}>
          🔒 로그인하면 입력한 치수가 저장되며, 저장되는 정보는 암호화되어 보관됩니다.
        </div>

        {isRegister && (
          <input
            type="text"
            placeholder="이름 (선택)"
            value={form.username}
            style={inputStyle}
            onChange={(e) => setForm({ ...form, username: e.target.value })}
          />
        )}
        <input
          type="text"
          placeholder="아이디"
          autoComplete="username"
          autoFocus
          value={form.loginId}
          style={inputStyle}
          onChange={(e) => setForm({ ...form, loginId: e.target.value })}
        />
        <input
          type="password"
          placeholder="비밀번호"
          autoComplete={isRegister ? "new-password" : "current-password"}
          value={form.password}
          style={inputStyle}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
        />
        {isRegister && (
          <>
            <p style={{ fontSize: 11.5, color: "#80868b", margin: "-4px 0 10px 2px" }}>비밀번호: 8자 이상, 영문과 숫자를 모두 포함</p>
            <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 12.5, color: "#3c4043", margin: "0 0 12px", lineHeight: 1.5, cursor: "pointer" }}>
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ marginTop: 2 }} />
              <span>
                <b>[필수]</b> 개인정보 수집·이용에 동의합니다. (아이디·비밀번호·이름(선택)·저장한 치수, 탈퇴 시 즉시 삭제){" "}
                <a href="#/privacy" target="_blank" rel="noopener noreferrer" style={{ color: "#1a73e8" }}>처리방침 보기</a>
              </span>
            </label>
          </>
        )}

        <button type="submit" disabled={busy} style={{ ...buttonStyle, opacity: busy ? 0.6 : 1 }}>
          {isRegister ? "가입하기" : "로그인"}
        </button>

        <p
          onClick={() => {
            setIsRegister(!isRegister);
            setAgree(false);
            setForm({ loginId: "", password: "", username: "" }); // 전환 시 폼 초기화
          }}
          style={{ textAlign: "center", margin: "15px 0 0", cursor: "pointer", color: "#5f6368", fontSize: 14 }}
        >
          {isRegister ? "이미 계정이 있으신가요? 로그인" : "계정이 없으신가요? 회원가입"}
        </p>
        <p style={{ textAlign: "center", margin: "10px 0 0", fontSize: 12 }}>
          <a href="#/privacy" target="_blank" rel="noopener noreferrer" style={{ color: "#9aa0a6" }}>개인정보 처리방침</a>
        </p>
      </form>
    </div>
  );
}

const inputStyle = { width: "100%", padding: "12px", marginBottom: "10px", borderRadius: "8px", border: "1px solid #ddd", boxSizing: "border-box" as "border-box" };
const buttonStyle = { width: "100%", padding: "14px", backgroundColor: "#1a73e8", color: "white", border: "none", borderRadius: "8px", cursor: "pointer", fontWeight: "bold" as "bold" };
