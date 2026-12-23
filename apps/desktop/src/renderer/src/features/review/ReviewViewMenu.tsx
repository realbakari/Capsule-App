import { useRef, useState } from "react";
import { HeaderPopover } from "../shell/HeaderPopover";
import { ChevronDownIcon } from "../shell/icons";

/**
 * How the diff reads: columns, wrapping, and what is left out. The button is
 * marked while something is hidden, so a short diff is not taken for all of it.
 */
export function ReviewViewMenu({ split, onSplit, narrow, wrap, onWrap, ignoreWhitespace, onIgnoreWhitespace, tests, hideTests, onHideTests }: {
  split: boolean;
  onSplit: (value: boolean) => void;
  /** Too narrow for two columns to read well. */
  narrow: boolean;
  wrap: boolean;
  onWrap: (value: boolean) => void;
  ignoreWhitespace: boolean;
  onIgnoreWhitespace: (value: boolean) => void;
  /** Changed files that look like tests; none leaves the option out. */
  tests: number;
  hideTests: boolean;
  onHideTests: (value: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const hidden = [
    ...(ignoreWhitespace ? ["Whitespace changes hidden"] : []),
    ...(hideTests && tests ? [`${tests} test ${tests === 1 ? "file" : "files"} hidden`] : []),
  ].join(". ");
  return <div ref={anchor}>
    <button type="button" className="review-view-trigger" aria-haspopup="dialog" aria-expanded={open}
      aria-label={hidden ? `View. ${hidden}` : "View"} title={hidden || "Layout, wrapping and what the diff leaves out"} onClick={() => setOpen((value) => !value)}>
      {hidden ? <span className="review-view-mark" aria-hidden /> : null}
      View
      <ChevronDownIcon size={12} />
    </button>
    {open ? (
      <HeaderPopover anchor={anchor} label="Diff view" className="review-view-menu" onClose={() => setOpen(false)}>
        <Option label="Side by side" detail={narrow ? "Widen the panel to give it room" : undefined} checked={split} onChange={onSplit} />
        <Option label="Wrap long lines" checked={wrap} onChange={onWrap} />
        <Option label="Ignore whitespace" checked={ignoreWhitespace} onChange={onIgnoreWhitespace} />
        {tests ? <Option label="Hide test files" detail={`${tests} in this diff`} checked={hideTests} onChange={onHideTests} /> : null}
      </HeaderPopover>
    ) : null}
  </div>;
}

function Option({ label, detail, checked, onChange }: { label: string; detail?: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <label className="review-view-option">
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    <span>{label}{detail ? <small>{detail}</small> : null}</span>
  </label>;
}
