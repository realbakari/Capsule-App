import { InboxIcon } from "./icons";

// Keep the same name-to-colour mapping as the phone's ProjectIcon.
// Using the name keeps the mark stable across computers and restarts.
const colors = ["#3182ec", "#159aa5", "#ef8519", "#35a853", "#ed4571", "#555ab7"];

export function ProjectMark({ name, image }: { name: string; image?: string | null }) {
  if (name === "Inbox") return <InboxIcon size={17} />;
  if (image) return <img src={image} alt="" />;
  const bytes = new TextEncoder().encode(name.toLowerCase());
  const hash = bytes.reduce((value, byte) => (Math.imul(value, 31) + byte) >>> 0, 0);
  const initial = Array.from(name.trim().replace(/^[-_.]+/, ""))[0]?.toUpperCase() ?? "?";
  return <span className="project-initial" aria-hidden="true" style={{ backgroundColor: colors[hash % colors.length] + "32" }}>
    {initial}
  </span>;
}
