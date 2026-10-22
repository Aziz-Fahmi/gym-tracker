import { Link } from "react-router-dom";
import { GearSix } from "@phosphor-icons/react";

export function SettingsButton() {
  return (
    <Link
      to="/settings"
      aria-label="Settings"
      className="w-11 h-11 flex items-center justify-center rounded-full shrink-0"
      style={{ background: "var(--color-surface)", color: "var(--color-text)" }}
    >
      <GearSix size={20} />
    </Link>
  );
}
