"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";

type Option = { value: string; label: string };
/** Select-only combobox: focus stays on the trigger while arrows explore the list. */
export function StaggeredSelect({ label, value, options, onChange, disabled = false }: { label: string; value: string; options: readonly Option[]; onChange: (value: string) => void; disabled?: boolean }) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const selected = Math.max(0, options.findIndex(option => option.value === value));
  const expanded = open && !disabled;
  useEffect(() => {
    if (!expanded) return;
    const outside = (event: PointerEvent) => { if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [expanded]);
  function choose(index: number) {
    if (options[index]) onChange(options[index].value);
    setOpen(false);
  }
  return <div ref={root} className="staggered-select" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <button type="button" role="combobox" aria-label={label} aria-expanded={expanded} aria-controls={`${id}-list`} aria-haspopup="listbox" aria-activedescendant={expanded ? `${id}-${active}` : undefined} disabled={disabled} className="staggered-select-trigger" onClick={() => { setActive(selected); setOpen(!open); }} onKeyDown={event => {
      if (event.key === "Escape" || event.key === "Tab") { setOpen(false); return; }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setActive(expanded ? (active + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length : selected);
        setOpen(true);
      } else if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (expanded) choose(active); else { setActive(selected); setOpen(true); }
      } else if (expanded && (event.key === "Home" || event.key === "End")) {
        event.preventDefault(); setActive(event.key === "Home" ? 0 : options.length - 1);
      } else if (event.key.length === 1 && /\S/.test(event.key)) {
        const index = options.findIndex(option => option.label.toLowerCase().startsWith(event.key.toLowerCase()));
        if (index >= 0) { setActive(index); setOpen(true); }
      }
    }}><span>{options.find(option => option.value === value)?.label ?? "Choose an option"}</span><span className="wallet-chevron" aria-hidden="true" /></button>
    {expanded && <div role="listbox" aria-label={label} id={`${id}-list`} className="staggered-select-list">{options.map((option, index) => <button type="button" role="option" tabIndex={-1} id={`${id}-${index}`} key={option.value} aria-selected={option.value === value} data-active={active === index} style={{ "--option-index": index } as CSSProperties} onMouseEnter={() => setActive(index)} onMouseDown={event => event.preventDefault()} onClick={() => choose(index)}><span>{option.label}</span><span aria-hidden="true">{option.value === value ? "✓" : ""}</span></button>)}</div>}
  </div>;
}
