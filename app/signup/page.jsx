"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { HOME, useStore } from "@/lib/store";
import { BrandLogo, Icon } from "@/components/ui";

export default function Signup() {
  const { login } = useStore();
  const router = useRouter();
  const [name, setName] = useState("");
  const [owner, setOwner] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    if (password !== confirmPassword) return setError("Passwords do not match.");
    setError("");
    setBusy(true);
    try {
      const signupResponse = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, owner, username, password }),
      });
      let signupResult;
      try { signupResult = await signupResponse.json(); } catch { throw new Error("The signup service returned an invalid response."); }
      if (!signupResponse.ok) throw new Error(signupResult.error || "Could not create your account.");
      setCreated(true);

      const loginResponse = await fetch("/api/auth/branch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      let loginResult;
      try { loginResult = await loginResponse.json(); } catch { throw new Error("Your account was created, but the sign-in service returned an invalid response. Please sign in from the login page."); }
      if (!loginResponse.ok) throw new Error(`Your account was created, but automatic sign-in failed. ${loginResult.error || "Please sign in from the login page."}`);
      await login(loginResult.account);
      router.replace(HOME[loginResult.account.role]);
    } catch (submitError) {
      setError(submitError.message || "Could not reach the signup service. Check the server and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <section className="hero"><div className="hero-art"><Image src="/images/login-gaming.png" alt="A wireless gaming controller lit in blue and purple" fill priority sizes="(max-width: 960px) 100vw, 55vw" className="hero-photo" /></div>
        <BrandLogo size={64} />
        <h1>Run your gaming zone with confidence.</h1>
        <p>Set up your business and start managing stations, customers and billing.</p>
        <div className="hero-stats"><div><b>14</b><span>days free</span></div><div><b>Basic</b><span>trial plan</span></div><div><b>Fast</b><span>account setup</span></div></div>
      </section>
      <section className="roles">
        <form className="lf" onSubmit={submit} noValidate>
          <h2>{created ? "Account created" : "Create your account"}</h2>
          <p className="muted">{created ? "Your branch account is ready." : "Start your 14-day free trial for your gaming business."}</p>
          {!created && <>
            <label>Business name<input autoComplete="organization" value={name} onChange={(event) => setName(event.target.value)} maxLength={100} required /></label>
            <label>Owner name<input autoComplete="name" value={owner} onChange={(event) => setOwner(event.target.value)} maxLength={100} required /></label>
            <label>Admin username<input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} minLength={3} maxLength={64} pattern="(?=.*[A-Za-z])[A-Za-z0-9][A-Za-z0-9._-]{2,63}" required /></label>
            <label>Password<input type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} maxLength={128} required /></label>
            <label>Confirm password<input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} maxLength={128} required /></label>
          </>}
          {error && <div className="callout warn" role="alert">{error}</div>}
          {!created && <button className="btn primary full lg" disabled={busy || !name.trim() || !owner.trim() || !username.trim() || password.length < 8 || !confirmPassword}><Icon n="login" />{busy ? "Creating account…" : "Create account"}</button>}
          <p className="signup-login">{created ? "Continue to sign in if automatic login did not work." : "Already have an account?"} <Link href="/login">Sign in</Link></p>
        </form>
      </section>
    </div>
  );
}
