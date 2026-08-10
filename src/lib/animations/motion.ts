import type ScrollTriggerNS from "gsap/ScrollTrigger";

type LenisLike = { raf: (t: number) => void; destroy: () => void; on: Function };

let lenisInstance: LenisLike | null = null;
let rafId = 0;
let initialized = false;
let lastPath = "";
let scrollTriggerRef: typeof ScrollTriggerNS.ScrollTrigger | null = null;

const mouseCleanups = new Map<Element, () => void>();

// Touch/coarse devices scroll natively: no Lenis hijack and no scrub/parallax
// (they recompute transforms every scroll frame → jank on mobile GPUs).
const IS_TOUCH = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

function cleanupMouse() {
  mouseCleanups.forEach((fn) => fn());
  mouseCleanups.clear();
}

function revealBase() {
  document.querySelectorAll<HTMLElement>("[data-animate]").forEach((el) => {
    el.style.opacity = "1";
    el.style.transform = "none";
  });
}

function setupFadeUp(
  gsap: typeof import("gsap").default,
  ScrollTrigger: typeof ScrollTriggerNS.ScrollTrigger,
) {
  document.querySelectorAll<HTMLElement>("[data-animate='fade-up']").forEach((el) => {
    if (el.dataset.animated === "true") return;
    el.dataset.animated = "true";
    gsap.fromTo(
      el,
      { opacity: 0, y: 28 },
      {
        opacity: 1,
        y: 0,
        duration: 0.75,
        ease: "power3.out",
        scrollTrigger: {
          trigger: el,
          start: "top 90%",
          toggleActions: "play none none none",
        },
      },
    );
  });
}

function setupParallax(
  gsap: typeof import("gsap").default,
  ScrollTrigger: typeof ScrollTriggerNS.ScrollTrigger,
) {
  if (IS_TOUCH) return;
  document.querySelectorAll<HTMLElement>("[data-animate='parallax']").forEach((el) => {
    if (el.dataset.animated === "true") return;
    el.dataset.animated = "true";
    const speed = parseFloat(el.dataset.speed || "0.1");
    const trigger = el.closest("section") || el.parentElement || el;
    gsap.to(el, {
      yPercent: speed * 100,
      ease: "none",
      scrollTrigger: {
        trigger,
        start: "top top",
        end: "bottom top",
        scrub: true,
      },
    });
  });
}

function setupHeroExit(
  gsap: typeof import("gsap").default,
  ScrollTrigger: typeof ScrollTriggerNS.ScrollTrigger,
) {
  if (IS_TOUCH) return;
  document.querySelectorAll<HTMLElement>("[data-animate='hero-exit']").forEach((el) => {
    if (el.dataset.animated === "true") return;
    el.dataset.animated = "true";
    const trigger = el.closest("section") || el;
    gsap.to(el, {
      opacity: 0,
      yPercent: -10,
      ease: "none",
      scrollTrigger: {
        trigger,
        start: "top top",
        end: "55% top",
        scrub: true,
      },
    });
  });
}

function setupHeroZoom(
  gsap: typeof import("gsap").default,
  ScrollTrigger: typeof ScrollTriggerNS.ScrollTrigger,
) {
  if (IS_TOUCH) return;
  document.querySelectorAll<HTMLElement>("[data-animate='hero-zoom']").forEach((el) => {
    if (el.dataset.animated === "true") return;
    el.dataset.animated = "true";
    const trigger = el.closest("section") || el.parentElement || el;
    gsap.fromTo(
      el,
      { scale: 1.18 },
      {
        scale: 1.05,
        ease: "none",
        scrollTrigger: {
          trigger,
          start: "top top",
          end: "bottom top",
          scrub: true,
        },
      },
    );
  });
}

function setupReveals(
  gsap: typeof import("gsap").default,
  ScrollTrigger: typeof ScrollTriggerNS.ScrollTrigger,
) {
  document
    .querySelectorAll<HTMLElement>("[data-animate='reveal-left'], [data-animate='reveal-right']")
    .forEach((el) => {
      if (el.dataset.animated === "true") return;
      el.dataset.animated = "true";
      const dir = el.dataset.animate === "reveal-left" ? -1 : 1;
      const delay = parseFloat(el.dataset.delay || "0");
      gsap.fromTo(
        el,
        { opacity: 0, x: 70 * dir },
        {
          opacity: 1,
          x: 0,
          duration: 0.9,
          ease: "power3.out",
          delay,
          scrollTrigger: {
            trigger: el,
            start: "top 88%",
            toggleActions: "play none none none",
          },
        },
      );
    });
}

function setupStagger(
  gsap: typeof import("gsap").default,
  ScrollTrigger: typeof ScrollTriggerNS.ScrollTrigger,
) {
  document.querySelectorAll<HTMLElement>("[data-animate='stagger']").forEach((container) => {
    if (container.dataset.animated === "true") return;
    container.dataset.animated = "true";
    const items = Array.from(container.children) as HTMLElement[];
    if (!items.length) return;
    gsap.fromTo(
      items,
      { opacity: 0, y: 44 },
      {
        opacity: 1,
        y: 0,
        duration: 0.7,
        ease: "power3.out",
        stagger: 0.12,
        scrollTrigger: {
          trigger: container,
          start: "top 85%",
          toggleActions: "play none none none",
        },
      },
    );
  });
}

function setupMouseParallax(gsap: typeof import("gsap").default) {
  if (!window.matchMedia("(hover: hover)").matches) return;
  document
    .querySelectorAll<HTMLElement>("[data-animate='mouse-parallax']")
    .forEach((container) => {
      if (container.dataset.animated === "true") return;
      container.dataset.animated = "true";
      const items = Array.from(container.querySelectorAll<HTMLElement>("[data-depth]"));
      if (!items.length) return;
      const trackers = items.map((el) => ({
        depth: parseFloat(el.dataset.depth || "1"),
        xTo: gsap.quickTo(el, "x", { duration: 0.6, ease: "power3.out" }),
        yTo: gsap.quickTo(el, "y", { duration: 0.6, ease: "power3.out" }),
      }));

      const onMove = (e: PointerEvent) => {
        const rect = container.getBoundingClientRect();
        const dx = (e.clientX - (rect.left + rect.width / 2)) / rect.width;
        const dy = (e.clientY - (rect.top + rect.height / 2)) / rect.height;
        trackers.forEach((t) => {
          t.xTo(dx * t.depth * 42);
          t.yTo(dy * t.depth * 42);
        });
      };
      const onLeave = () => {
        trackers.forEach((t) => {
          t.xTo(0);
          t.yTo(0);
        });
      };

      container.addEventListener("pointermove", onMove);
      container.addEventListener("pointerleave", onLeave);
      mouseCleanups.set(container, () => {
        container.removeEventListener("pointermove", onMove);
        container.removeEventListener("pointerleave", onLeave);
      });
    });
}

export async function initMotion() {
  if (typeof window === "undefined") return;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // On view-transition navigation the DOM is replaced; reset prior triggers/listeners.
  const path = window.location.pathname;
  if (lastPath !== "" && lastPath !== path) {
    scrollTriggerRef?.getAll().forEach((t) => t.kill());
    cleanupMouse();
  }
  lastPath = path;

  if (reduced) {
    revealBase();
    return;
  }

  // Skip entirely on pages with no animated elements, keeping gsap out of the bundle.
  if (!document.querySelector("[data-animate]")) return;

  const [{ default: gsap }, { ScrollTrigger }] = await Promise.all([
    import("gsap"),
    import("gsap/ScrollTrigger"),
  ]);
  gsap.registerPlugin(ScrollTrigger);
  scrollTriggerRef = ScrollTrigger;

  if (!IS_TOUCH && !initialized) {
    try {
      const { default: Lenis } = await import("lenis");
      lenisInstance?.destroy();
      const lenis = new Lenis({
        duration: 1.1,
        easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        smoothWheel: true,
      });
      lenisInstance = lenis;
      if (typeof window !== "undefined") (window as any).__cariLenis = lenis;
      cancelAnimationFrame(rafId);
      const raf = (time: number) => {
        lenis.raf(time);
        rafId = requestAnimationFrame(raf);
      };
      rafId = requestAnimationFrame(raf);
      lenis.on("scroll", ScrollTrigger.update);
      initialized = true;
    } catch {
      // Lenis optional
    }
  }

  setupFadeUp(gsap, ScrollTrigger);
  setupParallax(gsap, ScrollTrigger);
  setupHeroZoom(gsap, ScrollTrigger);
  setupHeroExit(gsap, ScrollTrigger);
  setupReveals(gsap, ScrollTrigger);
  setupStagger(gsap, ScrollTrigger);
  setupMouseParallax(gsap);
}

export function destroyMotion() {
  cancelAnimationFrame(rafId);
  lenisInstance?.destroy();
  lenisInstance = null;
  if (typeof window !== "undefined") delete (window as any).__cariLenis;
  initialized = false;
  cleanupMouse();
  scrollTriggerRef?.getAll().forEach((t) => t.kill());
  scrollTriggerRef = null;
}
