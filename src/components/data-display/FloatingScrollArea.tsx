import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * Wraps wide content in a horizontal scroll container and pins a floating horizontal scrollbar to
 * the viewport bottom while the content's own scrollbar is scrolled off-screen — the same UX as
 * `PaginatedTable`. The floating bar's scroll position is kept in sync with the real container both
 * ways. It only appears while the content overflows AND the wrapper straddles the viewport bottom.
 */
export function FloatingScrollArea({ children, className }: { children: ReactNode; className?: string }) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const floatingScrollRef = useRef<HTMLDivElement>(null);
  const [bar, setBar] = useState({ visible: false, left: 0, width: 0, contentWidth: 0 });

  useEffect(() => {
    // Compute directly on each event (a single getBoundingClientRect is cheap) rather than via
    // requestAnimationFrame — rAF is throttled when the tab isn't painting, which would freeze the
    // bar. The functional setBar bails out when nothing changed, so there is no render churn.
    const update = () => {
      const scrollEl = scrollRef.current;
      const wrapperEl = wrapperRef.current;
      if (!scrollEl || !wrapperEl) return;
      const overflowing = scrollEl.scrollWidth > scrollEl.clientWidth + 1;
      const rect = wrapperEl.getBoundingClientRect();
      const vh = window.innerHeight;
      const next = {
        visible: overflowing && rect.top < vh && rect.bottom > vh,
        left: rect.left,
        width: rect.width,
        contentWidth: scrollEl.scrollWidth,
      };
      setBar((prev) =>
        prev.visible === next.visible &&
        prev.left === next.left &&
        prev.width === next.width &&
        prev.contentWidth === next.contentWidth
          ? prev
          : next,
      );
    };

    update();
    // Capture phase so scrolls from the app's inner scroll container (`.main-scroll`) are caught too
    // — scroll events don't bubble, and the page scrolls inside that element rather than the window.
    window.addEventListener("scroll", update, { passive: true, capture: true });
    window.addEventListener("resize", update);
    // Recompute when the content resizes (e.g. async data load changes the table width).
    const ro = new ResizeObserver(update);
    if (scrollRef.current) ro.observe(scrollRef.current);
    return () => {
      window.removeEventListener("scroll", update, { capture: true } as EventListenerOptions);
      window.removeEventListener("resize", update);
      ro.disconnect();
    };
  }, []);

  const syncFromMain = () => {
    const s = scrollRef.current;
    const f = floatingScrollRef.current;
    if (s && f && f.scrollLeft !== s.scrollLeft) f.scrollLeft = s.scrollLeft;
  };
  const syncFromFloating = () => {
    const s = scrollRef.current;
    const f = floatingScrollRef.current;
    if (s && f && s.scrollLeft !== f.scrollLeft) s.scrollLeft = f.scrollLeft;
  };

  return (
    <>
      <div ref={wrapperRef} className={className}>
        <div ref={scrollRef} onScroll={syncFromMain} className="overflow-x-auto">
          {children}
        </div>
      </div>
      {bar.visible && (
        <div
          ref={floatingScrollRef}
          onScroll={syncFromFloating}
          style={{
            position: "fixed",
            bottom: 0,
            left: bar.left,
            width: bar.width,
            height: 16,
            overflowX: "auto",
            overflowY: "hidden",
            zIndex: 30,
          }}
          className="border-t border-border bg-background/80 backdrop-blur-sm"
        >
          <div style={{ width: bar.contentWidth, height: 1 }} />
        </div>
      )}
    </>
  );
}
