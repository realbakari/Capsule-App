/** A line between two things, and the signal that runs along it: a bright head and what it leaves behind. `back` sends it the other way. */
export function Wire({ d, on, back, order }: { d: string; on?: boolean; back?: boolean; /** Its turn when a scene draws its lines on. */ order?: number }) {
  return <g><path className="wire" d={d} pathLength={1} style={order === undefined ? undefined : { transitionDelay: `${order * 40}ms` }} />
    {on ? <g className="wire-signal" data-back={back || undefined}><path d={d} pathLength={1} /><path d={d} pathLength={1} /></g> : null}</g>;
}
