/*
 * The bookshop the agents work on in these scenes, as it looks in Capsule's
 * browser. The shop is made up, and it is light in both themes, as a page that
 * someone else designed would be.
 */
import type { ReactNode } from "react";
import { ArrowLeftIcon, ArrowRightIcon, ChevronDownIcon, GlobeIcon, MousePointerClickIcon, RefreshIcon, SmartphoneIcon, XIcon } from "../../shell/icons";
import { Reveal, Swap } from "../stage/Reveal";

const COVERS = {
  ferries: ["Night Ferries", "#23384a", "#e9d9a8"],
  field: ["The Long Field", "#c28a3c", "#3d3a24"],
  kitchens: ["Small Kitchens", "#a34d39", "#f3e3cf"],
  glass: ["Under Glass", "#35523f", "#cfe0c4"],
  salt: ["Low Tide", "#ded3bd", "#8a4a35"],
} as const;
type Book = keyof typeof COVERS;

function Cover({ book, width }: { book: Book; width: number }) {
  const [title, ground, ink] = COVERS[book];
  return <span className="shop-cover" data-book={book} style={{ width, background: ground, color: ink, fontSize: width / 7.4 }}><i />{title}</span>;
}

/** Capsule's browser panel, with a page of the project's own dev server in it. */
export function Browser({ address, children }: { address: string; children: ReactNode }) {
  return <>
    <div className="sc-panel-head"><GlobeIcon size={15} />Browser<ChevronDownIcon size={13} /><XIcon size={15} /></div>
    <div className="shop-bar"><ArrowLeftIcon size={14} /><ArrowRightIcon size={14} /><RefreshIcon size={13} /><span>localhost:5173<b>{address}</b></span><MousePointerClickIcon size={14} /><SmartphoneIcon size={14} /></div>
    <div className="shop">{children}</div>
  </>;
}

/** Three copies of one book. The badge beside Cart is what the agents are asked to fix. */
export function CartPage({ counted }: { counted: boolean }) {
  return <>
    <div className="shop-top"><b>Harbour Books</b><span>Fiction</span><span>Cooking</span><span>Gifts</span><span className="shop-cart">Cart<i data-counted={counted || undefined}><Swap show={counted ? 1 : 0} items={["1", "3"]} /></i></span></div>
    <div className="shop-page">
      <h4>Your cart</h4>
      <div className="shop-columns">
        <div className="shop-line"><Cover book="ferries" width={84} />
          <div><b>Night Ferries</b><small>Paperback, $18.00</small><span className="shop-count"><i>−</i>3<i>+</i></span></div><b>$54.00</b></div>
        <div className="shop-total"><div>Subtotal<b>$54.00</b></div><div>Shipping<b>Free</b></div><span className="shop-button">Check out</span></div>
      </div>
      <h5>Picked for you</h5>
      <div className="shop-shelf">{(["field", "kitchens", "glass", "salt"] as const).map((book) => <Cover key={book} book={book} width={158} />)}</div>
    </div>
  </>;
}

const BOXES = [
  { books: ["ferries", "salt"], day: "Thursday" },
  { books: ["kitchens"], day: "Friday" },
] as const;

/** The email one agent starts and another finishes. `built` counts the parts that are done. */
export function ShippedEmail({ built }: { built: number }) {
  return <div className="shop-mail">
    <div className="shop-letter">
      <b className="shop-name">Harbour Books</b>
      <h4>Your books are on the way</h4>
      <p><Swap show={built > 0 ? 1 : 0} items={[<span key="raw">Hi <code>{"{{name}}"}</code>, order <code>{"{{number}}"}</code> left our shop today.</span>, "Hi Maya, order 1042 left our shop today in two boxes."]} /></p>
      <Reveal open={built < 2}><div className="shop-gap"><code>{"{{boxes}}"}</code></div></Reveal>
      {BOXES.map((box, index) => <Reveal key={box.day} open={built > index + 1}><div className="shop-box">
        <span>{box.books.map((book) => <Cover key={book} book={book} width={46} />)}</span>
        <div><b>Box {index + 1} of 2</b><small>{box.books.map((book) => COVERS[book][0]).join(", ")}</small></div><small>{box.day}</small>
      </div></Reveal>)}
      <Reveal open={built > 3}><span className="shop-button">Track your order</span><small className="shop-foot">Questions? Reply to this email and we’ll help.</small></Reveal>
    </div>
  </div>;
}
