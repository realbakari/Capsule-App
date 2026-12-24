import { SkillsDirectory } from "./SkillsDirectory";

export function SkillsView() {
  return (
    <section className="panel skills-panel">
      <div className="panel-inner">
        <SkillsDirectory />
      </div>
    </section>
  );
}
