import { useEffect } from "react";
import { LandingPage } from "./LandingPage";
import { PublicPage } from "./PublicPage";
import { publicPageForPath } from "./site-content";

export function WebRoot() {
  const page = publicPageForPath(window.location.pathname);
  useEffect(() => {
    if (page) document.title = `${page.title} · Capsule`;
  }, [page]);
  return page ? <PublicPage slug={page.slug} /> : <LandingPage />;
}
