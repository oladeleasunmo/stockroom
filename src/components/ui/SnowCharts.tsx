import { useId, useMemo, useState, type ReactNode } from "react";
import { Empty } from "@/components/ui/Empty";
import {
  buildMovementSeries,
  type DateRangeFilter,
  type MovementActivityBucket,
  type MovementGranularity,
} from "@/lib/analytics";
import type { StockMovement } from "@/types/inventory";

interface Point {
  x: number;
  y: number;
}

function formatSigned(value: number): string {
  if (value > 0) return `+${value.toLocaleString()}`;
  if (value < 0) return `−${Math.abs(value).toLocaleString()}`;
  return "0";
}

function formatCompactTick(value: number): string {
  if (value >= 1000) {
    const k = value / 1000;
    return Number.isInteger(k) ? `${k}K` : `${k.toFixed(1)}K`;
  }
  return String(Math.round(value));
}

/**
 * Produces exact 3-interval Y-axis ticks (0, step, 2*step, 3*step) so ticks
 * align evenly without rounding drift across small and large inventory counts.
 */
function buildYScale(rawMax: number): { scaleMax: number; ticks: number[] } {
  const targetStep = Math.max(1, rawMax) / 3;
  const magnitude = 10 ** Math.floor(Math.log10(targetStep));
  const normalized = targetStep / magnitude;
  const niceStepFactor =
    normalized <= 1
      ? 1
      : normalized <= 2
        ? 2
        : normalized <= 2.5
          ? 2.5
          : normalized <= 3
            ? 3
            : normalized <= 4
              ? 4
              : normalized <= 5
                ? 5
                : normalized <= 7.5
                  ? 7.5
                  : 10;
  const step = Math.max(1, Math.ceil(niceStepFactor * magnitude));
  const ticks = [0, step, step * 2, step * 3];
  return { scaleMax: step * 3, ticks };
}

/**
 * Generates a smooth monotone-clamped cubic Bezier SVG path constrained strictly
 * inside the plot area [topY, baselineY] so curves never overshoot grid bounds.
 */
function buildSmoothPath(points: Point[], topY: number, baselineY: number): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const tension = 0.18;
    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = Math.min(baselineY, Math.max(topY, p1.y + (p2.y - p0.y) * tension));
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = Math.min(baselineY, Math.max(topY, p2.y - (p3.y - p1.y) * tension));
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function getVisibleTickIndices(count: number): Set<number> {
  if (count <= 0) return new Set();
  if (count <= 7) {
    return new Set(Array.from({ length: count }, (_, idx) => idx));
  }
  const targetTicks = 7;
  const indices = new Set<number>([0, count - 1]);
  const step = (count - 1) / (targetTicks - 1);
  for (let i = 1; i < targetTicks - 1; i += 1) {
    indices.add(Math.round(i * step));
  }
  return indices;
}

function getTooltipAlignClass(pct: number): string {
  if (pct <= 22) return "align-left";
  if (pct >= 78) return "align-right";
  return "align-center";
}

export function MovementSplineChart({
  movements,
  granularity,
  onGranularityChange,
  range,
  emptyAction,
}: {
  movements: StockMovement[];
  granularity: MovementGranularity;
  onGranularityChange: (g: MovementGranularity) => void;
  range: DateRangeFilter;
  emptyAction?: ReactNode;
}) {
  const gradientId = useId();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const series = useMemo(
    () => buildMovementSeries(movements, { granularity, range }),
    [movements, granularity, range],
  );

  const hasFlowData =
    series.buckets.length > 0 &&
    !series.window.isIncompleteCustomRange &&
    (series.incoming > 0 || series.outgoing > 0);

  const { scaleMax, ticks: yTicks } = useMemo(
    () => buildYScale(series.maxBucketUnits),
    [series.maxBucketUnits],
  );

  const chartW = 620;
  const chartH = 212;
  const padLeft = 38;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 26;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;
  const baselineY = padTop + plotH;

  const { inPoints, outPoints, xCoords } = useMemo(() => {
    const count = series.buckets.length;
    if (count === 0) {
      return { inPoints: [] as Point[], outPoints: [] as Point[], xCoords: [] as number[] };
    }
    const xs = series.buckets.map((_, idx) =>
      count === 1 ? padLeft + plotW / 2 : padLeft + (idx / (count - 1)) * plotW,
    );
    const toY = (val: number) => baselineY - (Math.max(0, val) / scaleMax) * plotH;
    return {
      xCoords: xs,
      inPoints: series.buckets.map((b, i) => ({ x: xs[i], y: toY(b.incoming) })),
      outPoints: series.buckets.map((b, i) => ({ x: xs[i], y: toY(b.outgoing) })),
    };
  }, [series.buckets, scaleMax, baselineY, padLeft, plotW, plotH]);

  const incomingPath = useMemo(
    () => buildSmoothPath(inPoints, padTop, baselineY),
    [inPoints, padTop, baselineY],
  );
  const outgoingPath = useMemo(
    () => buildSmoothPath(outPoints, padTop, baselineY),
    [outPoints, padTop, baselineY],
  );
  const incomingAreaPath = useMemo(() => {
    if (inPoints.length < 2) return "";
    return `${incomingPath} L ${inPoints[inPoints.length - 1].x.toFixed(1)} ${baselineY} L ${inPoints[0].x.toFixed(1)} ${baselineY} Z`;
  }, [incomingPath, inPoints, baselineY]);

  const visibleTicks = useMemo(
    () => getVisibleTickIndices(series.buckets.length),
    [series.buckets.length],
  );

  const activeBucket: MovementActivityBucket | null =
    hoveredIdx !== null ? (series.buckets[hoveredIdx] ?? null) : null;
  const activeXPct =
    hoveredIdx !== null && xCoords[hoveredIdx] !== undefined
      ? (xCoords[hoveredIdx] / chartW) * 100
      : 50;

  return (
    <section className="snow-card snow-chart-card" aria-label="Stock movement flow">
      <div className="snow-chart-head">
        <div className="snow-chart-tabs-group">
          <div className="snow-inline-tabs" role="group" aria-label="Movement interval">
            {(["daily", "weekly", "monthly"] as const).map((option) => (
              <button
                key={option}
                type="button"
                className={granularity === option ? "active" : ""}
                aria-pressed={granularity === option}
                onClick={() => onGranularityChange(option)}
              >
                {option === "daily" ? "Daily" : option === "weekly" ? "Weekly" : "Monthly"}
              </button>
            ))}
          </div>
          <span className="snow-head-divider" aria-hidden="true" />
          <div className="snow-inline-legend">
            <span>
              <i className="dot-in" />
              Incoming
            </span>
            <span>
              <i className="dot-out" />
              Outgoing
            </span>
          </div>
        </div>
        <div className="snow-chart-summary tabular-nums">
          <span>
            {series.window.periodLabel} · Vol {series.totalVolume.toLocaleString()} · Net{" "}
            <strong
              className={
                series.netChange > 0 ? "tone-positive" : series.netChange < 0 ? "tone-negative" : ""
              }
            >
              {formatSigned(series.netChange)}
            </strong>
            {series.adjustmentCount > 0
              ? ` · ${series.adjustmentCount} adj (${formatSigned(series.adjustmentNet)})`
              : ""}
          </span>
        </div>
      </div>

      {hasFlowData ? (
        <div className="snow-spline-wrap" onMouseLeave={() => setHoveredIdx(null)}>
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="snow-spline-svg"
            role="img"
            aria-label={`Stock movement flow (${granularity}) for ${series.window.periodLabel}: ${series.incoming.toLocaleString()} incoming, ${series.outgoing.toLocaleString()} outgoing`}
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity="0.07" />
                <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </defs>

            {yTicks.map((tickValue, idx) => {
              const y = baselineY - (tickValue / scaleMax) * plotH;
              return (
                <g key={idx}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={chartW - padRight}
                    y2={y}
                    className="snow-grid-line"
                  />
                  <text x={padLeft - 8} y={y + 3.5} textAnchor="end" className="snow-axis-text">
                    {formatCompactTick(tickValue)}
                  </text>
                </g>
              );
            })}

            {incomingAreaPath && (
              <path
                d={incomingAreaPath}
                fill={`url(#${gradientId})`}
                className="snow-spline-area"
              />
            )}

            {outgoingPath && <path d={outgoingPath} className="snow-spline-outgoing" />}
            {incomingPath && <path d={incomingPath} className="snow-spline-incoming" />}

            {hoveredIdx !== null && xCoords[hoveredIdx] !== undefined && (
              <g>
                <line
                  x1={xCoords[hoveredIdx]}
                  y1={padTop}
                  x2={xCoords[hoveredIdx]}
                  y2={baselineY}
                  className="snow-hover-guide"
                />
                {outPoints[hoveredIdx] && (
                  <circle
                    cx={outPoints[hoveredIdx].x}
                    cy={outPoints[hoveredIdx].y}
                    r="3.5"
                    className="snow-dot-outgoing"
                  />
                )}
                {inPoints[hoveredIdx] && (
                  <circle
                    cx={inPoints[hoveredIdx].x}
                    cy={inPoints[hoveredIdx].y}
                    r="4"
                    className="snow-dot-incoming"
                  />
                )}
              </g>
            )}

            {series.buckets.map((bucket, idx) => {
              const x = xCoords[idx];
              const count = series.buckets.length;
              const colW = count > 1 ? plotW / count : plotW;
              const textAnchor =
                count > 1 && idx === 0
                  ? "start"
                  : count > 1 && idx === count - 1
                    ? "end"
                    : "middle";
              return (
                <g key={bucket.key}>
                  {visibleTicks.has(idx) && (
                    <text x={x} y={chartH - 6} textAnchor={textAnchor} className="snow-axis-text">
                      {bucket.label}
                    </text>
                  )}
                  <rect
                    x={Math.max(padLeft - 4, x - colW / 2)}
                    y={padTop}
                    width={Math.max(8, colW)}
                    height={plotH}
                    fill="transparent"
                    className="snow-hit-col"
                    tabIndex={0}
                    aria-label={`${bucket.rangeLabel}: ${bucket.incoming.toLocaleString()} incoming, ${bucket.outgoing.toLocaleString()} outgoing, net ${formatSigned(bucket.netChange)}`}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onFocus={() => setHoveredIdx(idx)}
                    onBlur={() => setHoveredIdx((cur) => (cur === idx ? null : cur))}
                  />
                </g>
              );
            })}
          </svg>
          {activeBucket && (
            <div
              className={`snow-chart-tooltip ${getTooltipAlignClass(activeXPct)}`}
              style={{ left: `${Math.min(94, Math.max(6, activeXPct))}%` }}
              role="status"
            >
              <strong>{activeBucket.rangeLabel}</strong>
              <div className="snow-tooltip-metrics tabular-nums">
                <span>
                  <i className="dot-in" />+{activeBucket.incoming.toLocaleString()} in
                </span>
                <span>
                  <i className="dot-out" />−{activeBucket.outgoing.toLocaleString()} out
                </span>
                <span>Net {formatSigned(activeBucket.netChange)}</span>
                {activeBucket.adjustmentCount > 0 && (
                  <span>
                    {activeBucket.adjustmentCount} adj ({formatSigned(activeBucket.adjustmentNet)})
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      ) : series.buckets.length > 0 &&
        !series.window.isIncompleteCustomRange &&
        series.adjustmentCount > 0 ? (
        <Empty
          compact
          title="Only manual adjustments recorded"
          text={`${series.adjustmentCount.toLocaleString()} stock ${series.adjustmentCount === 1 ? "adjustment" : "adjustments"} (${formatSigned(series.adjustmentNet)} net units) recorded during ${series.window.periodLabel}. Incoming receipts and outgoing dispatches will plot here once recorded.`}
          action={emptyAction}
        />
      ) : (
        <Empty
          compact
          title="No movements in this period"
          text={`No stock receipts or dispatches were recorded during ${series.window.periodLabel}.`}
          action={emptyAction}
        />
      )}
    </section>
  );
}

const CAPSULE_COLORS = [
  "var(--snow-bar-1)",
  "var(--snow-bar-2)",
  "var(--snow-bar-3)",
  "var(--snow-bar-4)",
  "var(--snow-bar-5)",
  "var(--snow-bar-6)",
];

export function VerticalCapsuleBarChart({
  title,
  items,
  emptyTitle,
  emptyText,
  formatValue = (v) => v.toLocaleString(),
  onItemClick,
}: {
  title: string;
  items: Array<{ id: string; label: string; value: number; meta?: string }>;
  emptyTitle: string;
  emptyText: string;
  formatValue?: (v: number) => string;
  onItemClick?: (id: string) => void;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const topItems = items.slice(0, 6);
  const maxVal = topItems.reduce((m, item) => Math.max(m, item.value), 0);
  const totalTopVal = topItems.reduce((sum, item) => sum + item.value, 0);
  const { scaleMax, ticks: yTicks } = useMemo(() => buildYScale(maxVal), [maxVal]);

  const chartW = 380;
  const chartH = 196;
  const padLeft = 36;
  const padRight = 10;
  const padTop = 14;
  const padBottom = 28;
  const plotW = chartW - padLeft - padRight;
  const plotH = chartH - padTop - padBottom;
  const baselineY = padTop + plotH;

  const hoveredItem = hoveredIdx !== null ? (topItems[hoveredIdx] ?? null) : null;
  const slotW = topItems.length > 0 ? plotW / topItems.length : plotW;
  const hoveredXPct =
    hoveredIdx !== null ? ((padLeft + slotW * (hoveredIdx + 0.5)) / chartW) * 100 : 50;

  return (
    <section className="snow-card" aria-label={title}>
      <div className="snow-card-head">
        <h2>{title}</h2>
        {hoveredItem && (
          <span className="snow-card-readout tabular-nums">
            {hoveredItem.label}: <strong>{formatValue(hoveredItem.value)}</strong>
          </span>
        )}
      </div>
      {topItems.length > 0 && maxVal > 0 ? (
        <div className="snow-capsule-wrap" onMouseLeave={() => setHoveredIdx(null)}>
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            className="snow-capsule-svg"
            role="img"
            aria-label={title}
          >
            {yTicks.map((tickValue, idx) => {
              const y = baselineY - (tickValue / scaleMax) * plotH;
              return (
                <g key={idx}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={chartW - padRight}
                    y2={y}
                    className="snow-grid-line"
                  />
                  <text x={padLeft - 7} y={y + 3.5} textAnchor="end" className="snow-axis-text">
                    {formatCompactTick(tickValue)}
                  </text>
                </g>
              );
            })}
            {topItems.map((item, idx) => {
              const barW = Math.min(26, Math.max(14, slotW * 0.44));
              const cx = padLeft + slotW * (idx + 0.5);
              const barH = item.value > 0 ? Math.max(6, (item.value / scaleMax) * plotH) : 0;
              const y = baselineY - barH;
              const color = CAPSULE_COLORS[idx % CAPSULE_COLORS.length];
              const isHovered = hoveredIdx === idx;
              const canClick = Boolean(onItemClick && item.id !== "__uncategorized__");
              return (
                <g
                  key={item.id}
                  className={canClick ? "snow-bar-interactive" : undefined}
                  tabIndex={0}
                  aria-label={`${item.label}: ${formatValue(item.value)}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onFocus={() => setHoveredIdx(idx)}
                  onBlur={() => setHoveredIdx((cur) => (cur === idx ? null : cur))}
                  onClick={() => {
                    if (canClick) onItemClick?.(item.id);
                  }}
                  onKeyDown={(e) => {
                    if (canClick && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      onItemClick?.(item.id);
                    }
                  }}
                >
                  <rect
                    x={padLeft + slotW * idx}
                    y={padTop}
                    width={slotW}
                    height={plotH}
                    fill="transparent"
                  />
                  <rect
                    x={cx - barW / 2}
                    y={y}
                    width={barW}
                    height={barH}
                    rx={6}
                    fill={color}
                    opacity={hoveredIdx === null || isHovered ? 1 : 0.42}
                    style={{ transition: "opacity 150ms ease" }}
                  />
                  <text x={cx} y={chartH - 7} textAnchor="middle" className="snow-axis-text">
                    {item.label.length > 9 ? `${item.label.slice(0, 8)}…` : item.label}
                  </text>
                </g>
              );
            })}
          </svg>
          {hoveredItem && (
            <div
              className={`snow-chart-tooltip ${getTooltipAlignClass(hoveredXPct)}`}
              style={{ left: `${Math.min(92, Math.max(8, hoveredXPct))}%` }}
              role="status"
            >
              <strong>{hoveredItem.label}</strong>
              <div className="snow-tooltip-metrics tabular-nums">
                <span>{formatValue(hoveredItem.value)}</span>
                {totalTopVal > 0 && (
                  <span>{((hoveredItem.value / totalTopVal) * 100).toFixed(1)}%</span>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <Empty compact title={emptyTitle} text={emptyText} />
      )}
    </section>
  );
}

export function DonutBreakdownChart({
  title,
  segments,
  emptyTitle,
  emptyText,
  unitLabel = "SKUs",
}: {
  title: string;
  segments: Array<{ id: string; label: string; value: number; color: string }>;
  emptyTitle: string;
  emptyText: string;
  unitLabel?: string;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const total = segments.reduce((sum, s) => sum + s.value, 0);
  const nonZero = segments.filter((s) => s.value > 0);

  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const gapPx = nonZero.length > 1 ? 3 : 0;

  let cumulativeOffset = 0;
  const arcs = nonZero.map((seg) => {
    const fraction = seg.value / total;
    const rawLen = fraction * circumference;
    const drawLen = Math.max(2, rawLen - gapPx);
    const arc = {
      ...seg,
      pct: fraction * 100,
      dashArray: `${drawLen} ${circumference - drawLen}`,
      dashOffset: -cumulativeOffset,
    };
    cumulativeOffset += rawLen;
    return arc;
  });

  const hoveredArc = hoveredId ? (arcs.find((a) => a.id === hoveredId) ?? null) : null;
  const hoveredSeg = hoveredId ? (segments.find((s) => s.id === hoveredId) ?? null) : null;
  const activePct = hoveredArc ? hoveredArc.pct : hoveredSeg ? 0 : null;

  return (
    <section className="snow-card" aria-label={title}>
      <div className="snow-card-head">
        <h2>{title}</h2>
        {hoveredSeg && (
          <span className="snow-card-readout tabular-nums">
            {hoveredSeg.label}:{" "}
            <strong>
              {hoveredSeg.value.toLocaleString()} {unitLabel}
            </strong>
          </span>
        )}
      </div>
      {total > 0 ? (
        <div className="snow-donut-layout" onMouseLeave={() => setHoveredId(null)}>
          <div className="snow-donut-wrap">
            <svg viewBox="0 0 124 124" className="snow-donut-svg" role="img" aria-label={title}>
              <g transform="rotate(-90 62 62)">
                {arcs.map((arc) => (
                  <circle
                    key={arc.id}
                    cx="62"
                    cy="62"
                    r={radius}
                    fill="none"
                    stroke={arc.color}
                    strokeWidth="20"
                    strokeDasharray={arc.dashArray}
                    strokeDashoffset={arc.dashOffset}
                    opacity={hoveredId === null || hoveredId === arc.id ? 1 : 0.36}
                    style={{ transition: "opacity 150ms ease", cursor: "pointer" }}
                    tabIndex={0}
                    aria-label={`${arc.label}: ${arc.value.toLocaleString()} ${unitLabel} (${arc.pct.toFixed(1)}%)`}
                    onMouseEnter={() => setHoveredId(arc.id)}
                    onFocus={() => setHoveredId(arc.id)}
                    onBlur={() => setHoveredId((cur) => (cur === arc.id ? null : cur))}
                  />
                ))}
              </g>
            </svg>
            {hoveredSeg && activePct !== null && (
              <div className="snow-donut-center tabular-nums">
                <strong>{activePct.toFixed(1)}%</strong>
                <span>{hoveredSeg.value.toLocaleString()}</span>
              </div>
            )}
          </div>
          <div className="snow-donut-legend">
            {segments.map((seg) => {
              const pct = total > 0 ? (seg.value / total) * 100 : 0;
              return (
                <button
                  type="button"
                  key={seg.id}
                  className={`snow-donut-row${hoveredId === seg.id ? " active" : ""}`}
                  onMouseEnter={() => setHoveredId(seg.id)}
                  onFocus={() => setHoveredId(seg.id)}
                  onBlur={() => setHoveredId((cur) => (cur === seg.id ? null : cur))}
                >
                  <span>
                    <i style={{ background: seg.color }} />
                    {seg.label}
                  </span>
                  <strong className="tabular-nums">{pct.toFixed(1)}%</strong>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <Empty compact title={emptyTitle} text={emptyText} />
      )}
    </section>
  );
}
