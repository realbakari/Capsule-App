import { Fragment, memo } from "react";
import { readOptions } from "@capsule/shared";
import { MinusIcon, PlusIcon } from "../shell/icons";
import { CodeBlock } from "./CodeBlock";
import "./options.css";

const withCode = (text: string) => text.split("`").map((part, index) => <Fragment key={index}>{index % 2 ? <code>{part}</code> : part}</Fragment>);

/** The choices an agent offers, side by side, drawn as they are written. Choosing one writes the answer; the person sends it. */
export const OptionsBlock = memo(function OptionsBlock({ code, closed, onChoose }: { code: string; closed: boolean; onChoose?: (name: string) => void }) {
  const options = readOptions(code);
  if (!options || (closed && options.length < 2)) return <CodeBlock code={code} language="options" closed={closed} />;
  return <ul className="md-options" aria-label="Options">
    {options.map((option, index) => <li key={index} className="md-option">
      <div className="md-option-name"><strong>{withCode(option.name)}</strong>{option.recommended ? <span>Recommended</span> : null}</div>
      {option.about ? <p>{withCode(option.about)}</p> : null}
      {option.gains.length + option.costs.length ? <ul>
        {option.gains.map((text) => <li key={`+${text}`}><PlusIcon size={12} /><span><span className="sr-only">Gain: </span>{withCode(text)}</span></li>)}
        {option.costs.map((text) => <li key={`-${text}`}><MinusIcon size={12} /><span><span className="sr-only">Cost: </span>{withCode(text)}</span></li>)}
      </ul> : null}
      {closed && onChoose ? <button type="button" className="md-media-button" aria-label={`Choose ${option.name}`} title="Puts your answer in the message box" onClick={() => onChoose(option.name)}>Choose</button> : null}
    </li>)}
  </ul>;
});
