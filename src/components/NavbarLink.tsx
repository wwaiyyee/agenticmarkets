"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/** A bounded letter swap; the real label stays stable for layout and assistive tools. */
export function NavbarLink({ href, label, active }: { href: string; label: string; active: boolean }) {
  const [display, setDisplay] = useState(label);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  function stop() {
    if (timer.current !== null) clearInterval(timer.current);
    timer.current = null;
    setDisplay(label);
  }
  function start() {
    stop();
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
    timer.current = setInterval(() => {
      frame += 1;
      if (frame >= 10) { stop(); return; }
      const settled = Math.floor(frame / 10 * label.length);
      setDisplay([...label].map((letter, index) => index < settled || letter === " " ? letter : letters[Math.floor(Math.random() * letters.length)]).join(""));
    }, 30);
  }
  useEffect(() => () => { if (timer.current !== null) clearInterval(timer.current); }, []);
  return <Link href={href} aria-label={label} aria-current={active ? "page" : undefined} onMouseEnter={start} onMouseLeave={stop} onFocus={start} onBlur={stop} onClick={stop}>
    <span className="nav-label" aria-hidden="true"><span className="nav-label-size">{label}</span><span className="nav-label-animation">{display}</span></span>
  </Link>;
}
