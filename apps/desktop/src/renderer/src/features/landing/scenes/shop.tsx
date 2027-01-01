/*
 * The shop whose code the agents work on in these scenes, as it looks in Capsule's
 * browser. The shop is made up, and it is light in both themes, as a page that
 * someone else designed would be.
 */
import type { ReactNode } from "react";
import { ArrowLeftIcon, ArrowRightIcon, ChevronDownIcon, GlobeIcon, MousePointerClickIcon, RefreshIcon, SmartphoneIcon, XIcon } from "../../shell/icons";
import { Reveal, Swap } from "../stage/Reveal";

/** What the shop sells, each drawn in a 64 by 64 square. */
const GOODS = {
  mug: { name: "Enamel mug", price: "$18", drawing: <>
    <path d="M40 27h3.5a7.5 7.5 0 0 1 0 15H39" fill="none" stroke="#2b4a73" strokeWidth="4" />
    <path d="M11 18h30v24a8 8 0 0 1-8 8H19a8 8 0 0 1-8-8z" fill="#34588a" />
    <path d="M32 18h9v24a8 8 0 0 1-8 8h-4c2 0 3-3 3-8z" fill="#2b4a73" />
    <ellipse cx="26" cy="18" rx="15" ry="3.4" fill="#1b2f4a" /></> },
  bottle: { name: "Steel bottle", price: "$32", drawing: <>
    <rect x="26" y="8" width="12" height="8" rx="2" fill="#2a2c2b" />
    <path d="M27 16h10c0 5 6 5 6 12v22a6 6 0 0 1-6 6H27a6 6 0 0 1-6-6V28c0-7 6-7 6-12z" fill="#6f8f7d" />
    <path d="M37 16c0 5 6 5 6 12v22a6 6 0 0 1-6 6h-3c2 0 3-2 3-6V28c0-6-3-7-3-12z" fill="#5d7b6a" /></> },
  tote: { name: "Canvas tote", price: "$24", drawing: <>
    <path d="M23 29V18a9 9 0 0 1 18 0v11" fill="none" stroke="#b9ad94" strokeWidth="3" />
    <path d="M14 25h36l2 27a3 3 0 0 1-3 3H15a3 3 0 0 1-3-3z" fill="#d8cdb6" />
    <path d="M42 25h8l2 27a3 3 0 0 1-3 3h-7z" fill="#c9bda4" /></> },
  notebook: { name: "Dot notebook", price: "$14", drawing: <>
    <rect x="17" y="10" width="31" height="44" rx="3" fill="#e0b13c" />
    <path d="M20 10h3v44h-3a3 3 0 0 1-3-3V13a3 3 0 0 1 3-3z" fill="#c2952a" />
    <path d="M41 10h2.5v44H41z" fill="#2a2c2b" /></> },
} as const;
type Good = keyof typeof GOODS;

function Picture({ good, width }: { good: Good; width: number }) {
  return <svg className="shop-picture" viewBox="0 0 64 64" width={width} height={width} aria-hidden="true">{GOODS[good].drawing}</svg>;
}

/** Capsule's browser panel, with a page of the project's own dev server in it. */
export function Browser({ address, children }: { address: string; children: ReactNode }) {
  return <>
    <div className="sc-panel-head"><GlobeIcon size={15} />Browser<ChevronDownIcon size={13} /><XIcon size={15} /></div>
    <div className="shop-bar"><ArrowLeftIcon size={14} /><ArrowRightIcon size={14} /><RefreshIcon size={13} /><span>localhost:5173<b>{address}</b></span><MousePointerClickIcon size={14} /><SmartphoneIcon size={14} /></div>
    <div className="shop">{children}</div>
  </>;
}

/** Three of one mug. The badge beside Cart is what the agents are asked to fix. */
export function CartPage({ counted }: { counted: boolean }) {
  return <>
    <div className="shop-top"><b>Harbour</b><span>Kitchen</span><span>Travel</span><span>Desk</span><span className="shop-cart">Cart<i data-counted={counted || undefined}><Swap show={counted ? 1 : 0} items={["1", "3"]} /></i></span></div>
    <div className="shop-page">
      <div className="shop-title">Your cart</div>
      <div className="shop-columns">
        <div className="shop-line"><Picture good="mug" width={96} />
          <div><b>Enamel mug</b><small>Blue, $18</small><span className="shop-count"><i>−</i>3<i>+</i></span></div><b>$54</b></div>
        <div className="shop-total"><div>Subtotal<span>$54</span></div><div>Shipping<span>Free</span></div><div><b>Total</b><b>$54</b></div><span className="shop-button">Check out</span></div>
      </div>
      <div className="shop-subtitle">Goes well with it</div>
      <div className="shop-shelf">{(["bottle", "tote", "notebook"] as const).map((good) => <div key={good}><Picture good={good} width={84} /><span><b>{GOODS[good].name}</b><small>{GOODS[good].price}</small></span></div>)}</div>
    </div>
  </>;
}

const BOXES: ReadonlyArray<{ goods: readonly Good[]; day: string }> = [
  { goods: ["mug", "tote"], day: "Thursday" },
  { goods: ["bottle"], day: "Friday" },
];

/** The email one agent starts and another finishes. `built` counts the parts that are done. */
export function ShippedEmail({ built }: { built: number }) {
  return <div className="shop-mail">
    <div className="shop-sender"><b>Harbour</b><small><Swap show={built > 0 ? 1 : 0} items={[<span key="raw">Order <code>{"{{number}}"}</code></span>, "Order 1042"]} /></small></div>
    <div className="shop-title">Your order is on its way</div>
    <p><Swap show={built > 0 ? 1 : 0} items={[<span key="raw">Hi <code>{"{{name}}"}</code>, it left us this morning.</span>, "Hi Maya, it left us this morning in two boxes."]} /></p>
    <Reveal open={built < 2}><div className="shop-gap"><code>{"{{boxes}}"}</code></div></Reveal>
    {BOXES.map(({ goods, day }, index) => <Reveal key={day} open={built > index + 1}><div className="shop-box">
      <div><b>Arrives {day}</b><small>{goods.map((good) => GOODS[good].name).join(", ")}</small></div>
      {goods.map((good) => <Picture key={good} good={good} width={60} />)}
    </div></Reveal>)}
    <Reveal open={built > 3}><span className="shop-button">Track both boxes</span><small className="shop-foot">Questions? Reply to this email.</small></Reveal>
  </div>;
}
