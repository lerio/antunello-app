import { useCallback, useEffect, useState } from "react";

/**
 * Tracks whether the page is scrolled far enough down to offer a
 * "scroll to top" button, and provides the smooth scroll itself.
 */
export function useScrollToTop(threshold = 300) {
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const handleScroll = () => setShowScrollTop(globalThis.scrollY > threshold);

    globalThis.addEventListener("scroll", handleScroll);
    return () => globalThis.removeEventListener("scroll", handleScroll);
  }, [threshold]);

  const scrollToTop = useCallback(() => {
    globalThis.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  return { showScrollTop, scrollToTop };
}
