import { useState } from "react";
import { Icons } from "./icons.jsx";
import { forgotPassword, loginUser, registerUser, resetPassword } from "./api.js";
import "./Login.css";

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function MaterialSymbol({ children }) {
  return <span className="material-symbols-rounded login-symbol" aria-hidden="true">{children}</span>;
}

export default function Login({ onLogin, onGuest, oauthError, onCancel, resetToken, onResetDone }) {
  const [mode, setMode] = useState(resetToken ? "reset" : "signin");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState(oauthError || "");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);

  const clearMessages = () => { setError(""); setNotice(""); };
  const continueWithGoogle = () => { window.location.href = "/api/auth/google"; };

  const continueAsGuest = async () => {
    setLoading(true);
    clearMessages();
    try {
      const response = await fetch("/api/auth/guest", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not continue as guest");
      onGuest(data);
    } catch (err) {
      setError(err.message || "Could not continue as guest. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    clearMessages();
    const cleanEmail = email.trim().toLowerCase();
    if (mode !== "reset" && !emailPattern.test(cleanEmail)) return setError("Enter a valid email address.");

    // The first sign-in step asks only for an email. Password entry is shown
    // on the next screen so the initial login card stays focused and simple.
    if (mode === "signin") {
      setMode("password");
      return;
    }
    if (mode !== "forgot" && !password) return setError("Enter your password.");
    if (mode === "register") {
      if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username.trim())) return setError("Username must be 3–32 characters and use letters, numbers, dots, underscores or hyphens.");
      if (password.length < 8) return setError("Use a password with at least 8 characters.");
      if (password !== confirmPassword) return setError("Your passwords do not match.");
    }
    if (mode === "reset") {
      if (password.length < 8) return setError("Use a password with at least 8 characters.");
      if (password !== confirmPassword) return setError("Your passwords do not match.");
    }

    setLoading(true);
    try {
      if (mode === "forgot") {
        await forgotPassword(cleanEmail);
        setNotice("If an account uses that email, password reset instructions will be sent.");
      } else if (mode === "reset") {
        await resetPassword(resetToken, password);
        onResetDone?.();
        setMode("signin");
        setPassword("");
        setConfirmPassword("");
        setNotice("Your password has been reset. Sign in with your new password.");
      } else if (mode === "register") {
        const data = await registerUser(username.trim(), cleanEmail, password);
        onLogin(data);
      } else if (mode === "password") {
        const data = await loginUser(cleanEmail, password);
        onLogin(data);
      }
    } catch (err) {
      setError(err.message || "Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const changeMode = (nextMode) => {
    clearMessages();
    setPassword("");
    setConfirmPassword("");
    setMode(nextMode);
  };

  const heading = mode === "register" ? "Create your account" : mode === "forgot" ? "Reset your password" : mode === "reset" ? "Choose a new password" : mode === "password" ? "Enter your password" : "Welcome to FigoAI";
  const submitLabel = mode === "register" ? "Create account" : mode === "forgot" ? "Send reset instructions" : mode === "reset" ? "Save new password" : mode === "password" ? "Continue" : "Continue";

  return (
    <div className="login-container dark">
      <div className="login-card login-card--simple" role="dialog" aria-labelledby="login-heading" aria-modal="true">
        {onCancel && <button onClick={onCancel} className="login-card__close" type="button" aria-label="Close"><MaterialSymbol>close</MaterialSymbol></button>}
        <div className="login-card__brand"><span className="login-card__brand-mark"><img src="/logo-mark.png" alt="FigoAI logo" /></span><span>FigoAI</span></div>
        <h1 id="login-heading" className="login-card__simple-heading">{heading}</h1>
        <p className="login-card__simple-subtitle">
          {mode === "register" ? "Create an account to keep your conversations and preferences synced." : mode === "forgot" ? "Enter your account email and we’ll send reset instructions when an account matches." : mode === "reset" ? "Use a strong password you haven’t used on another site." : mode === "password" ? "Continue securely with your FigoAI account password." : "Get thoughtful help with learning, coding, research and everyday questions."}
        </p>

        {(mode === "signin" || mode === "register") && (
          <>
            <button type="button" className="social-btn social-btn--google" onClick={continueWithGoogle} disabled={loading}>
              <Icons.Google /><span>Continue with Google</span>
            </button>
            <div className="login-card__simple-divider"><span>OR USE EMAIL</span></div>
          </>
        )}

        <form className="login-card__email-form" onSubmit={handleSubmit}>
          {mode === "register" && (
            <label className="login-field">
              <span>Username</span>
              <span className="login-field__control"><MaterialSymbol>person</MaterialSymbol><input type="text" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" minLength={3} maxLength={32} placeholder="Choose a username" required /></span>
            </label>
          )}
          {(mode === "signin" || mode === "register" || mode === "forgot") && (
            <label className="login-field">
              <span>Email address</span>
              <span className="login-field__control"><MaterialSymbol>mail</MaterialSymbol><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="name@example.com" required /></span>
            </label>
          )}
          {mode === "password" && (
            <div className="login-card__account-email"><MaterialSymbol>mail</MaterialSymbol><span>{email}</span><button type="button" onClick={() => changeMode("signin")}>Change</button></div>
          )}
          {(mode === "password" || mode === "register" || mode === "reset") && (
            <label className="login-field">
              <span>{mode === "reset" ? "New password" : "Password"}</span>
              <span className="login-field__control"><MaterialSymbol>lock</MaterialSymbol><input type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === "reset" || mode === "register" ? "new-password" : "current-password"} minLength={8} placeholder="At least 8 characters" required /><button className="login-password-toggle" type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Hide password" : "Show password"}><MaterialSymbol>{showPassword ? "visibility_off" : "visibility"}</MaterialSymbol></button></span>
            </label>
          )}
          {(mode === "register" || mode === "reset") && (
            <label className="login-field">
              <span>Confirm password</span>
              <span className="login-field__control"><MaterialSymbol>lock</MaterialSymbol><input type={showPassword ? "text" : "password"} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" minLength={8} placeholder="Enter password again" required /></span>
            </label>
          )}
          {error && <div className="login-card__error" role="alert">{error}</div>}
          {notice && <div className="login-card__notice" role="status">{notice}</div>}
          {mode === "password" && <button type="button" className="login-card__text-action login-card__forgot" onClick={() => changeMode("forgot")}>Forgot password?</button>}
          <button type="submit" className="login-card__submit" disabled={loading}>{loading ? "Please wait…" : submitLabel}<MaterialSymbol>arrow_forward</MaterialSymbol></button>
        </form>

        {(mode === "signin" || mode === "password" || mode === "register") && (
          <p className="login-card__switch-mode">
            {mode === "register" ? "Already have an account?" : "New to FigoAI?"}{" "}
            <button type="button" onClick={() => changeMode(mode === "register" ? "signin" : "register")}>{mode === "register" ? "Sign in" : "Create account"}</button>
          </p>
        )}
        {(mode === "forgot" || mode === "reset") && (
          <p className="login-card__switch-mode"><button type="button" onClick={() => changeMode("signin")}>Back to sign in</button></p>
        )}
        {(mode === "signin" || mode === "register") && (
          <>
            <div className="login-card__simple-divider login-card__guest-divider"><span>OR</span></div>
            <button type="button" className="login-card__guest" onClick={continueAsGuest} disabled={loading}>{loading ? "Starting…" : "Continue as guest"}</button>
            <p className="login-card__guest-note">Guest chats aren’t saved in Recents. Sign in to keep your conversation history.</p>
          </>
        )}
      </div>
    </div>
  );
}
