import { createRoot } from "react-dom/client";
import TvInterface from "../../src/app/tv/tv-interface";
import "@fontsource-variable/montserrat";
import "../../src/app/globals.css";
import { installApi } from "./tv-api";

declare const __SUPABASE_URL__: string;
declare const __SUPABASE_KEY__: string;

installApi(__SUPABASE_URL__, __SUPABASE_KEY__);
document.addEventListener("click", (event) => {
  const target = event.target;
  const link =
    target instanceof Element ? target.closest("a[target='_blank']") : null;
  if (link instanceof HTMLAnchorElement) {
    event.preventDefault();
    window.location.href = link.href;
  }
});
const root = document.getElementById("root");
if (!root) throw new Error("The TV application root is missing.");
createRoot(root).render(<TvInterface authEnabled={false} collectionPath="/" />);
