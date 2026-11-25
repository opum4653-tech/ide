 





import { useEffect, useState } from "react";

function readViewportWidth(): number {
  if (typeof window === "undefined") return 1280;
  const vw = window.innerWidth;
  return Number.isFinite(vw) && vw > 0 ? vw : 1280;
}

export function useViewportWidth(): number {
  const [width, setWidth] = useState(readViewportWidth);
  useEffect(() => {
    const onResize = () => setWidth(readViewportWidth());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return width;
}
