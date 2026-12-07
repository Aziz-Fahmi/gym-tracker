import { BackButton } from "../components/BackButton";
import { useT } from "../i18n/I18nContext";

export default function ReadMeSettings() {
  const { t } = useT();
  // Reads whatever address this page itself was actually loaded from, rather
  // than a hardcoded address — true for the laptop's Tailscale hostname, the
  // Cloudflare tunnel domain, or localhost alike, and never goes stale if
  // either changes.
  const appOrigin = window.location.origin;
  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("settings.readme")}
        </div>
      </div>

      <div className="rounded-[20px] p-4 flex flex-col gap-4 text-sm leading-relaxed" style={{ background: "var(--color-surface)", color: "var(--color-neutral-300)" }}>
        <p className="m-0">
          This app runs from one laptop, there's no cloud server. Use the bottom nav to see your feed of
          completed workouts (<span style={{ color: "var(--color-text)" }}>Home</span>), start a routine, build
          a custom one, or browse/manage your exercise library and activities
          (<span style={{ color: "var(--color-text)" }}>Workout</span>), and check your history, bodyweight, and
          stats (<span style={{ color: "var(--color-text)" }}>Profile</span>). Opening a workout from Home's feed
          is read-only. Editing only happens from Profile's "Previous workouts" list. The gear icon on the
          Profile page opens Settings.
        </p>

        <div>
          <h2 className="text-xs uppercase tracking-wide mb-1" style={{ color: "var(--color-neutral-500)" }}>
            Accounts & invites
          </h2>
          <p className="m-0" style={{ color: "var(--color-neutral-400)" }}>
            Every person has their own real account (email + password), not a shared household password. Signup is invite-only: an admin mints a
            code from <span style={{ color: "var(--color-text)" }}>Settings → Account → Invites</span>, and whoever signs up with it gets their own
            profile, workouts and follow relationships. Accounts can be <span style={{ color: "var(--color-text)" }}>public</span> (anyone can view
            your profile and workouts) or <span style={{ color: "var(--color-text)" }}>private</span> (only approved followers can). Admins get an
            extra <span style={{ color: "var(--color-text)" }}>Users</span> section in Account Settings listing every account on the app, with a
            tap-through detail page and the ability to grant or revoke admin access.
          </p>
        </div>

        <div>
          <h2 className="text-xs uppercase tracking-wide mb-1" style={{ color: "var(--color-neutral-500)" }}>
            Using it from your phone
          </h2>
          <ol className="list-decimal list-inside flex flex-col gap-1" style={{ color: "var(--color-neutral-400)" }}>
            <li>The laptop that runs the app needs to be on, awake, and have the app running (see below).</li>
            <li>
              <span style={{ color: "var(--color-text)" }}>Tailscale must be open on both the laptop and the phone</span>. It's what lets your
              phone reach the laptop from anywhere, not just the same Wi-Fi. If either side has it closed or signed out, the phone can't connect.
            </li>
            <li>
              On your phone's browser, go to{" "}
              <code style={{ color: "var(--color-text)" }}>{appOrigin}/</code>, use this exact HTTPS address, not a
              plain <code style={{ color: "var(--color-text)" }}>http://100.x.x.x</code> one, or the "install app" option below won't be offered.
            </li>
            <li>
              To start everything in one go on the laptop, double-click <span style={{ color: "var(--color-text)" }}>Gym Tracker.exe</span> in
              the project folder. It starts Tailscale and the app completely in the background (no console windows left open to close
              afterwards), production-built, not a dev server.
            </li>
          </ol>
        </div>

        <div>
          <h2 className="text-xs uppercase tracking-wide mb-1" style={{ color: "var(--color-neutral-500)" }}>
            Installing it as an app + live workout notifications
          </h2>
          <p className="m-0" style={{ color: "var(--color-neutral-400)" }}>
            Open the HTTPS link above, then use your browser's menu → <span style={{ color: "var(--color-text)" }}>Add to Home screen</span> (or
            the install icon in the address bar) to install it like a real app instead of a bookmark. Once installed, starting a workout or
            activity shows a live notification in your phone's notification shade: exercise name, current set/weight/reps, a{" "}
            <span style={{ color: "var(--color-text)" }}>Complete set</span> button (marks it done and starts the rest timer) and a{" "}
            <span style={{ color: "var(--color-text)" }}>Skip</span> button (moves to the next exercise). This only works reliably on
            Android/Chrome. iOS Safari doesn't support actionable notifications from installed web apps.
          </p>
        </div>

        <div>
          <h2 className="text-xs uppercase tracking-wide mb-1" style={{ color: "var(--color-neutral-500)" }}>
            Starting and stopping it from your phone (remote control)
          </h2>
          <p className="mb-2" style={{ color: "var(--color-neutral-400)" }}>
            A small remote-control page runs on the laptop separately from the app itself, so your phone has something to talk to even when the
            app itself is stopped. That's what makes it possible to start the app remotely, not just stop it.
          </p>
          <ol className="list-decimal list-inside flex flex-col gap-1" style={{ color: "var(--color-neutral-400)" }}>
            <li>It starts automatically in the background whenever you're logged into the laptop. Nothing to open by hand, and it survives the app itself being stopped or restarted.</li>
            <li>
              On your phone, go to the same Tailscale address as the app but on port <code style={{ color: "var(--color-text)" }}>4999</code>,
              e.g. <code style={{ color: "var(--color-text)" }}>http://100.x.x.x:4999/</code>, worth bookmarking separately from the main app
              link.
            </li>
            <li>
              That page shows whether the app is currently running, with a <span style={{ color: "var(--color-text)" }}>Start</span> button
              (rebuilds and brings the app up fully hidden, give it 5-10 seconds, then open the main app link), a{" "}
              <span style={{ color: "var(--color-text)" }}>Restart</span> button (same, but stops first, use this after any code change so it
              picks up the latest version), and a <span style={{ color: "var(--color-text)" }}>Stop</span> button (shuts it down, handy when
              you're heading out and want to make sure nothing's left running).
            </li>
            <li>Stopping the app this way doesn't affect Tailscale or the remote-control page itself, only the app. You can always Start it again the same way.</li>
          </ol>
        </div>
      </div>
    </div>
  );
}
