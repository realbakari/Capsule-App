import { useRef } from "react";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the actions keep their own parameter types
type Actions = Record<string, (...args: any[]) => any>;

/**
 * The same functions for as long as `scope` stays the same, each doing what
 * its newest version does. One held across an await by a conversation that has
 * since been left still acts for that conversation, as a closure would.
 */
export function useSettledActions<T extends Actions>(scope: object, actions: T): T {
  const held = useRef<{ scope: object; latest: T; stable: T } | undefined>(undefined);
  if (held.current?.scope !== scope) {
    const entry = { scope, latest: actions, stable: {} as T };
    for (const key of Object.keys(actions) as (keyof T)[]) {
      entry.stable[key] = ((...args: unknown[]) => entry.latest[key]!(...args)) as T[keyof T];
    }
    held.current = entry;
  }
  held.current!.latest = actions;
  return held.current!.stable;
}

/** The previous object while every field is the same, so whoever reads it is not drawn again for nothing. */
export function useUnchanged<T extends object>(value: T): T {
  const held = useRef(value);
  const keys = Object.keys(value) as (keyof T)[];
  if (keys.length !== Object.keys(held.current).length || keys.some((key) => !Object.is(value[key], held.current[key]))) held.current = value;
  return held.current;
}
