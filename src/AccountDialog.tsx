import React, { useEffect, useState } from "react";
import axios from "axios";

// [내 계정] 팝업: 비밀번호 변경, 회원 탈퇴 (서버: api/login/account.ts)
// 둘 다 지금 비밀번호를 다시 확인함 (자리를 비운 사이 다른 사람이 바꾸거나 탈퇴시키지 못하게)

interface Props {
  username: string | null;
  onClose: () => void;
  /** 탈퇴가 끝나면 호출 (화면을 로그아웃 상태로) */
  onDeleted: () => void;
}

type Tab = "password" | "delete";

/** 서버 오류 응답을 화면 문구로 (문자열 또는 { 필드: 메시지 }) */
function errorText(e: any): string {
  const data = e?.response?.data;
  if (typeof data === "string" && data) return data;
  if (data && typeof data === "object") return Object.values(data).join("\n");
  return "요청 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.";
}

/** 서버와 같은 규칙 (server/models.ts newPasswordError) — 보내기 전에 바로 알려 주기 위함 */
export function passwordRuleError(pw: string): string | null {
  if (pw.length < 8 || pw.length > 100) return "비밀번호는 8~100자로 정해 주세요.";
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return "비밀번호에는 영문과 숫자가 모두 들어가야 합니다.";
  return null;
}

export default function AccountDialog({ username, onClose, onDeleted }: Props) {
  const [tab, setTab] = useState<Tab>("password");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [del, setDel] = useState({ password: "", understood: false });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const switchTab = (t: Tab) => { setTab(t); setMessage(null); };

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const rule = passwordRuleError(pw.next);
    if (rule) return setMessage({ ok: false, text: rule });
    if (pw.next !== pw.confirm) return setMessage({ ok: false, text: "새 비밀번호와 확인이 서로 다릅니다." });
    setBusy(true);
    try {
      const { data } = await axios.put("/api/login/account", { currentPassword: pw.current, newPassword: pw.next });
      setPw({ current: "", next: "", confirm: "" });
      setMessage({ ok: true, text: typeof data === "string" ? data : "비밀번호가 변경되었습니다." });
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  const deleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !del.understood) return;
    if (!window.confirm("정말 탈퇴할까요? 저장한 치수와 의견이 모두 삭제되며 되돌릴 수 없습니다.")) return;
    setBusy(true);
    try {
      const { data } = await axios.delete("/api/login/account", { data: { password: del.password } });
      alert(typeof data === "string" ? data : "회원 탈퇴가 완료되었습니다.");
      onDeleted();
    } catch (err) {
      setMessage({ ok: false, text: errorText(err) });
      setBusy(false);
    }
  };

  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} style={{
      position: "fixed", inset: 0, backgroundColor: "rgba(0,0,0,0.45)", display: "flex", justifyContent: "center", alignItems: "center", zIndex: 9000,
    }}>
      <div role="dialog" aria-modal="true" aria-label="내 계정" style={{
        position: "relative", padding: "28px 28px 24px", background: "white", borderRadius: 16,
        boxShadow: "0 24px 64px rgba(0,0,0,0.25)", width: 380, maxWidth: "92vw", maxHeight: "90vh", overflowY: "auto", boxSizing: "border-box",
      }}>
        <button type="button" onClick={onClose} aria-label="닫기" style={{
          position: "absolute", top: 12, right: 14, background: "none", border: "none", fontSize: 20, color: "#9aa0a6", cursor: "pointer",
        }}>×</button>
        <h2 style={{ margin: "0 0 4px", fontSize: 18, color: "#202124" }}>내 계정</h2>
        <p style={{ margin: "0 0 16px", fontSize: 13, color: "#5f6368" }}>{username ? `${username}님` : "로그인한 계정"}의 설정</p>

        <div role="tablist" style={{ display: "flex", gap: 6, marginBottom: 16 }}>
          {([["password", "비밀번호 변경"], ["delete", "회원 탈퇴"]] as [Tab, string][]).map(([t, label]) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => switchTab(t)} style={{
              flex: 1, padding: "8px 0", fontSize: 13, fontWeight: 600, borderRadius: 8, cursor: "pointer",
              border: `1px solid ${tab === t ? (t === "delete" ? "#f6aea9" : "#aecbfa") : "#dadce0"}`,
              background: tab === t ? (t === "delete" ? "#fce8e6" : "#e8f0fe") : "#fff",
              color: tab === t ? (t === "delete" ? "#c5221f" : "#1967d2") : "#5f6368",
            }}>{label}</button>
          ))}
        </div>

        {tab === "password" ? (
          <form onSubmit={changePassword}>
            {/* 브라우저 비밀번호 관리자가 어느 계정인지 알 수 있게 (화면에는 보이지 않음) */}
            <input type="text" name="username" autoComplete="username" value={username ?? ""} readOnly hidden />
            <Field label="지금 비밀번호" value={pw.current} autoComplete="current-password" onChange={(v) => setPw({ ...pw, current: v })} />
            <Field label="새 비밀번호" value={pw.next} autoComplete="new-password" onChange={(v) => setPw({ ...pw, next: v })}
                   hint="8자 이상, 영문과 숫자를 모두 포함" />
            <Field label="새 비밀번호 확인" value={pw.confirm} autoComplete="new-password" onChange={(v) => setPw({ ...pw, confirm: v })} />
            <Message m={message} />
            <button type="submit" disabled={busy || !pw.current || !pw.next || !pw.confirm} style={primaryBtn(busy || !pw.current || !pw.next || !pw.confirm)}>
              비밀번호 변경
            </button>
          </form>
        ) : (
          <form onSubmit={deleteAccount}>
            <div style={{ fontSize: 13, color: "#3c4043", background: "#fef7e0", borderRadius: 8, padding: "10px 12px", lineHeight: 1.6, marginBottom: 14 }}>
              탈퇴하면 아래 정보가 <b>즉시 모두 삭제</b>되며 되돌릴 수 없습니다.
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
                <li>아이디·이름·비밀번호</li>
                <li>저장한 신체·상의·바지 치수</li>
                <li>"개발자한테 바라는 목록"에 남긴 의견 (그 의견에 달린 답글 포함)</li>
              </ul>
            </div>
            <Field label="지금 비밀번호" value={del.password} autoComplete="current-password" onChange={(v) => setDel({ ...del, password: v })} />
            <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13, color: "#3c4043", margin: "4px 0 12px", cursor: "pointer" }}>
              <input type="checkbox" checked={del.understood} onChange={(e) => setDel({ ...del, understood: e.target.checked })} style={{ marginTop: 3 }} />
              위 내용을 확인했으며, 삭제된 정보는 복구할 수 없다는 것에 동의합니다.
            </label>
            <Message m={message} />
            <button type="submit" disabled={busy || !del.password || !del.understood} style={{
              ...primaryBtn(busy || !del.password || !del.understood), backgroundColor: "#d93025",
            }}>
              회원 탈퇴
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

function Field({ label, value, onChange, autoComplete, hint }: { label: string; value: string; onChange: (v: string) => void; autoComplete: string; hint?: string }) {
  return (
    <label style={{ display: "block", marginBottom: 10 }}>
      <span style={{ display: "block", fontSize: 12.5, fontWeight: 600, color: "#5f6368", marginBottom: 4 }}>{label}</span>
      <input type="password" value={value} autoComplete={autoComplete} onChange={(e) => onChange(e.target.value)}
             style={{ width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid #dadce0", boxSizing: "border-box", fontSize: 14 }} />
      {hint && <span style={{ display: "block", fontSize: 11.5, color: "#80868b", marginTop: 3 }}>{hint}</span>}
    </label>
  );
}

function Message({ m }: { m: { ok: boolean; text: string } | null }) {
  if (!m) return null;
  return (
    <div role={m.ok ? "status" : "alert"} style={{
      fontSize: 12.5, lineHeight: 1.5, borderRadius: 8, padding: "8px 10px", marginBottom: 10, whiteSpace: "pre-line",
      color: m.ok ? "#188038" : "#c5221f", background: m.ok ? "#e6f4ea" : "#fce8e6",
    }}>{m.text}</div>
  );
}

const primaryBtn = (disabled: boolean): React.CSSProperties => ({
  width: "100%", padding: 12, marginTop: 4, backgroundColor: "#1a73e8", color: "white", border: "none", borderRadius: 8,
  cursor: disabled ? "default" : "pointer", fontWeight: "bold", opacity: disabled ? 0.5 : 1,
});
