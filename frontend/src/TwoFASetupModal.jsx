import { useEffect, useState } from "react";
import { setup2FA, enable2FA } from "./api";

export default function TwoFASetupModal({ open, onClose, token }) {
  const [loading, setLoading] = useState(false);
  const [qr, setQr] = useState("");
  const [secret, setSecret] = useState("");
  const [backupCodes, setBackupCodes] = useState([]);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (!open) return;

    const run = async () => {
      setMsg("");
      setQr("");
      setSecret("");
      setBackupCodes([]);
      setCode("");
      setLoading(true);

      try {
        const r = await setup2FA(token);
        if (!r.ok) {
          setMsg(r.message || "2FA setup failed");
          return;
        }

        setQr(r.qrDataUrl || "");
        setSecret(r.secret || "");
        setBackupCodes(Array.isArray(r.backupCodes) ? r.backupCodes : []);
      } catch (e) {
        setMsg(e?.message || "2FA setup error");
      } finally {
        setLoading(false);
      }
    };

    run();
  }, [open, token]);

  const confirm = async () => {
    setMsg("");
    const c = code.trim();
    if (!c) return setMsg("Enter the 6-digit code from Authenticator.");

    setLoading(true);
    try {
      const r = await enable2FA(token, c);
      if (!r.ok) {
        setMsg(r.message || "Invalid code");
        return;
      }

      setMsg("2FA enabled ✅");
      setTimeout(() => onClose?.(), 900);
    } catch (e) {
      setMsg(e?.message || "Confirm error");
    } finally {
      setLoading(false);
    }
  };

  if (!open) return null;

  return (
    <div className="amOverlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className="amModal" role="dialog" aria-modal="true">
        <div className="amHead">
          <div>
            <div className="amTitle">Enable 2FA</div>
            <div className="amSub">Scan the QR, then enter the 6-digit code.</div>
          </div>
          <button className="amClose" onClick={onClose}>✕</button>
        </div>

        <div className="amBody">
          {loading && !qr && <div className="amMuted">Loading…</div>}

          {qr && (
            <>
              <div style={{ display: "flex", justifyContent: "center", marginBottom: 12 }}>
                <img src={qr} alt="2FA QR" style={{ width: 220, height: 220, borderRadius: 14 }} />
              </div>

              <div className="amMuted" style={{ fontSize: 12, marginBottom: 10 }}>
                Secret (backup): <b>{secret || "-"}</b>
              </div>

              {backupCodes.length > 0 && (
                <div style={{ marginTop: 12, marginBottom: 12 }}>
                  <div className="sc-fsLabel">Backup codes (save these — shown once)</div>
                  <div className="amMsg ok">
                    {backupCodes.map((c) => (
                      <div key={c} style={{ fontWeight: 900, letterSpacing: 0.5 }}>
                        {c}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="sc-fsLabel">6-digit code</div>
              <input
                className="sc-input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="123456"
                onKeyDown={(e) => e.key === "Enter" && confirm()}
              />

              <div className="amActions" style={{ paddingLeft: 0, paddingRight: 0 }}>
                <button className="sc-btn" onClick={onClose} disabled={loading}>
                  Cancel
                </button>
                <button className="sc-btn sc-btnPrimary" onClick={confirm} disabled={loading}>
                  Enable 2FA
                </button>
              </div>
            </>
          )}

          {msg && <div className={`amMsg ${msg.includes("✅") ? "ok" : "err"}`}>{msg}</div>}
        </div>
      </div>
    </div>
  );
}
