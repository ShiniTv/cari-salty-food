import type { ScrollTrigger as ScrollTriggerClass } from "gsap/ScrollTrigger";

type ScrollTriggerStatic = typeof ScrollTriggerClass;
type LenisLike = { raf: (t: number) => void; destroy: () => void; on: Function; stop?: () => void; start?: () => void };

let lenisInstance: LenisLike | null = null;
let rafId = 0;
let initialized = false;
let lastPath = "";
let scrollTriggerRef: ScrollTriggerStatic | null = null;

const mouseCleanups = new Map<Element, () => void>();

// Touch/coarse devices scroll natively: no Lenis hijack and no scrub/parallax
// (they recompute transforms every scroll frame → jank on mobile GPUs).
const IS_TOUCH = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

function cleanupMouse() {
  mouseCleanups.forEach((fn) => fn());
  mouseCleanups.clear();
}

function setupFadeUp(
  gsap: typeof import("gsap").default,
  _ScrollTrigger: ScrollTriggerStatic,
) {
  document.querySelectorAll<HTMLElement>("[data-animate='fade-up']").forEach((el) => {
    if (el.dataset.animated === "true") return;
    el.dataset.animated = "true";
    gsap.fromTo(
      el,
      { opacity: 0, y: 18 },
      {
        opacity: 1,
        y: 0,
        duration: 0.65,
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
  _ScrollTrigger: ScrollTriggerStatic,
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
  _ScrollTrigger: ScrollTriggerStatic,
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
  _ScrollTrigger: ScrollTriggerStatic,
) {
  if (IS_TOUCH) return;
  document.querySelectorAll<HTMLElement>("[data-animate='hero-zoom']").forEach((el) => {
    if (el.dataset.animated === "true") return;
    el.dataset.animated = "true";
    const trigger = el.closest("section") || el.parentElement || el;
    gsap.fromTo(
      el,
      { scale: 1.08 },
      {
        scale: 1.02,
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

function setupLines(
  gsap: typeof import("gsap").default,
  _ScrollTrigger: ScrollTriggerStatic,
) {
  document.querySelectorAll<HTMLElement>("[data-animate='lines']").forEach((el) => {
    if (el.dataset.animated === "true") return;
    el.dataset.animated = "true";
    const spans = Array.from(el.querySelectorAll<HTMLElement>(".lm > span"));
    if (!spans.length) return;
    gsap.fromTo(
      spans,
      { yPercent: 105 },
      {
        yPercent: 0,
        duration: 0.75,
        ease: "power4.out",
        stagger: 0.06,
        scrollTrigger: {
          trigger: el,
          start: "top 88%",
          toggleActions: "play none none none",
        },
      },
    );
  });
}

function setupImgReveal(
  gsap: typeof import("gsap").default,
  _ScrollTrigger: ScrollTriggerStatic,
) {
  document.querySelectorAll<HTMLElement>("[data-animate='img-reveal']").forEach((el) => {
    if (el.dataset.animated === "true") return;
    el.dataset.animated = "true";
    const img = el.querySelector<HTMLElement>("img, picture");
    const tl = gsap.timeline({
      scrollTrigger: {
        trigger: el,
        start: "top 85%",
        toggleActions: "play none none none",
      },
    });
    tl.fromTo(
      el,
      { clipPath: "inset(0 0 100% 0)" },
      { clipPath: "inset(0 0 0% 0)", duration: 0.85, ease: "power4.inOut" },
    );
    if (img) {
      tl.fromTo(img, { scale: 1.12 }, { scale: 1, duration: 1.1, ease: "power3.out" }, 0.05);
    }
  });
}

function setupCount(
  gsap: typeof import("gsap").default,
  _ScrollTrigger: ScrollTriggerStatic,
) {
  document.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
    if (el.dataset.animated === "true") return;
    el.dataset.animated = "true";
    const raw = el.dataset.count ?? "";
    const target = parseFloat(raw);
    if (Number.isNaN(target)) return;
    const decimals = (raw.split(".")[1] || "").length;
    const prefix = el.dataset.prefix ?? "";
    const suffix = el.dataset.suffix ?? "";
    const state = { v: 0 };
    gsap.to(state, {
      v: target,
      duration: 1.6,
      ease: "power3.out",
      scrollTrigger: {
        trigger: el,
        start: "top 88%",
        toggleActions: "play none none none",
      },
      onUpdate: () => {
        el.textContent = `${prefix}${state.v.toFixed(decimals)}${suffix}`;
      },
      onComplete: () => {
        el.textContent = `${prefix}${raw}${suffix}`;
      },
    });
  });
}

function setupMagnetic(gsap: typeof import("gsap").default) {
  if (!window.matchMedia("(hover: hover)").matches) return;
  document.querySelectorAll<HTMLElement>("[data-magnetic]").forEach((el) => {
    if (el.dataset.animated === "true") return;
    el.dataset.animated = "true";
    const strength = parseFloat(el.dataset.magnetic || "0.25");
    const xTo = gsap.quickTo(el, "x", { duration: 0.35, ease: "power3.out" });
    const yTo = gsap.quickTo(el, "y", { duration: 0.35, ease: "power3.out" });
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      xTo((e.clientX - (r.left + r.width / 2)) * strength);
      yTo((e.clientY - (r.top + r.height / 2)) * strength);
    };
    const onLeave = () => {
      xTo(0);
      yTo(0);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    mouseCleanups.set(el, () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
    });
  });
}

function setupTilt(gsap: typeof import("gsap").default) {
  if (!window.matchMedia("(hover: hover)").matches) return;
  document.querySelectorAll<HTMLElement>("[data-tilt]").forEach((el) => {
    if (el.dataset.animated === "true") return;
    el.dataset.animated = "true";
    const max = parseFloat(el.dataset.tilt || "8");
    const rx = gsap.quickTo(el, "rotationX", { duration: 0.5, ease: "power3.out" });
    const ry = gsap.quickTo(el, "rotationY", { duration: 0.5, ease: "power3.out" });
    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width / 2)) / r.width;
      const dy = (e.clientY - (r.top + r.height / 2)) / r.height;
      ry(dx * max);
      rx(-dy * max);
    };
    const onLeave = () => {
      rx(0);
      ry(0);
    };
    el.addEventListener("pointermove", onMove);
    el.addEventListener("pointerleave", onLeave);
    mouseCleanups.set(el, () => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
    });
  });
}

function setupProgress(gsap: typeof import("gsap").default, _ScrollTrigger: ScrollTriggerStatic) {
  if (IS_TOUCH) return;
  const el = document.querySelector<HTMLElement>("[data-progress-bar]");
  if (!el) return;
  gsap.to(el, {
    scaleX: 1,
    ease: "none",
    scrollTrigger: { start: 0, end: "max", scrub: 0.3 },
  });
}

function setupScrollRotate(
  gsap: typeof import("gsap").default,
  _ScrollTrigger: ScrollTriggerStatic,
) {
  if (IS_TOUCH) return;
  document.querySelectorAll<HTMLElement>("[data-animate='rotate']").forEach((el) => {
    if (el.dataset.animated === "true") return;
    el.dataset.animated = "true";
    const from = parseFloat(el.dataset.from || "0");
    const by = parseFloat(el.dataset.by || "6");
    gsap.fromTo(
      el,
      { rotation: from },
      {
        rotation: from + by,
        ease: "none",
        scrollTrigger: {
          trigger: el.closest("section") || el,
          start: "top bottom",
          end: "bottom top",
          scrub: 1.2,
        },
      },
    );
  });
}

function setupReveals(
  gsap: typeof import("gsap").default,
  _ScrollTrigger: ScrollTriggerStatic,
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
        { opacity: 0, x: 48 * dir },
        {
          opacity: 1,
          x: 0,
          duration: 0.75,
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
  _ScrollTrigger: ScrollTriggerStatic,
) {
  document.querySelectorAll<HTMLElement>("[data-animate='stagger']").forEach((container) => {
    if (container.dataset.animated === "true") return;
    container.dataset.animated = "true";
    const items = Array.from(container.children) as HTMLElement[];
    if (!items.length) return;
    gsap.fromTo(
      items,
      { opacity: 0, y: 28 },
      {
        opacity: 1,
        y: 0,
        duration: 0.65,
        ease: "power3.out",
        stagger: 0.08,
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

function resetAnimatedFlags() {
  document.querySelectorAll<HTMLElement>("[data-animate]").forEach((el) => {
    delete el.dataset.animated;
  });
}

export async function initMotion() {
  if (typeof window === "undefined") return;

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const path = window.location.pathname;
  const isStaff = /^\/(gm|pos|cocina|salon|reparto|staff|admin)(\/|$)/.test(path);
  const pathChanged = lastPath !== "" && lastPath !== path;

  // Bind global scroll-lock listener once so modals (useModalLock) pause/resume Lenis cleanly.
  if (!(window as any).__cariScrollLockBound) {
    (window as any).__cariScrollLockBound = true;
    window.addEventListener("cari:scroll-lock", ((e: CustomEvent<{ locked?: boolean }>) => {
      const lenisNow = (window as any).__cariLenis as LenisLike | undefined;
      if (!lenisNow) return;
      if (e.detail?.locked) lenisNow.stop?.();
      else lenisNow.start?.();
    }) as EventListener);
  }

  // Staff pages lock the viewport. Lenis from the public site (html.lenis { height: auto })
  // must not survive a ClientRouter swap onto staff routes.
  if (isStaff) {
    destroyMotion();
    lastPath = path;
    return;
  }

  // ClientRouter swap: kill old triggers and show content immediately.
  // Re-running every entrance tween after each nav is what made section
  // changes feel laggy (GSAP import + ScrollTrigger bind on the critical path).
  if (pathChanged) {
    scrollTriggerRef?.getAll().forEach((t) => t.kill());
    cleanupMouse();
    resetAnimatedFlags();
    document.documentElement.classList.remove("cari-motion-ready");
    document.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
      const target = el.dataset.count ?? "";
      el.textContent = `${el.dataset.prefix ?? ""}${target}${el.dataset.suffix ?? ""}`;
    });
    lastPath = path;
    if (reduced || IS_TOUCH) return;
    // Keep Lenis; only re-bind cheap scrub/hero effects when idle.
    scheduleIdleBind(path);
    return;
  }

  lastPath = path;

  if (reduced || IS_TOUCH) {
    // On touch/reduced-motion devices never add cari-motion-ready or GSAP opacity:0 traps
    // (and avoid mutating inline styles on pre-hydrated React islands, which causes hydration mismatch).
    document.documentElement.classList.remove("cari-motion-ready");
    document.querySelectorAll<HTMLElement>("[data-count]").forEach((el) => {
      const target = el.dataset.count ?? "";
      el.textContent = `${el.dataset.prefix ?? ""}${target}${el.dataset.suffix ?? ""}`;
    });
    return;
  }

  // Keep GSAP out of the critical path when the page has nothing to animate.
  if (!document.querySelector("[data-animate]")) return;

  await bindMotionFull();
}

let idleHandle: number | undefined;

function scheduleIdleBind(path: string) {
  if (idleHandle) {
    if (typeof cancelIdleCallback === "function") cancelIdleCallback(idleHandle);
    else window.clearTimeout(idleHandle);
  }
  const run = () => {
    idleHandle = undefined;
    if (window.location.pathname !== path) return;
    void bindMotionLight();
  };
  if (typeof requestIdleCallback === "function") {
    idleHandle = requestIdleCallback(run, { timeout: 500 }) as unknown as number;
  } else {
    idleHandle = window.setTimeout(run, 50) as unknown as number;
  }
}

async function ensureGsap() {
  const [{ default: gsap }, { ScrollTrigger }] = await Promise.all([
    import("gsap"),
    import("gsap/ScrollTrigger"),
  ]);
  gsap.registerPlugin(ScrollTrigger);
  scrollTriggerRef = ScrollTrigger;
  return { gsap, ScrollTrigger };
}

async function ensureLenis(
  _gsap: typeof import("gsap").default,
  ScrollTrigger: typeof import("gsap/ScrollTrigger").ScrollTrigger,
) {
  if (IS_TOUCH || initialized) return;
  try {
    const { default: Lenis } = await import("lenis");
    lenisInstance?.destroy();
    const lenis = new Lenis({
      duration: 0.7,
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    });
    lenisInstance = lenis;
    (window as any).__cariLenis = lenis;
    cancelAnimationFrame(rafId);
    const raf = (time: number) => {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    };
    rafId = requestAnimationFrame(raf);
    lenis.on("scroll", ScrollTrigger.update);

    // In-page anchors (#categorias, menu index) should jump, not ease for 1s.
    if (!(window as any).__cariLenisAnchors) {
      (window as any).__cariLenisAnchors = true;
      document.addEventListener(
        "click",
        (e) => {
          const t = e.target;
          if (!(t instanceof Element)) return;
          const a = t.closest("a[href^='#']") as HTMLAnchorElement | null;
          if (!a || !a.hash || a.origin !== window.location.origin) return;
          if (a.pathname !== window.location.pathname) return;
          const el = document.getElementById(decodeURIComponent(a.hash.slice(1)));
          const lenisNow = (window as any).__cariLenis as
            | { scrollTo: (t: HTMLElement, o?: object) => void }
            | undefined;
          if (!el || !lenisNow?.scrollTo) return;
          e.preventDefault();
          lenisNow.scrollTo(el, { offset: -72, duration: 0.45 });
          history.pushState(null, "", a.hash);
        },
        { capture: true },
      );
    }

    initialized = true;
  } catch {
    // Lenis optional
  }
}

/** First load: full entrance + scrub suite. */
async function bindMotionFull() {
  const { gsap, ScrollTrigger } = await ensureGsap();
  await ensureLenis(gsap, ScrollTrigger);
  if (!IS_TOUCH) {
    document.documentElement.classList.add("cari-motion-ready");
  }

  setupFadeUp(gsap, ScrollTrigger);
  setupParallax(gsap, ScrollTrigger);
  setupHeroZoom(gsap, ScrollTrigger);
  setupHeroExit(gsap, ScrollTrigger);
  setupReveals(gsap, ScrollTrigger);
  setupStagger(gsap, ScrollTrigger);
  setupLines(gsap, ScrollTrigger);
  if (!IS_TOUCH) setupImgReveal(gsap, ScrollTrigger);
  setupCount(gsap, ScrollTrigger);
  setupProgress(gsap, ScrollTrigger);
  setupScrollRotate(gsap, ScrollTrigger);
  setupMouseParallax(gsap);
  setupMagnetic(gsap);
  setupTilt(gsap);

  ScrollTrigger.refresh();
}

/** After ClientRouter swap: only scrub/magnetic — content already visible. */
async function bindMotionLight() {
  if (!document.querySelector("[data-animate]")) return;
  const { gsap, ScrollTrigger } = await ensureGsap();
  await ensureLenis(gsap, ScrollTrigger);

  setupHeroZoom(gsap, ScrollTrigger);
  setupHeroExit(gsap, ScrollTrigger);
  setupParallax(gsap, ScrollTrigger);
  setupProgress(gsap, ScrollTrigger);
  setupMagnetic(gsap);

  ScrollTrigger.refresh();
}

export function destroyMotion() {
  if (idleHandle) {
    if (typeof cancelIdleCallback === "function") cancelIdleCallback(idleHandle);
    else window.clearTimeout(idleHandle);
    idleHandle = undefined;
  }
  cancelAnimationFrame(rafId);
  lenisInstance?.destroy();
  lenisInstance = null;
  if (typeof window !== "undefined") {
    delete (window as any).__cariLenis;
    document.documentElement.classList.remove("lenis", "lenis-smooth", "lenis-stopped", "lenis-scrolling");
  }
  initialized = false;
  cleanupMouse();
  scrollTriggerRef?.getAll().forEach((t) => t.kill());
  scrollTriggerRef = null;
}
