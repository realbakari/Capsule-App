import { hydrateRoot } from "react-dom/client";
import { SCENES, type SceneName } from "./Scene";

// Loaded only on a page with scenes, after the page itself.
document.querySelectorAll<HTMLElement>("[data-island]").forEach((place) => {
  const Drawn = SCENES[place.dataset.island as SceneName];
  hydrateRoot(place, <Drawn />);
});
