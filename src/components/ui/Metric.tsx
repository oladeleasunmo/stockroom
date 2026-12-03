import { Icon } from "@/components/ui/Icon";

export function Metric({
  label,
  value,
  note,
  variant = "default",
  trend,
  tone,
}: {
  label: string;
  value: string;
  note: string;
  variant?: "default" | "blue" | "indigo";
  trend?: "up" | "down";
  tone?: "amber" | "red";
}) {
  const variantClass =
    variant === "blue" ? "pastel-blue" : variant === "indigo" ? "pastel-indigo" : "";
  return (
    <article className={`metric ${variantClass}`.trim()}>
      <div className="metric-head">
        <p>{label}</p>
        {tone && <span className={`metric-tone-dot ${tone}`} aria-hidden="true" />}
      </div>
      <div className="metric-row">
        <strong className="tabular-nums">{value}</strong>
        <span className="metric-inline-meta tabular-nums">
          <span>{note}</span>
          {trend && (
            <Icon name={trend === "up" ? "trendUp" : "trendDown"} className="metric-trend-icon" />
          )}
        </span>
      </div>
    </article>
  );
}
