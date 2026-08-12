/**
 * Morphing menu ↔ close icon for the mobile nav toggle.
 * Syncs to #nav-toggle[aria-expanded] so existing Header.astro script stays in charge.
 */
import { useEffect, useState } from "react";
import { MorphIcon } from "morphicons/react";
import { Menu, X } from "lucide";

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

  return (
    <MorphIcon
      icon={open ? X : Menu}
      size={17}
      strokeWidth={1.7}
      spring="snappy"
      className="text-current"
      aria-hidden
    />
  );
}
