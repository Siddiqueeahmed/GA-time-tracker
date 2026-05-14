import { useState } from "react";
import { api, setToken } from "./api";

// ─── Helpers ─────────────────────────────────────────────────────────────

function isIslanderEmail(s) {
  return /^[^\s@]+@islander\.tamucc\.edu$/i.test(s.trim());
}
function isANumber(s) {
  return /^[Aa]\d{8}$/.test(s.trim());
}

// ─── Logo mark (shared across screens) ──────────────────────────────────

function LogoBlock() {
  return (
    <div className="llogo">
      <div className="llogo-mark">
        <svg viewBox="0 0 16 16" fill="none">
          <rect x="1.5" y="1.5" width="10" height="10" rx="1.2" fill="#111"/>
          <rect x="9.5" y="1.5" width="5"  height="5"  rx="1.2" fill="#111"/>
          <rect x="1.5" y="9.5" width="5"  height="5"  rx="1.2" fill="#111"/>
          <rect x="9.5" y="9.5" width="5"  height="5"  rx="1.2" fill="#111" opacity=".35"/>
        </svg>
      </div>
      <div>
        <div className="llogo-title">GA Time Sheet</div>
        <div className="llogo-sub">PAIRS · TAMU-CC</div>
      </div>
    </div>
  );
}

// ─── Sign-in screen ───────────────────────────────────────────────────────

function LoginForm({ onLogin, onCreateAccount, onForgotPassword }) {
  const [u,    setU]    = useState("");
  const [p,    setP]    = useState("");
  const [err,  setErr]  = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setErr("");
    setBusy(true);
    try {
      const data = await api.login(u.trim(), p);
      localStorage.setItem("ga_user", JSON.stringify(data.user));
      onLogin(data.user);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="lw">
      <div className="lbg"><div className="lbg-g"/><div className="lbg-glow"/></div>
      <div className="lcard">
        <LogoBlock/>
        <div className="lform-h">Sign in</div>
        <div className="lform-d">Enter your credentials to access your time logs.</div>
        {err && <div className="lerr">{err}</div>}
        <form onSubmit={submit}>
          <div className="ff">
            <label>Username</label>
            <input autoFocus placeholder="your.username" value={u}
              onChange={e => { setU(e.target.value); setErr(""); }}/>
          </div>
          <div className="ff">
            <label>Password</label>
            <div style={{position:"relative"}}>
              <input type={show?"text":"password"} placeholder="••••••••••" value={p}
                onChange={e => { setP(e.target.value); setErr(""); }}
                style={{paddingRight:46}}/>
              <button type="button" onClick={() => setShow(s => !s)}
                style={{position:"absolute",right:12,top:"50%",transform:"translateY(-50%)",
                  background:"none",border:"none",color:"var(--t3)",cursor:"pointer",
                  fontSize:11,fontFamily:"var(--font-m)"}}>
                {show ? "hide" : "show"}
              </button>
            </div>
          </div>
          <button type="submit" className="lbtn" disabled={busy}>
            {busy ? "Signing in…" : "Sign In →"}
          </button>
        </form>
        <div className="llink-row">
          <span>Don&apos;t have an account? </span>
          <button onClick={onCreateAccount}>Create Account</button>
        </div>
        <div className="llink-row" style={{marginTop:8}}>
          <button onClick={onForgotPassword}>Forgot password?</button>
        </div>
      </div>
    </div>
  );
}

// ─── Forgot Password screens ──────────────────────────────────────────────

function ForgotPassword({ onBack }) {
  const [step,    setStep]    = useState(1); // 1 = enter email, 2 = enter code+pw
  const [email,   setEmail]   = useState("");
  const [code,    setCode]    = useState("");
  const [pw,      setPw]      = useState("");
  const [confirm, setConfirm] = useState("");
  const [devCode, setDevCode] = useState("");
  const [err,     setErr]     = useState("");
  const [info,    setInfo]    = useState("");
  const [busy,    setBusy]    = useState(false);
  const [done,    setDone]    = useState(false);

  async function requestCode(e) {
    e.preventDefault();
    if (!email.trim()) { setErr("Email is required."); return; }
    setErr(""); setBusy(true);
    try {
      const res = await fetch("/api/v1/auth/password/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Request failed");
      if (data.devCode) setDevCode(data.devCode);
      setInfo(`If that email is registered, a code was sent to ${email.trim()}.`);
      setStep(2);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode(e) {
    e.preventDefault();
    if (pw !== confirm) { setErr("Passwords do not match."); return; }
    if (pw.length < 8)  { setErr("Password must be at least 8 characters."); return; }
    setErr(""); setBusy(true);
    try {
      const res = await fetch("/api/v1/auth/password/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase(), code: code.trim(), newPassword: pw }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Verification failed");
      setDone(true);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  if (done) {
    return (
      <div className="lw">
        <div className="lbg"><div className="lbg-g"/><div className="lbg-glow"/></div>
        <div className="lcard">
          <LogoBlock/>
          <div className="lform-h">Password Updated</div>
          <div className="lform-d">Your password has been changed. Sign in with your new password.</div>
          <button className="lbtn" onClick={onBack}>Back to Sign In →</button>
        </div>
      </div>
    );
  }

  if (step === 2) {
    return (
      <div className="lw">
        <div className="lbg"><div className="lbg-g"/><div className="lbg-glow"/></div>
        <div className="lcard">
          <LogoBlock/>
          <div className="lform-h">Reset Password</div>
          {info && <div className="lform-d">{info}</div>}
          {devCode && (
            <div className="dev-code">
              <span>Dev mode — Your code: <strong>{devCode}</strong></span>
              <div className="dc-note">Set EMAIL_USER + EMAIL_PASS in backend/.env to send real emails.</div>
            </div>
          )}
          {err && <div className="lerr">{err}</div>}
          <form onSubmit={verifyCode}>
            <div className="ff">
              <label>Verification Code</label>
              <input autoFocus placeholder="000000" value={code}
                onChange={e => { setCode(e.target.value); setErr(""); }}
                maxLength={6} style={{letterSpacing:"0.25em",fontSize:18,textAlign:"center"}}/>
            </div>
            <div className="ff">
              <label>New Password</label>
              <input type="password" placeholder="At least 8 characters" value={pw}
                onChange={e => { setPw(e.target.value); setErr(""); }}/>
            </div>
            <div className="ff">
              <label>Confirm New Password</label>
              <input type="password" placeholder="Repeat your password" value={confirm}
                onChange={e => { setConfirm(e.target.value); setErr(""); }}/>
            </div>
            <button type="submit" className="lbtn" disabled={busy}>
              {busy ? "Resetting…" : "Reset Password →"}
            </button>
          </form>
          <div className="llink-row">
            <button onClick={() => { setStep(1); setErr(""); setCode(""); }}>← Back</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="lw">
      <div className="lbg"><div className="lbg-g"/><div className="lbg-glow"/></div>
      <div className="lcard">
        <LogoBlock/>
        <div className="lform-h">Forgot Password</div>
        <div className="lform-d">Enter your Islander email address and we&apos;ll send a reset code.</div>
        {err && <div className="lerr">{err}</div>}
        <form onSubmit={requestCode}>
          <div className="ff">
            <label>Email</label>
            <input autoFocus type="email" placeholder="you@islander.tamucc.edu" value={email}
              onChange={e => { setEmail(e.target.value); setErr(""); }}/>
          </div>
          <button type="submit" className="lbtn" disabled={busy}>
            {busy ? "Sending…" : "Send Reset Code →"}
          </button>
        </form>
        <div className="llink-row">
          <button onClick={onBack}>← Back to Sign In</button>
        </div>
      </div>
    </div>
  );
}

// ─── Create Account screen ────────────────────────────────────────────────

function CreateAccount({ onSuccess, onBack }) {
  const [form, setForm] = useState({
    identifier: "",
    email:      "",
    username:   "",
    password:   "",
    confirm:    "",
  });
  const [step,      setStep]      = useState(1);
  const [sentEmail, setSentEmail] = useState("");
  const [devCode,   setDevCode]   = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [err,       setErr]       = useState("");
  const [loading,   setLoading]   = useState(false);

  function field(key) {
    return e => { setForm(v => ({ ...v, [key]: e.target.value })); setErr(""); };
  }

  const identIsANum = isANumber(form.identifier);

  // ── Step 1: send code ────────────────────────────────────────────────
  async function handleRequestCode(e) {
    e.preventDefault();
    setErr("");

    const ident    = form.identifier.trim();
    const emailOk  = isIslanderEmail(ident);
    const aNumOk   = isANumber(ident);

    if (!emailOk && !aNumOk) {
      setErr("Enter a valid Islander email (you@islander.tamucc.edu) or A# (e.g. A12345678).");
      return;
    }
    if (!form.username.trim()) { setErr("Username is required."); return; }
    if (!/^[a-zA-Z0-9._-]{3,30}$/.test(form.username.trim())) {
      setErr("Username must be 3–30 characters. Allowed: letters, numbers, . _ -"); return;
    }
    if (form.password.length < 8) { setErr("Password must be at least 8 characters."); return; }
    if (form.password !== form.confirm) { setErr("Passwords do not match."); return; }

    // Determine the email to send to
    let verifyEmail = "";
    if (emailOk) {
      verifyEmail = ident.toLowerCase();
    } else {
      if (!isIslanderEmail(form.email)) {
        setErr("Please enter your Islander email address so we can send the verification code.");
        return;
      }
      verifyEmail = form.email.trim().toLowerCase();
    }

    setLoading(true);
    try {
      const res = await api.registerRequest({
        identifier: ident.toUpperCase(),
        email:      verifyEmail,
        username:   form.username.trim().toLowerCase(),
        password:   form.password,
      });
      setSentEmail(verifyEmail);
      if (res.devCode) setDevCode(res.devCode);
      setStep(2);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setLoading(false);
    }
  }

  // ── Step 2: verify code ──────────────────────────────────────────────
  async function handleVerify(e) {
    e.preventDefault();
    setErr("");
    setLoading(true);
    try {
      const data = await api.registerVerify(sentEmail, codeInput.trim());
      localStorage.setItem("ga_user", JSON.stringify(data.user));
      onSuccess(data.user);
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setLoading(false);
    }
  }

  // ── Verify screen ────────────────────────────────────────────────────
  if (step === 2) {
    return (
      <div className="lw">
        <div className="lbg"><div className="lbg-g"/><div className="lbg-glow"/></div>
        <div className="lcard">
          <LogoBlock/>
          <div className="lform-h">Verify Email</div>
          <div className="lform-d">
            A 6-digit code was sent to{" "}
            <strong style={{color:"var(--t1)"}}>{sentEmail}</strong>.
            Enter it below to activate your account.
          </div>

          {devCode && (
            <div className="dev-code">
              <span>Dev mode — Your code: <strong>{devCode}</strong></span>
              <div className="dc-note">
                Set EMAIL_USER + EMAIL_PASS in backend/.env to send real emails.
              </div>
            </div>
          )}

          {err && <div className="lerr">{err}</div>}
          <form onSubmit={handleVerify}>
            <div className="ff">
              <label>Verification Code</label>
              <input
                autoFocus
                placeholder="000000"
                value={codeInput}
                onChange={e => { setCodeInput(e.target.value); setErr(""); }}
                maxLength={6}
                style={{letterSpacing:"0.25em",fontSize:18,textAlign:"center"}}
              />
            </div>
            <button type="submit" className="lbtn" disabled={loading}>
              {loading ? "Verifying…" : "Verify & Create Account"}
            </button>
          </form>
          <div className="llink-row">
            <button onClick={() => { setStep(1); setErr(""); setCodeInput(""); setDevCode(""); }}>
              ← Back
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Registration form ────────────────────────────────────────────────
  return (
    <div className="lw">
      <div className="lbg"><div className="lbg-g"/><div className="lbg-glow"/></div>
      <div className="lcard">
        <LogoBlock/>
        <div className="lform-h">Create Account</div>
        <div className="lform-d">
          Register using your Islander email address or A-number.
        </div>
        {err && <div className="lerr">{err}</div>}
        <form onSubmit={handleRequestCode}>
          <div className="ff">
            <label>Islander Email or A#</label>
            <input
              autoFocus
              placeholder="you@islander.tamucc.edu  or  A12345678"
              value={form.identifier}
              onChange={field("identifier")}
            />
          </div>

          {identIsANum && (
            <div className="ff">
              <label>
                Islander Email{" "}
                <span style={{color:"var(--t3)",textTransform:"none",letterSpacing:0}}>
                  — for verification code
                </span>
              </label>
              <input
                placeholder="you@islander.tamucc.edu"
                value={form.email}
                onChange={field("email")}
              />
            </div>
          )}

          <div className="ff">
            <label>Username</label>
            <input placeholder="e.g. first.last" value={form.username} onChange={field("username")}/>
          </div>
          <div className="ff">
            <label>Password</label>
            <input type="password" placeholder="At least 8 characters" value={form.password} onChange={field("password")}/>
          </div>
          <div className="ff">
            <label>Confirm Password</label>
            <input type="password" placeholder="Repeat your password" value={form.confirm} onChange={field("confirm")}/>
          </div>

          <button type="submit" className="lbtn" disabled={loading}>
            {loading ? "Sending code…" : "Continue →"}
          </button>
        </form>

        <div className="llink-row">
          <span>Already have an account? </span>
          <button onClick={onBack}>Sign In</button>
        </div>
      </div>
    </div>
  );
}

// ─── Root auth-flow component (exported) ─────────────────────────────────

export default function LoginPage({ onLogin }) {
  const [view, setView] = useState("login");

  if (view === "create")   return <CreateAccount  onSuccess={onLogin} onBack={() => setView("login")}/>;
  if (view === "forgot")   return <ForgotPassword onBack={() => setView("login")}/>;
  return (
    <LoginForm
      onLogin={onLogin}
      onCreateAccount={() => setView("create")}
      onForgotPassword={() => setView("forgot")}
    />
  );
}
