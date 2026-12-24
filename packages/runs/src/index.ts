import {
  createId,
  nowIso,
  type Run,
  type RunEvent,
} from "@capsule/shared";

export function createRunRecord(input: {
  sessionId: string;
  projectId: string;
  agentId: string;
  skillId?: string;
  prompt: string;
}): Run {
  const timestamp = nowIso();
  return {
    id: createId("run"),
    sessionId: input.sessionId,
    projectId: input.projectId,
    agentId: input.agentId,
    skillId: input.skillId,
    status: "queued",
    prompt: input.prompt,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export function createRunEvent(
  runId: string,
  type: string,
  message: string,
  data?: Record<string, unknown>,
): RunEvent {
  return {
    id: createId("evt"),
    runId,
    timestamp: nowIso(),
    type,
    message,
    data,
  };
}
