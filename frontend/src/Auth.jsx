import { useMemo, useState } from "react";
import "./auth.css";
import { loginUser, registerUser, verify2FA } from "./api";

function UserIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none">
      <path d="M12 12c2.8 0 5-2.2 5-5s-2.2-5-5-5-5 2.2-5 5 2.2 5 5 5Z" stroke="currentColor" strokeWidth="1.6"/>
      <path d="M4 21c1.7-3.4 4.6-5 8-5s6.3 1.6 8 5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
    </svg>
  );
}
function MailIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none">
      <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5v9A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5v-9Z" stroke="currentColor" strokeWidth="1.6"/>
      <path d="m5.5 7 6.5 5 6.5-5" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/>
    </svg>
  );
}
function LockIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none">
      <path d="M7 11V8.5A5 5 0 0 1 12 3.5a5 5 0 0 1 5 5V11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
      <path d="M6.5 11h11A2.5 2.5 0 0 1 20 13.5v5A2.5 2.5 0 0 1 17.5 21h-11A2.5 2.5 0 0 1 4 18.5v-5A2.5 2.5 0 0 1 6.5 11Z" stroke="currentColor" strokeWidth="1.6"/>
    </svg>
  );
}

export default function Auth({ onAuth }) {
  const [mode, setMode] = useState("login");
  const isLogin = useMemo(() => mode === "login", [mode]);

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");

  const [step, setStep] = useState("auth"); // auth | twofa
  const [twoFAToken, setTwoFAToken] = useState("");
  const [twoCode, setTwoCode] = useState("");
  const [backupCode, setBackupCode] = useState("");

  const submit = async () => {
    try {
      setMsg("");
      setLoading(true);

      const r =
        mode === "register"
          ? await registerUser({ username, email, password })
          : await loginUser({ email, password });

      if (!r.ok) return setMsg(r.message || "Auth failed");

      if (r.requires2FA && r.twoFAToken) {
        setTwoFAToken(r.twoFAToken);
        setStep("twofa");
        return;
      }

      if (r.token) {
        localStorage.setItem("token", r.token);
        onAuth(r.token);
        return;
      }

      setMsg("Unexpected response");
    } finally {
      setLoading(false);
    }
  };

  const submit2FA = async () => {
    try {
      setMsg("");
      setLoading(true);

      const payload = { twoFAToken };

      if (backupCode.trim()) payload.backupCode = backupCode.trim();
      else payload.code = twoCode.trim();

      const r = await verify2FA(payload);

      if (!r.ok) return setMsg(r.message || "2FA failed");

      localStorage.setItem("token", r.token);
      onAuth(r.token);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="authPage">
      <div className="authCard">
        <div className={`authCardInner ${isLogin ? "isLogin" : "isRegister"}`}>
          <div className={`side ${isLogin ? "sideWelcomeRight" : "sideWelcome"}`}>
            <div className="welcomeText">
              <h1>{isLogin ? "WELCOME BACK!" : "WELCOME!"}</h1>
              <p>
                {step === "twofa"
                  ? "Enter your authenticator code to continue."
                  : isLogin
                  ? "Login to continue your secure session."
                  : "Create your account to start chatting securely."}
              </p>
            </div>
          </div>

          <div className="side sideForm">
            <div className="formBox">
              {step === "twofa" ? (
                <>
                  <h2 className="formTitle">Two-Factor</h2>

                  <div className="field">
                    <label className="label">6-digit code</label>
                    <div className="inputWrap">
                      <LockIcon />
                      <input
                        className="input"
                        value={twoCode}
                        onChange={(e) => setTwoCode(e.target.value)}
                        placeholder="123456"
                        inputMode="numeric"
                        onKeyDown={(e) => e.key === "Enter" && submit2FA()}
                      />
                    </div>
                  </div>

                  <div className="field">
                    <label className="label">Or backup code</label>
                    <div className="inputWrap">
                      <LockIcon />
                      <input
                        className="input"
                        value={backupCode}
                        onChange={(e) => setBackupCode(e.target.value)}
                        placeholder="ABCD-EFGH"
                        onKeyDown={(e) => e.key === "Enter" && submit2FA()}
                      />
                    </div>
                  </div>

                  <button className="btnPrimary" onClick={submit2FA} disabled={loading}>
                    {loading ? "Verifying..." : "Verify"}
                  </button>

                  <div className="switchRow">
                    <button
                      className="linkBtn"
                      onClick={() => {
                        setStep("auth");
                        setTwoFAToken("");
                        setTwoCode("");
                        setBackupCode("");
                        setMsg("");
                      }}
                      type="button"
                    >
                      Back
                    </button>
                  </div>

                  {msg && <div className="errorBox">{msg}</div>}
                </>
              ) : (
                <>
                  <h2 className="formTitle">{isLogin ? "Login" : "Register"}</h2>

                  {!isLogin && (
                    <div className="field">
                      <label className="label">Username</label>
                      <div className="inputWrap">
                        <UserIcon />
                        <input
                          className="input"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          placeholder="username"
                          autoComplete="username"
                        />
                      </div>
                    </div>
                  )}

                  <div className="field">
                    <label className="label">Email</label>
                    <div className="inputWrap">
                      <MailIcon />
                      <input
                        className="input"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="email"
                        autoComplete="email"
                      />
                    </div>
                  </div>

                  <div className="field">
                    <label className="label">Password</label>
                    <div className="inputWrap">
                      <LockIcon />
                      <input
                        className="input"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="password"
                        type="password"
                        autoComplete={isLogin ? "current-password" : "new-password"}
                        onKeyDown={(e) => e.key === "Enter" && submit()}
                      />
                    </div>
                  </div>

                  <button className="btnPrimary" onClick={submit} disabled={loading}>
                    {loading ? "Please wait..." : isLogin ? "Login" : "Register"}
                  </button>

                  {msg && <div className="errorBox">{msg}</div>}

                  <div className="switchRow">
                    {isLogin ? "Don't have an account? " : "Already have an account? "}
                    <button
                      className="linkBtn"
                      onClick={() => {
                        setMsg("");
                        setMode(isLogin ? "register" : "login");
                      }}
                      type="button"
                    >
                      {isLogin ? "Sign Up" : "Sign In"}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
