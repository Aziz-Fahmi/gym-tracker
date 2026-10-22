// Selectable avatar frames — ornate rings/ornaments that wrap AROUND the
// user's circular avatar (the way a game rank border sits around a profile
// icon), rather than a full-bleed background behind the card. Hand-drawn as
// inline SVG since there's no image-generation tool in this environment.
//
// Color: frames don't hardcode a color — every fill references a
// `--frame-*` custom property that `CardBackgroundArt` sets from the user's
// chosen card color (cardColors.tsx), falling back to the app's own neon if
// no card color is picked. That's what makes the border "adapt" to whichever
// color is selected instead of always being green.
//
// Geometry: the avatar sits in a circle of radius AVATAR_R inside each
// frame's viewBox; every frame's ring sits at RING_R, a deliberate margin
// outside AVATAR_R, so the ring/spikes/horns never paint over the photo
// itself — see CardBackgroundArt's FRAME_SCALE for how that maps to real px.
import type { CSSProperties, ReactElement, SVGProps } from "react";
import { getCardColor } from "./cardColors";

const NEON = "var(--frame-accent, var(--neon))";
const NEON_LIGHT = "var(--frame-light, var(--color-accent-200))";
const NEON_DIM = "var(--frame-dim, var(--color-accent-700))";
const NEON_DARK = "var(--frame-dark, var(--color-accent-900))";
const EYE = "var(--danger)";

// How much bigger the frame's wrapper box is than the avatar itself —
// mirrored by the viewBox/AVATAR_R math below so the two stay in sync.
const FRAME_SCALE = 1.6;
const VB_MARGIN = 30; // viewBox pixels of margin added on each side beyond the 0..100 core
const VB = 100 + VB_MARGIN * 2;
const AVATAR_R = VB / (2 * FRAME_SCALE); // = 50 — radius (viewBox units) the avatar circle occupies
const RING_R = AVATAR_R + 5; // = 55 — ring sits just outside the avatar, never overlapping it

function FrameSvg(props: SVGProps<SVGSVGElement>) {
  return <svg viewBox={`${-VB_MARGIN} ${-VB_MARGIN} ${VB} ${VB}`} xmlns="http://www.w3.org/2000/svg" {...props} />;
}

function Ring({ color = NEON, dimColor = NEON_DIM }: { color?: string; dimColor?: string }) {
  return (
    <>
      <circle cx={50} cy={50} r={RING_R} fill="none" stroke={color} strokeWidth={2.5} />
      <circle cx={50} cy={50} r={RING_R - 4.5} fill="none" stroke={dimColor} strokeWidth={1} opacity={0.75} />
    </>
  );
}

// Outward-pointing triangular spike, tip away from the ring, rotated into place.
function Spike({ angle, len = 20, width = 10, color = NEON, r = RING_R }: { angle: number; len?: number; width?: number; color?: string; r?: number }) {
  return (
    <g transform={`rotate(${angle} 50 50)`}>
      <path d={`M${50 - width / 2} ${50 - r + 2} L50 ${50 - r - len} L${50 + width / 2} ${50 - r + 2} Z`} fill={color} />
    </g>
  );
}

// A small gem/eye sitting just outside the ring (top by default).
function Gem({ cx = 50, cy = 50 - RING_R - 4, r = 4, color = EYE }: { cx?: number; cy?: number; r?: number; color?: string }) {
  return <circle cx={cx} cy={cy} r={r} fill={color} />;
}

function Dragon(props: SVGProps<SVGSVGElement>) {
  return (
    <FrameSvg {...props}>
      <Ring />
      {[-48, -26, -8, 8, 26, 48].map((a, i) => (
        <Spike key={a} angle={a} len={i % 2 === 0 ? 26 : 16} width={9} color={i % 2 === 0 ? NEON : NEON_LIGHT} />
      ))}
      <Gem />
    </FrameSvg>
  );
}

function Thunder(props: SVGProps<SVGSVGElement>) {
  return (
    <FrameSvg {...props}>
      <Ring />
      <g transform="translate(50 50) scale(1.55) translate(-50 -50)">
        <path d="M8 36 L24 36 L14 54 L28 54 L2 80 L14 58 L0 58 Z" fill={NEON} />
        <path d="M92 36 L76 36 L86 54 L72 54 L98 80 L86 58 L100 58 Z" fill={NEON} />
      </g>
      <Gem r={3.6} color={NEON_LIGHT} />
    </FrameSvg>
  );
}

// Twin serpents coiled around the ring, bodies built from shrinking
// rotated beads (so every piece stays a fixed, predictable distance from
// center — unlike freehand bezier coils, this can't drift outside the
// viewBox) climbing from the bottom up to a fanged head flanking the top.
const SERPENT_ANGLES = [175, 158, 140, 120, 100, 80, 62];

function SerpentArm({ mirror = 1 }: { mirror?: number }) {
  return (
    <>
      {SERPENT_ANGLES.map((a, i) => {
        const angle = a * mirror;
        const rad = RING_R + 3 + (i % 2 === 0 ? 2 : -1.5);
        const segR = 7.5 - i * 0.75;
        return (
          <g key={angle} transform={`rotate(${angle} 50 50)`}>
            <circle cx={50} cy={50 - rad} r={segR} fill={i % 2 === 0 ? NEON : NEON_DIM} />
          </g>
        );
      })}
      <g transform={`rotate(${48 * mirror} 50 50)`}>
        <path d={`M${44} ${50 - RING_R - 2} L50 ${50 - RING_R - 16} L${58} ${50 - RING_R - 3} Z`} fill={NEON} />
        <circle cx={50} cy={50 - RING_R - 8} r={2.2} fill={EYE} />
      </g>
    </>
  );
}

function Viper(props: SVGProps<SVGSVGElement>) {
  return (
    <FrameSvg {...props}>
      <Ring />
      <SerpentArm mirror={1} />
      <SerpentArm mirror={-1} />
    </FrameSvg>
  );
}

function Phantom(props: SVGProps<SVGSVGElement>) {
  return (
    <FrameSvg {...props}>
      <Ring />
      {[-78, -60, -42, -24].map((a, i) => (
        <Spike key={`l${a}`} angle={a} len={26 - i * 4} width={11} color={i % 2 ? NEON_LIGHT : NEON} />
      ))}
      {[78, 60, 42, 24].map((a, i) => (
        <Spike key={`r${a}`} angle={a} len={26 - i * 4} width={11} color={i % 2 ? NEON_LIGHT : NEON} />
      ))}
    </FrameSvg>
  );
}

function Oak(props: SVGProps<SVGSVGElement>) {
  const leafAngles = [105, 125, 145, 165, 195, 215, 235, 255];
  return (
    <FrameSvg {...props}>
      <Ring />
      {leafAngles.map((a, i) => (
        <g key={a} transform={`rotate(${a} 50 50)`}>
          <ellipse cx={50} cy={50 - RING_R - 7} rx={5.5} ry={10} fill={i % 3 === 0 ? NEON_LIGHT : NEON} transform={`rotate(90 50 ${50 - RING_R - 7})`} />
        </g>
      ))}
    </FrameSvg>
  );
}

function Frost(props: SVGProps<SVGSVGElement>) {
  return (
    <FrameSvg {...props}>
      <Ring color={NEON_LIGHT} />
      {[-60, -40, -20, 0, 20, 40, 60].map((a, i) => (
        <Spike key={a} angle={a} len={i % 2 === 0 ? 22 : 12} width={6} color={NEON_LIGHT} />
      ))}
      <Gem r={3} color={NEON} />
    </FrameSvg>
  );
}

function Reaper(props: SVGProps<SVGSVGElement>) {
  // Scaled up just enough to clear the avatar (per the shared RING_R
  // geometry) without pushing the horns' control points past the viewBox
  // edge — at 1.55x they were clipped off to the sides; 1.2x keeps the
  // whole curl on-screen (checked against the path's actual bounding box,
  // not just its endpoints, since the bezier control points swing wider
  // than the curve's start/end).
  return (
    <FrameSvg {...props}>
      <Ring />
      <g transform="translate(50 50) scale(1.2) translate(-50 -50)">
        <path d="M14 70c-16-2-26-18-20-34 4-10 14-16 24-15-10 6-14 16-10 26 3 9 12 14 21 13z" fill={NEON_DIM} stroke={NEON} strokeWidth={1.5} />
        <path d="M86 70c16-2 26-18 20-34-4-10-14-16-24-15 10 6 14 16 10 26-3 9-12 14-21 13z" fill={NEON_DIM} stroke={NEON} strokeWidth={1.5} />
      </g>
      <Gem r={3.4} />
    </FrameSvg>
  );
}

function Hydra(props: SVGProps<SVGSVGElement>) {
  return (
    <FrameSvg {...props}>
      <Ring />
      {[-90, 30, 150].map((a) => (
        <g key={a} transform={`rotate(${a} 50 50)`}>
          <path d={`M43 ${50 - RING_R - 2} L50 ${50 - RING_R - 20} L57 ${50 - RING_R - 2} Z`} fill={NEON} />
          <circle cx={50} cy={50 - RING_R - 9} r={2} fill={EYE} />
        </g>
      ))}
    </FrameSvg>
  );
}

function Titan(props: SVGProps<SVGSVGElement>) {
  const teeth = Array.from({ length: 12 }, (_, i) => i * 30);
  return (
    <FrameSvg {...props}>
      <Ring color={NEON_DIM} dimColor={NEON_DARK} />
      {teeth.map((a) => (
        <g key={a} transform={`rotate(${a} 50 50)`}>
          <rect x={46.5} y={50 - RING_R - 7} width={7} height={9} fill={NEON} />
        </g>
      ))}
      <circle cx={50} cy={50} r={RING_R + 1} fill="none" stroke={NEON} strokeWidth={1} opacity={0.5} />
    </FrameSvg>
  );
}

function Wraith(props: SVGProps<SVGSVGElement>) {
  return (
    <FrameSvg {...props}>
      <Ring color={NEON_DIM} />
      {[150, 165, 180, 195, 210].map((a, i) => (
        <Spike key={a} angle={a} len={i % 2 === 0 ? 24 : 14} width={11} color={NEON_DARK} />
      ))}
      <Gem r={3} color={NEON_LIGHT} />
    </FrameSvg>
  );
}

export interface AvatarFrameDef {
  id: string;
  name: string;
  Art: (props: SVGProps<SVGSVGElement>) => ReactElement;
}

export const CARD_BACKGROUNDS: AvatarFrameDef[] = [
  { id: "dragon", name: "Ryujin", Art: Dragon },
  { id: "thunder", name: "Raikou", Art: Thunder },
  { id: "viper", name: "Jormun", Art: Viper },
  { id: "phantom", name: "Ashara", Art: Phantom },
  { id: "oak", name: "Sylvan", Art: Oak },
  { id: "frost", name: "Glacius", Art: Frost },
  { id: "reaper", name: "Baphos", Art: Reaper },
  { id: "hydra", name: "Triskel", Art: Hydra },
  { id: "titan", name: "Colossus", Art: Titan },
  { id: "wraith", name: "Morveth", Art: Wraith },
];

export function getCardBackground(id: string | null | undefined): AvatarFrameDef | undefined {
  return CARD_BACKGROUNDS.find((b) => b.id === id);
}

// Wraps a circular avatar with the chosen frame's ornamental ring, tinted to
// the chosen card color (or the app's default neon if none/color is "neon").
// Renders just the avatar (no ring) when no frame is picked. The frame SVG's
// wrapper is FRAME_SCALE times the avatar size and centered over it so
// spikes/horns/wings extend past the avatar without ever painting on top of
// it — see the geometry comment at the top of this file.
export function CardBackgroundArt({ id, cardColor, size, children }: { id: string | null | undefined; cardColor?: string | null; size: number; children: ReactElement }) {
  const def = getCardBackground(id);
  const frameSize = Math.round(size * FRAME_SCALE);
  const accent = getCardColor(cardColor).accent;
  return (
    <div className="relative shrink-0 flex items-center justify-center" style={{ width: frameSize, height: frameSize }}>
      <div className="absolute rounded-full overflow-hidden" style={{ width: size, height: size }}>
        {children}
      </div>
      {def && (
        <def.Art
          className="absolute inset-0 pointer-events-none"
          width="100%"
          height="100%"
          style={
            {
              "--frame-accent": accent,
              "--frame-light": `color-mix(in oklab, ${accent} 65%, white)`,
              "--frame-dim": `color-mix(in oklab, ${accent} 65%, black)`,
              "--frame-dark": `color-mix(in oklab, ${accent} 35%, black)`,
            } as CSSProperties
          }
        />
      )}
    </div>
  );
}
