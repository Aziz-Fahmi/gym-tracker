import { useState } from "react";
import { Barbell, Cake, IdentificationCard, UserCircle } from "@phosphor-icons/react";
import { updateUser } from "../api";
import { calculateAge } from "../lib/age";
import { ColorField } from "./Login";

// First screen a brand-new account sees inside the app — signup itself
// (Login.tsx) only creates the login (email/password/invite); this is where
// the actual profile (username/name/birthday) gets filled in, so the signup
// form stays short and this one thing isn't skippable. No separate age field
// — age is always derived live from birthday (see lib/age.ts), so it never
// goes stale the way a manually-typed number would the moment a year passes.
export default function Onboarding({ onDone }: { onDone: () => void }) {
  const [handle, setHandle] = useState("");
  const [name, setName] = useState("");
  const [birthday, setBirthday] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const canSubmit = !!handle.trim() && !!name.trim() && !!birthday;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setLoading(true);
    setError(null);
    try {
      // Still writes `age` alongside `birthday` at save time — every display
      // surface that reads `user.age` keeps working without needing its own
      // birthday-aware recompute, it just won't silently drift until the
      // next time this profile is edited (UserCard/AccountSettings recompute
      // live from birthday regardless, so those two always show the real
      // current age even between edits).
      await updateUser({ handle: handle.trim().toLowerCase(), name: name.trim(), age: calculateAge(birthday), birthday });
      onDone();
    } catch (err) {
      setError((err as Error).message || "Couldn't save your profile");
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
      </div>

      <div className="relative z-10 flex flex-col gap-5">
        <div
          className="w-16 h-16 rounded-[20px] flex items-center justify-center animate-gt-pop"
          style={{ background: "var(--color-surface)" }}
        >
          <Barbell size={34} weight="bold" color="var(--color-accent)" />
        </div>
        <div className="flex flex-col gap-1.5 animate-gt-rise">
          <div className="text-4xl font-semibold leading-[1.05]" style={{ fontFamily: "var(--font-display)" }}>
            Set up your profile
          </div>
          <div className="text-[15px]" style={{ color: "var(--color-neutral-400)" }}>
            One last step before you're in. This is how others will see you.
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <ColorField
            icon={<UserCircle size={16} weight="bold" />}
            label="Name"
            color="#34d399"
            delay={40}
            type="text"
            autoFocus
            placeholder="Your full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <ColorField
            icon={<IdentificationCard size={16} weight="bold" />}
            label="Username"
            color="#a78bfa"
            delay={70}
            type="text"
            placeholder="Choose a username"
            value={handle}
            onChange={(e) => setHandle(e.target.value.toLowerCase())}
          />
          <ColorField
            icon={<Cake size={16} weight="bold" />}
            label="Birthday"
            color="#60a5fa"
            delay={100}
            type="date"
            value={birthday}
            onChange={(e) => setBirthday(e.target.value)}
          />

          {error && (
            <div
              className="text-[13px] px-3.5 py-2.5 rounded-xl animate-gt-rise"
              style={{ color: "var(--danger)", background: "color-mix(in oklab, var(--danger) 12%, transparent)" }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !canSubmit}
            className="btn-primary w-full h-14 text-base mt-1 animate-gt-rise"
            style={{ animationDelay: "160ms" }}
          >
            {loading ? "Please wait…" : "Continue"}
          </button>
        </form>
      </div>
    </div>
  );
}
