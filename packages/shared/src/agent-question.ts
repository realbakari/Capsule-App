import type { MessageAttachment } from "./types.js";
import { sanitizeUntrusted } from "./untrusted.js";

/**
 * A question an agent stops to ask, with the choices it offers.
 *
 * Agents ask through different tools: one sends its question as a tool the
 * host must approve, another as a dedicated request. Both arrive here as the
 * same shape, so the card that answers them is one component and the answer
 * goes back in whichever form the agent asked in.
 */
export interface AgentQuestionOption {
  label: string;
  description?: string;
}

export interface AgentQuestion {
  /** Stable within the request; answers are keyed by it. */
  id: string;
  /** The agent's own name for it, when another question had taken that one. */
  askedAs?: string;
  /** A short tag for the question, when the agent gave one. */
  header?: string;
  question: string;
  options: AgentQuestionOption[];
  multiSelect: boolean;
  /** Free text is accepted alongside, or instead of, the options. */
  allowOther: boolean;
  /** The answer is a secret: masked while typed and never written to the transcript. */
  secret: boolean;
}

/** Question id to the chosen labels and any free text, in order. */
export type AgentQuestionAnswers = Record<string, string[]>;

/** Question id to the files attached to its answer. */
export type AgentQuestionFiles = Record<string, MessageAttachment[]>;

/** What goes with the answers, and the conversation it was attached in. */
export interface AgentQuestionExtras { sessionId: string; files: AgentQuestionFiles }

/** Files one reply may carry, across all its questions. */
export const MAX_ANSWER_FILES = 8;

const MAX_QUESTIONS = 8;
const MAX_OPTIONS = 12;

const text = (value: unknown, limit: number) => (typeof value === "string" ? sanitizeUntrusted(value).slice(0, limit).trim() : "");

function readOptions(value: unknown): AgentQuestionOption[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, MAX_OPTIONS).flatMap((item) => {
    const option = (item ?? {}) as Record<string, unknown>;
    const label = text(option.label, 200);
    if (!label) return [];
    const description = text(option.description, 600);
    return [description ? { label, description } : { label }];
  });
}

/** The question tool whose input carries `questions: [{ question, header, options, multiSelect }]`. */
export function readToolQuestions(input: unknown): AgentQuestion[] {
  const questions = (input as { questions?: unknown } | undefined)?.questions;
  if (!Array.isArray(questions)) return [];
  return questions.slice(0, MAX_QUESTIONS).flatMap((item, index) => {
    const raw = (item ?? {}) as Record<string, unknown>;
    const question = text(raw.question, 1_000);
    if (!question) return [];
    const header = text(raw.header, 40);
    return [{
      id: `q${index}`,
      ...(header ? { header } : {}),
      question,
      options: readOptions(raw.options),
      multiSelect: raw.multiSelect === true,
      allowOther: true,
      secret: false,
    }];
  });
}

/** The dedicated request whose params carry `questions: [{ id, header, question, options, isOther, isSecret }]`. */
export function readRequestQuestions(params: unknown): AgentQuestion[] {
  const questions = (params as { questions?: unknown } | undefined)?.questions;
  if (!Array.isArray(questions)) return [];
  const taken = new Set(questions.map((item) => (item as { id?: unknown } | null)?.id));
  const used = new Set<string>();
  return questions.slice(0, MAX_QUESTIONS).flatMap((item) => {
    const raw = (item ?? {}) as Record<string, unknown>;
    const given = typeof raw.id === "string" ? raw.id.slice(0, 200) : "";
    const question = text(raw.question, 1_000);
    if (!given || !question) return [];
    // Two questions under one id would share one answer on the card.
    let id = given;
    for (let copy = 2; used.has(id) || (id !== given && taken.has(id)); copy++) id = `${given}-${copy}`;
    used.add(id);
    const header = text(raw.header, 40);
    const options = readOptions(raw.options);
    return [{
      id,
      ...(id === given ? {} : { askedAs: given }),
      ...(header ? { header } : {}),
      question,
      options,
      multiSelect: false,
      // With no options the only way to answer is to type.
      allowOther: raw.isOther === true || options.length === 0,
      secret: raw.isSecret === true,
    }];
  });
}

/**
 * Checks answers against the questions they answer. Every question needs an
 * answer; a choice must be one that was offered unless free text is allowed;
 * a single-choice question takes one. Files answer a question on their own.
 */
export function validateQuestionAnswers(questions: readonly AgentQuestion[], answers: unknown, files: AgentQuestionFiles = {}): AgentQuestionAnswers {
  const input = (answers ?? {}) as Record<string, unknown>;
  const out: AgentQuestionAnswers = {};
  for (const question of questions) {
    const given = input[question.id];
    if (!Array.isArray(given)) throw new Error(`Answer “${question.header ?? question.question}”.`);
    const values = given.filter((value): value is string => typeof value === "string").map((value) => value.trim()).filter(Boolean).slice(0, MAX_OPTIONS + 1);
    if (values.length === 0 && !files[question.id]?.length) throw new Error(`Answer “${question.header ?? question.question}”.`);
    if (!question.multiSelect && values.length > 1) throw new Error(`“${question.header ?? question.question}” takes one answer.`);
    const offered = new Set(question.options.map((option) => option.label));
    if (!question.allowOther && values.some((value) => !offered.has(value))) throw new Error("Choose one of the offered answers.");
    out[question.id] = values.map((value) => value.slice(0, 4_000));
  }
  return out;
}

/**
 * The files as a person attached them, against the questions asked. A secret
 * takes none: its answer is never written down, and a file's name would be.
 */
export function readQuestionFiles(questions: readonly AgentQuestion[], value: unknown): AgentQuestionFiles {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("Those files couldn't be sent. Attach them again.");
  const out: AgentQuestionFiles = {};
  let count = 0;
  for (const [id, given] of Object.entries(value)) {
    const question = questions.find((item) => item.id === id);
    if (!question || !Array.isArray(given)) throw new Error("Those files couldn't be sent. Attach them again.");
    if (!given.length) continue;
    if (question.secret) throw new Error("A secret answer can't carry files.");
    count += given.length;
    if (count > MAX_ANSWER_FILES) throw new Error(`An answer can carry up to ${MAX_ANSWER_FILES} files.`);
    out[id] = given.map((item) => {
      const file = item as Partial<MessageAttachment> | null;
      if (typeof file?.path !== "string" || typeof file.name !== "string") throw new Error("Those files couldn't be sent. Attach them again.");
      return { name: file.name, path: file.path, size: 0 };
    });
  }
  return out;
}

/** The answers as the agent hears them. No agent takes files in an answer, so each is named with where to read it. */
export function answersWithFiles(answers: AgentQuestionAnswers, files: AgentQuestionFiles): AgentQuestionAnswers {
  return Object.fromEntries(Object.entries(answers).map(([id, values]) => [id, [...values,
    ...(files[id] ?? []).map((file) => `Attached ${file.mimeType?.startsWith("image/") ? "image" : "file"} ${JSON.stringify(file.name)}: ${JSON.stringify(file.path)}`)]]));
}

/** The tool form: question text to the answer, several choices joined by a comma. */
export function toolAnswerPayload(questions: readonly AgentQuestion[], answers: AgentQuestionAnswers): Record<string, string> {
  return Object.fromEntries(questions.map((question) => [question.question, (answers[question.id] ?? []).join(", ")]));
}

/** The request form: the agent's question id to `{ answers: [...] }`, in the order asked where it used one id twice. */
export function requestAnswerPayload(answers: AgentQuestionAnswers, questions: readonly AgentQuestion[] = []): Record<string, { answers: string[] }> {
  const payload = new Map<string, { answers: string[] }>();
  for (const [id, values] of Object.entries(answers)) {
    const asked = questions.find((question) => question.id === id)?.askedAs ?? id;
    payload.set(asked, { answers: [...(payload.get(asked)?.answers ?? []), ...values] });
  }
  return Object.fromEntries(payload);
}
