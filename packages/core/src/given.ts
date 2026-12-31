import type { TeamMember } from "@capsule/shared";

/**
 * Which messages of a channel a member has really been given: by a wake its
 * turn took, or by reading. `readTo` cannot say this, because a wake moves it
 * past messages in other threads that the member never got.
 */
type Given = NonNullable<TeamMember["given"]>;

/** A member saved before `given` existed starts from `readTo`, the nearest thing it has to a record. */
export function givenTo(member: TeamMember): Given {
  return member.given ?? joined([[0, member.readTo], ...(member.seen ?? []).map((seq): [number, number] => [seq, seq])]);
}

export function isGiven(member: TeamMember, seq: number): boolean {
  return givenTo(member).some(([from, to]) => seq >= from && seq <= to);
}

/** The new `given`, with these message numbers in it. */
export function give(member: TeamMember, seqs: readonly number[]): Given {
  return joined([...givenTo(member), ...seqs.map((seq): [number, number] => [seq, seq])]);
}

/** The new `given`, with everything up to `seq` in it. True only once no unread message is left below. */
export function giveUpTo(member: TeamMember, seq: number): Given {
  return joined([...givenTo(member), [0, seq]]);
}

/** The new `given`, without these message numbers: they were sent, and the member never took them. */
export function takeBack(member: TeamMember, seqs: readonly number[]): Given {
  return seqs.reduce<Given>((ranges, seq) => ranges.flatMap(([from, to]): Given =>
    seq < from || seq > to ? [[from, to]] : [...(from < seq ? [[from, seq - 1] as [number, number]] : []), ...(seq < to ? [[seq + 1, to] as [number, number]] : [])]), givenTo(member));
}

function joined(ranges: Given): Given {
  const result: Given = [];
  for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const last = result.at(-1);
    if (last && from <= last[1] + 1) last[1] = Math.max(last[1], to);
    else result.push([from, to]);
  }
  return result;
}
