import { readRequestQuestions, type AgentQuestion, type AgentQuestionAnswers } from "@capsule/shared";

interface MuseAnswer { questionId: string; selectedLabel?: string; selectedLabels?: string[]; freeText?: string; note?: string }

const MAX_TYPED = 500;
const record = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

/** Muse's questions as a card, and a card's answers as Muse takes them. Nothing when any question cannot be shown whole. */
export function readMuseQuestions(value: unknown): { questions: AgentQuestion[]; reply(answers: AgentQuestionAnswers): { answers: MuseAnswer[]; shortened: boolean } } | undefined {
  const raw = Array.isArray(value) ? value.map(record) : [];
  const questions = readRequestQuestions({ questions: raw });
  if (!raw.length || questions.length !== raw.length) return undefined;
  const shown: Array<{ question: AgentQuestion; labels: Map<string, string> }> = [];
  for (const [index, question] of questions.entries()) {
    const { id, options, selection } = raw[index]!;
    const { mode, minSelections: least, maxSelections: most } = record(selection);
    const offered = Array.isArray(options) ? options.map((option) => record(option).label) : [];
    if (question.id !== id || (mode !== "single" && mode !== "multiple") || question.options.length !== offered.length) return undefined;
    const labels = new Map(question.options.map((option, at) => [option.label, offered[at] as string]));
    if (labels.size !== offered.length) return undefined;
    const bounds = mode === "multiple" ? [typeof least === "number" && least > 1 ? `at least ${least}` : "", typeof most === "number" && most < offered.length ? `at most ${most}` : ""].filter(Boolean).join(" and ") : "";
    shown.push({ labels, question: { ...question, ...(bounds ? { question: `${question.question}\nChoose ${bounds}.` } : {}), multiSelect: mode === "multiple", allowOther: true } });
  }
  return { questions: shown.map((item) => item.question), reply: (answers) => {
    let shortened = false;
    return { answers: shown.map(({ question, labels }) => {
      const given = answers[question.id] ?? [];
      const chosen = given.flatMap((answer) => labels.get(answer) ?? []);
      const typed = given.filter((answer) => !labels.has(answer)).join("\n");
      if (typed.length > MAX_TYPED) shortened = true;
      const words = typed.slice(0, MAX_TYPED);
      return { questionId: question.id, ...(chosen.length ? question.multiSelect ? { selectedLabels: chosen } : { selectedLabel: chosen[0]! } : {}),
        ...(words ? chosen.length ? { note: words } : { freeText: words } : {}) };
    }), shortened };
  } };
}
