import { Arrow, Chevron } from "./SiteShell";
import { QUESTIONS, type Question } from "./site-content";

function List({ items }: { items: readonly Question[] }) {
  return <div className="site-question-list">{items.map(({ question, answer, href }) => <details key={question}>
    <summary className="site-summary"><span>{question}</span><Chevron /></summary>
    <div className="site-answer"><p>{answer}</p><a className="site-text-link" href={href}>Read more<Arrow /></a></div>
  </details>)}</div>;
}

/** Every question by group, or the few the home page asks. */
export function Questions({ home = false }: { home?: boolean }) {
  if (home) return <List items={QUESTIONS.flatMap(({ items }) => items.filter((item) => item.home))} />;
  return <div className="site-faq-groups">{QUESTIONS.map(({ group, items }) => <section key={group}><h2>{group}</h2><List items={items} /></section>)}</div>;
}
