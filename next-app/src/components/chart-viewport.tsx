"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";

export function ChartViewport({ className, children }: { className: string; children: ReactNode }) {
  const viewport = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const region = viewport.current;
    if (region) region.scrollLeft = (region.scrollWidth - region.clientWidth) / 2;
  }, []);

  return <div ref={viewport} className={className} role="region" aria-label="Organization chart with reporting levels" tabIndex={0}>
    {children}
  </div>;
}
