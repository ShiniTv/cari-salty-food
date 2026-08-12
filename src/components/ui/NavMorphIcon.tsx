/**
 * Morphing menu ↔ close for the mobile nav toggle.
 * Syncs to #nav-toggle[aria-expanded] so Header.astro script stays in charge.
 */
import { useEffect, useState } from "react";
import { CariMorphIcon } from "./CariIcon";

export default function NavMorphIcon() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const btn = document.getElementById("nav-toggle");
    if (!btn) return;

    const sync = () => setOpen(btn.getAttribute("aria-expanded") === "true");
    sync();

    const mo = new MutationObserver(sync);
    mo.observe(btn, { attributes: true, attributeFilter: ["aria-expanded"] });
    return () => mo.disconnect();
  }, []);

  return <CariMorphIcon from="menu" to="x" active={open} size={17} />;
}
