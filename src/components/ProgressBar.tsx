import type { CSSProperties } from "react";

/** Unknown work stays indeterminate; only recorded counters produce a percentage. */
export function ProgressBar({ label, value, max = 100 }: { label: string; value?: number; max?: number }) {
  const limit = Number.isFinite(max) && max > 0 ? max : 1;
  const current = value !== undefined && Number.isFinite(value) ? Math.min(limit, Math.max(0, value)) : undefined;
  const percent = current === undefined ? undefined : Math.round(current / limit * 100);
  return <div className="progress-bar-group">
    <div className="progress-bar-label"><span>{label}</span>{percent !== undefined && <span>{percent}%</span>}</div>
    <div className={`progress-bar-track${current === undefined ? " progress-bar-indeterminate" : ""}`} role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={current}>
      <span className="progress-bar-fill" style={current === undefined ? undefined : { "--progress-scale": current / limit } as CSSProperties} />
    </div>
  </div>;
}
