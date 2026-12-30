import { useId, useState } from "react";
import type { Skill } from "@capsule/shared";
import { CapsuleSkillMark } from "./CapsuleSkillMark";
import { SkillGlyph } from "./SkillGallery";

// A few plugins publish web-only branding. Keep the picker usable offline
// without requesting third-party URLs whenever a workspace opens.
function OfflineMark({ name }: { name: string }) {
  const id = useId();
  switch (name) {
    case "Chrome DevTools": return <svg viewBox="0 0 40 40">
      <path fill="#e94235" d="M2.68 10A20 20 0 0 1 37.32 10H20L11.34 25Z"/>
      <path fill="#fbbc05" d="M37.32 10A20 20 0 0 1 20 40L28.66 25 20 10Z"/>
      <path fill="#229745" d="M20 40A20 20 0 0 1 2.68 10L11.34 25H28.66Z"/>
      <circle cx="20" cy="20" r="9" fill="#1a73e8" stroke="white" strokeWidth="2"/>
    </svg>;
    case "Firebase": return <svg viewBox="0 0 40 40">
      <path fill="#ff9100" d="M8 16C2 31 17 44 30 35L23 14Z"/>
      <path fill="#dd2c00" d="M21 1C18 6 13 9 14 17L22 31Q25 35 30 35C41 26 34 15 21 1Z"/>
      <path fill="#ffc400" d="M8 16Q23 16 21 34C12 34 4 26 8 16"/>
    </svg>;
    case "Google Antigravity SDK": return <svg viewBox="0 0 40 40">
      <linearGradient id={id} x2="0" y2="1"><stop stopColor="#ff6536"/><stop offset=".26" stopColor="#4cd58a"/><stop offset=".65" stopColor="#318aff"/></linearGradient>
      <path fill={`url(#${id})`} d="M2 34C13 26 10 3 20 3S27 26 38 34C39 38 35 37 32 34C27 30 25 21 20 21S13 30 8 34C5 37 1 38 2 34"/>
    </svg>;
    case "Science Overview": return <svg viewBox="0 0 40 40">
      <rect x="2" y="2" width="36" height="36" rx="9" fill="#0b6453"/>
      <path d="M15 9H25M17 9V18L10 29Q9 31 12 31H28Q31 31 30 29L23 18V9M14 23H26" stroke="#adfae2" strokeWidth="2.4" strokeLinecap="round" fill="none"/>
    </svg>;
    default: return <span className="skill-initial">{name.slice(0, 1).toUpperCase()}</span>;
  }
}

export function SkillMark({ skill }: { skill: Pick<Skill, "name" | "provider"> & { source?: string } }) {
  const [failed, setFailed] = useState<string>();
  const provider = skill.provider;
  if (skill.source === "Capsule") return <CapsuleSkillMark name={skill.name} />;
  if (!provider) return <SkillGlyph name={skill.name} />;
  const src = provider.logo;
  return <span className="skill-glyph skill-logo" aria-hidden="true">
    {src && src !== failed && /^data:image\/(?:png|svg\+xml);base64,/.test(src)
      ? <img src={src} alt="" loading="lazy" onError={() => setFailed(src)} />
      : <OfflineMark name={provider.name} />}
  </span>;
}
