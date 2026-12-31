import { readMockup } from "@capsule/shared";
import { ChartBlock } from "./ChartBlock";
import { CodeBlock } from "./CodeBlock";
import { fenceFile } from "./fence-file";
import { MathTex } from "./MathTex";
import { MermaidBlock } from "./MermaidBlock";
import { MockupBlock } from "./MockupBlock";
import { OptionsBlock } from "./OptionsBlock";

/** A fence whose language has a richer view: charts, diagrams, mockups and formulas draw once the fence is closed, options as they are written. */
export function FencedCode({ code, language, info, closed, onTypeCommand, onChoose }: { code: string; language?: string; info?: string; closed: boolean; onTypeCommand?: (command: string) => void; onChoose?: (name: string) => void }) {
  const kind = language?.toLowerCase();
  if (kind === "mermaid") return <MermaidBlock code={code} closed={closed} />;
  if (kind === "chart") return <ChartBlock code={code} closed={closed} />;
  if (kind === "options") return <OptionsBlock code={code} closed={closed} onChoose={onChoose} />;
  const mockup = closed && code.trim() ? readMockup(info) : undefined;
  if (mockup) return <MockupBlock html={code} height={mockup.height} title={mockup.title} />;
  if (kind === "math" && closed && code.trim()) return <MathTex tex={code.trim()} display />;
  const named = fenceFile(info);
  // What is in a file is not a command to type.
  if (named) return <CodeBlock code={code} language={named.language} file={named.file} info={info?.trim()} closed={closed} />;
  return <CodeBlock code={code} language={language} closed={closed} onTypeCommand={onTypeCommand} />;
}
