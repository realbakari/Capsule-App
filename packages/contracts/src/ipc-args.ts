/**
 * Argument checking for the IPC boundary.
 *
 * Handlers used to coerce whatever arrived: `String(query)`, `Boolean(flag)`,
 * `Number(limit)`. Coercion cannot fail, which is the problem — `String(undefined)`
 * is the string "undefined", so a missing project id became a lookup for a
 * project literally named "undefined", and `Number("")` is 0, which is a valid
 * page number. The renderer bug surfaced somewhere else entirely, as empty
 * results or a mysteriously missing record.
 *
 * These parsers reject instead, naming the channel and the argument in the log, so a bad
 * call fails at the boundary it crossed. Deliberately dependency-free: the
 * whole surface is scalars, optional scalars, and pass-through objects that the
 * engine's own types already describe.
 */

/**
 * The message is what a person reads; `detail` names the channel and the
 * argument for the log, since a channel name means nothing to them.
 */
export class IpcArgumentError extends Error {
  readonly detail: string;
  constructor(
    channel: string,
    index: number,
    problem: string,
  ) {
    super("Capsule couldn't complete that request. Try again, and restart Capsule if it keeps happening.");
    this.name = "IpcArgumentError";
    this.detail = `${channel}: argument ${index + 1} ${problem}`;
  }
}

export type ArgParser<T> = (value: unknown, channel: string, index: number) => T;

/** A required string. Rejects undefined, null, numbers and objects. */
export const str: ArgParser<string> = (value, channel, index) => {
  if (typeof value !== "string") {
    throw new IpcArgumentError(channel, index, `must be a string, received ${describe(value)}`);
  }
  return value;
};

/** A required, non-blank string — for ids and paths, where "" is never valid. */
export const id: ArgParser<string> = (value, channel, index) => {
  const text = str(value, channel, index);
  if (text.trim().length === 0) {
    throw new IpcArgumentError(channel, index, "must not be empty");
  }
  return text;
};

/** A string that may be omitted. `null` is accepted and normalised away. */
export const optStr: ArgParser<string | undefined> = (value, channel, index) => {
  if (value === undefined || value === null) return undefined;
  return str(value, channel, index);
};

/** A list of ids, or nothing. */
export const optIds: ArgParser<string[] | undefined> = (value, channel, index) => {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) throw new IpcArgumentError(channel, index, `must be a list of ids, received ${describe(value)}`);
  return value.map((item) => id(item, channel, index));
};

export const bool: ArgParser<boolean> = (value, channel, index) => {
  if (typeof value !== "boolean") {
    throw new IpcArgumentError(channel, index, `must be a boolean, received ${describe(value)}`);
  }
  return value;
};

/** A boolean that may be omitted, defaulting to false. */
export const optBool: ArgParser<boolean> = (value, channel, index) => {
  if (value === undefined || value === null) return false;
  return bool(value, channel, index);
};

/** A line of a file, counted from 1. */
export const optLine: ArgParser<number | undefined> = (value, channel, index) => {
  if (value === undefined || value === null) return undefined;
  const line = num(value, channel, index);
  if (!Number.isSafeInteger(line) || line < 1) throw new IpcArgumentError(channel, index, "must be a line number");
  return line;
};

/** A finite number. Rejects NaN and Infinity, which coercion produces freely. */
export const num: ArgParser<number> = (value, channel, index) => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new IpcArgumentError(channel, index, `must be a finite number, received ${describe(value)}`);
  }
  return value;
};

/**
 * A structured payload. Checked only for shape, because the engine method's own
 * parameter type is the real contract; this rejects the case that would throw
 * deep inside instead — a string, a number, or null arriving where a record
 * was expected.
 */
export function payload<T>(): ArgParser<T> {
  return (value, channel, index) => {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new IpcArgumentError(channel, index, `must be an object, received ${describe(value)}`);
    }
    return value as T;
  };
}

/** One of a fixed set. */
export function oneOf<T extends string>(...allowed: T[]): ArgParser<T> {
  return (value, channel, index) => {
    const text = str(value, channel, index);
    if (!allowed.includes(text as T)) {
      throw new IpcArgumentError(channel, index, `must be one of ${allowed.join(", ")}`);
    }
    return text as T;
  };
}

function describe(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "an array";
  return typeof value;
}

/**
 * Apply parsers positionally. Extra arguments are ignored, so a renderer that
 * passes more than the handler reads is not an error.
 */
export function parseArgs(
  channel: string,
  parsers: ReadonlyArray<ArgParser<unknown>>,
  args: readonly unknown[],
): unknown[] {
  return parsers.map((parse, index) => parse(args[index], channel, index));
}
