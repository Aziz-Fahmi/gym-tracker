import { useState } from "react";
import type { ReactNode } from "react";
import { At, Barbell, CaretLeft, Lock, Ticket } from "@phosphor-icons/react";
import { login, signup, type AuthUser } from "../api";

// Colored, floating-label field used only on this screen — login/signup is
// the one place in the app where "more colors" (per user feedback) actually
// helps: each field gets its own accent so the form reads as inviting rather
// than a wall of identical gray pills, while every other screen stays on the
// single neon accent theme.
export function ColorField({
  icon,
  label,
  color,
  delay,
  hint,
  ...props
}: {
  icon: ReactNode;
  label: string;
  color: string;
  delay: number;
  // Short rule/format reminder shown under the field (e.g. password
  // requirements) — always visible, not just on focus, so it reads as
  // guidance up front rather than an error waiting to happen.
  hint?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  const [focused, setFocused] = useState(false);
  const active = focused || !!props.value;
  return (
    <div className="flex flex-col gap-1.5 animate-gt-rise" style={{ animationDelay: `${delay}ms` }}>
      <label
        className="text-[12px] font-semibold pl-1 transition-colors"
        style={{ color: active ? color : "var(--color-neutral-500)" }}
      >
        {label}
      </label>
      <div
        className="flex items-center gap-2.5 h-14 px-4 rounded-2xl transition-all"
        style={{
          border: `1.5px solid ${active ? color : "var(--color-neutral-800)"}`,
          background: "var(--color-neutral-900)",
          boxShadow: active ? `0 0 0 4px color-mix(in oklab, ${color} 18%, transparent)` : "none",
        }}
      >
        <span
          className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-colors"
          style={{ background: `color-mix(in oklab, ${color} ${active ? 24 : 14}%, transparent)`, color }}
        >
          {icon}
        </span>
        <input
          {...props}
          onFocus={(e) => {
            setFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            props.onBlur?.(e);
          }}
          className="flex-1 min-w-0 bg-transparent outline-none text-base"
          // The app-wide `input:focus-visible` rule (index.css) draws its own
          // neon outline on every input — stacked on top of this field's own
          // colored border/glow it read as a stray yellow ring. An inline
          // style always wins over a stylesheet rule (short of `!important`),
          // so this is the one reliable way to opt this field out of it.
          style={{ color: "var(--color-text)", outline: "none" }}
        />
      </div>
      {hint && (
        <span className="text-[11px] pl-1" style={{ color: "var(--color-neutral-500)" }}>
          {hint}
        </span>
      )}
    </div>
  );
}

// An invite link looks like `<origin>/#/?code=ABC123` — read directly off
// `location.hash` rather than react-router's `useSearchParams`, since this
// component renders outside any matched `<Route>` (App.tsx shows it whenever
// auth state is "unauthed", regardless of path) so there's no guarantee a
// route-scoped hook sees it the same way.
function inviteCodeFromUrl(): string {
  const query = window.location.hash.split("?")[1];
  return query ? new URLSearchParams(query).get("code") ?? "" : "";
}

export default function Login({ onSuccess }: { onSuccess: (user: AuthUser) => void }) {
  const [mode, setMode] = useState<"login" | "signup">(() => (inviteCodeFromUrl() ? "signup" : "login"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState(inviteCodeFromUrl);
  const [error, setError] = useState<string | null>(null);
  // Set only for the signup "email already exists" case — renders a "Log in
  // instead" button below the error rather than just dead-ending the user
  // on a form they can't submit (there's no self-service password reset;
  // see auth.ts's signup handler).
  const [emailExists, setEmailExists] = useState(false);
  const [loading, setLoading] = useState(false);

  const canSubmit = mode === "login" ? !!email && !!password : !!email && password.length >= 8 && !!inviteCode;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setLoading(true);
    setError(null);
    setEmailExists(false);
    try {
      // Signup only creates the login itself (email/password/invite) — the
      // username/name/age/birthday profile step happens on the dedicated
      // Onboarding screen right after, as the first thing a new account
      // sees inside the app, not crammed onto this form.
      const res = mode === "login" ? await login(email, password) : await signup({ email, password, inviteCode });
      onSuccess(res.user);
    } catch (err) {
      const message = (err as Error).message || (mode === "login" ? "Wrong email or password" : "Couldn't create account");
      setError(message);
      setEmailExists(mode === "signup" && message.includes("already exists"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="min-h-[100dvh] relative flex flex-col gap-5 p-6 pt-10 pb-10 max-w-lg mx-auto overflow-y-auto"
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <div className="absolute inset-0 overflow-hidden pointer-events-none" style={{ zIndex: 0 }}>
        <div
          className="animate-gt-blob absolute w-72 h-72 rounded-full"
          style={{ top: "-60px", left: "-60px", background: "#22d3ee", opacity: 0.22, filter: "blur(60px)" }}
        />
        <div
          className="animate-gt-blob absolute w-72 h-72 rounded-full"
          style={{ bottom: "-80px", right: "-40px", background: "#f472b6", opacity: 0.2, filter: "blur(60px)", animationDelay: "-5s" }}
        />
        <div
          className="animate-gt-blob absolute w-56 h-56 rounded-full"
          style={{ top: "30%", right: "10%", background: "var(--neon)", opacity: 0.16, filter: "blur(60px)", animationDelay: "-9s" }}
        />
      </div>

      <div className="relative z-10 flex flex-col gap-5">
        <div className="flex items-center gap-3">
          {mode === "signup" && (
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
                setEmailExists(false);
              }}
              aria-label="Back to log in"
              className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 animate-gt-pop"
              style={{ background: "var(--color-surface)", color: "var(--color-text)" }}
            >
              <CaretLeft size={18} weight="bold" />
            </button>
          )}
          <div
            className="w-16 h-16 rounded-[20px] flex items-center justify-center animate-gt-pop"
            style={{ background: "var(--color-surface)" }}
          >
            <Barbell size={34} weight="bold" color="var(--color-accent)" />
          </div>
        </div>
        <div className="flex flex-col gap-1.5 animate-gt-rise">
          <div className="text-4xl font-semibold leading-[1.05]" style={{ fontFamily: "var(--font-display)" }}>
            Gym Tracker
          </div>
          <div className="text-[15px]" style={{ color: "var(--color-neutral-400)" }}>
            {mode === "login"
              ? "Welcome back! Log in to keep your streak going."
              : "You've got an invite 🎉 Let's set up your account."}
          </div>
        </div>

        <form key={mode} onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <ColorField
            icon={<At size={16} weight="bold" />}
            label="Email"
            color="#22d3ee"
            delay={40}
            type="email"
            autoFocus
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <ColorField
            icon={<Lock size={16} weight="bold" />}
            label="Password"
            color="#f472b6"
            delay={140}
            type="password"
            placeholder="••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            hint={mode === "signup" ? "At least 8 characters" : undefined}
          />
          {mode === "signup" && (
            <ColorField
              icon={<Ticket size={16} weight="bold" />}
              label="Invite code"
              color="#fbbf24"
              delay={190}
              type="text"
              placeholder="Paste the code you were sent"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              maxLength={40}
            />
          )}

          {error && (
            <div
              className="flex flex-col gap-2 text-[13px] px-3.5 py-2.5 rounded-xl animate-gt-rise"
              style={{ color: "var(--danger)", background: "color-mix(in oklab, var(--danger) 12%, transparent)" }}
            >
              <span>{error}</span>
              {emailExists && (
                <button
                  type="button"
                  onClick={() => {
                    setMode("login");
                    setPassword("");
                    setError(null);
                    setEmailExists(false);
                  }}
                  className="self-start font-semibold underline"
                  style={{ color: "var(--danger)" }}
                >
                  Log in instead
                </button>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !canSubmit}
            className="btn-primary w-full h-14 text-base mt-1 animate-gt-rise"
            style={{ animationDelay: "240ms" }}
          >
            {loading ? "Please wait…" : mode === "login" ? "Log in" : "Create account"}
          </button>
          {mode === "login" ? (
            <button
              type="button"
              onClick={() => {
                setMode("signup");
                setError(null);
                setEmailExists(false);
              }}
              className="h-14 rounded-2xl text-base font-semibold animate-gt-rise"
              style={{
                animationDelay: "280ms",
                border: "1.5px solid var(--color-accent)",
                color: "var(--color-accent)",
                background: "color-mix(in oklab, var(--neon) 10%, transparent)",
              }}
            >
              Have an invite code? Create an account
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
                setEmailExists(false);
              }}
              className="text-sm text-center py-2 animate-gt-rise"
              style={{ color: "var(--color-neutral-400)", animationDelay: "280ms" }}
            >
              Already have an account? Log in
            </button>
          )}
        </form>
      </div>
    </div>
  );
}
