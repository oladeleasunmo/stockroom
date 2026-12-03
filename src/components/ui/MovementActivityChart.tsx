import { useMemo, useState, type ReactNode } from "react";
import { Empty } from "@/components/ui/Empty";
import {
  buildMovementSeries,
  type DateRangeFilter,
  type DateRangePreset,
  type MovementActivityBucket,
  type MovementGranularity,
} from "@/lib/analytics";
import type { StockMovement } from "@/types/inventory";

interface MovementActivityChartProps {
  movements: StockMovement[];
  granularity: MovementGranularity;
  onGranularityChange: (granularity: MovementGranularity) => void;
  range: DateRangeFilter;
  onRangeChange?: (range: DateRangeFilter) => void;
  title?: string;
  subtitle?: string;
  emptyAction?: ReactNode;
}

function formatSigned(value: number): string {
  if (value > 0) return `+${value.toLocaleString()}`;
  if (value < 0) return `−${Math.abs(value).toLocaleString()}`;
  return "0";
}

function getVisibleTickIndices(count: number): Set<number> {
  if (count <= 0) return new Set();
  if (count <= 8) {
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

export function MovementActivityChart({
  movements,
  granularity,
  onGranularityChange,
  range,
  onRangeChange,
  title = "Stock movement activity",
  subtitle = "Incoming receipts vs. outgoing dispatches by reporting period",
  emptyAction,
}: MovementActivityChartProps) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const series = useMemo(
    () =>
      buildMovementSeries(movements, {
        granularity,
        range,
      }),
    [movements, granularity, range],
  );

  const visibleTickIndices = useMemo(
    () => getVisibleTickIndices(series.buckets.length),
    [series.buckets.length],
  );

  const activeBucket: MovementActivityBucket | null = useMemo(() => {
    if (!hoveredKey) return null;
    return series.buckets.find((b) => b.key === hoveredKey) ?? null;
  }, [hoveredKey, series.buckets]);

  const handlePresetChange = (preset: DateRangePreset) => {
    if (!onRangeChange) return;
    if (preset === "custom") {
      const fallbackEnd = series.window.endKey ?? new Date().toISOString().slice(0, 10);
      const fallbackStart = series.window.startKey ?? fallbackEnd;
      onRangeChange({
        preset: "custom",
        startDate: range.startDate ?? fallbackStart,
        endDate: range.endDate ?? fallbackEnd,
      });
      return;
    }
    onRangeChange({ preset });
  };

  const hasChartBars = series.buckets.length > 0 && !series.window.isIncompleteCustomRange;
  const denseColumnLayout = series.buckets.length > 31;

  return (
    <section className="panel chart-panel">
      <div className="panel-head chart-panel-head">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        <div className="chart-controls">
          <div className="segmented compact" role="group" aria-label="Aggregation interval">
            {(["daily", "weekly", "monthly"] as const).map((option) => (
              <button
                key={option}
                type="button"
                className={granularity === option ? "active" : ""}
                onClick={() => onGranularityChange(option)}
              >
                {option === "daily" ? "Daily" : option === "weekly" ? "Weekly" : "Monthly"}
              </button>
            ))}
          </div>
          {onRangeChange && (
            <select
              className="chart-range-select"
              aria-label="Movement date range"
              value={range.preset}
              onChange={(e) => handlePresetChange(e.target.value as DateRangePreset)}
            >
              <option value="today">Today</option>
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="all">All time</option>
              <option value="custom">Custom range</option>
            </select>
          )}
        </div>
      </div>

      <div className="chart-period-bar">
        <span className="chart-period-label">
          Reporting period: <strong>{series.window.periodLabel}</strong>
        </span>
        {onRangeChange && range.preset === "custom" && (
          <div className="custom-date-inputs">
            <label>
              <span>From</span>
              <input
                type="date"
                aria-label="Start date"
                value={range.startDate ?? ""}
                onChange={(e) =>
                  onRangeChange({
                    preset: "custom",
                    startDate: e.target.value,
                    endDate: range.endDate ?? "",
                  })
                }
              />
            </label>
            <label>
              <span>To</span>
              <input
                type="date"
                aria-label="End date"
                value={range.endDate ?? ""}
                onChange={(e) =>
                  onRangeChange({
                    preset: "custom",
                    startDate: range.startDate ?? "",
                    endDate: e.target.value,
                  })
                }
              />
            </label>
          </div>
        )}
      </div>

      {series.window.isIncompleteCustomRange ? (
        <Empty
          compact
          title="Select a valid date range"
          text="Choose both a start and end date to inspect movement activity."
        />
      ) : hasChartBars ? (
        <>
          <div className="movement-kpi-strip">
            <div>
              <span>Movement volume</span>
              <strong>{series.totalVolume.toLocaleString()} units</strong>
              <small>Incoming + outgoing</small>
            </div>
            <div>
              <span>Incoming</span>
              <strong className="tone-in">+{series.incoming.toLocaleString()}</strong>
              <small>
                {series.incomingCount} {series.incomingCount === 1 ? "receipt" : "receipts"}
              </small>
            </div>
            <div>
              <span>Outgoing</span>
              <strong className="tone-out">−{series.outgoing.toLocaleString()}</strong>
              <small>
                {series.outgoingCount} {series.outgoingCount === 1 ? "dispatch" : "dispatches"}
              </small>
            </div>
            <div>
              <span>Net stock change</span>
              <strong
                className={
                  series.netChange > 0
                    ? "tone-positive"
                    : series.netChange < 0
                      ? "tone-negative"
                      : ""
                }
              >
                {formatSigned(series.netChange)} units
              </strong>
              <small>Incoming − outgoing</small>
            </div>
            <div>
              <span>Adjustments</span>
              <strong>{series.adjustmentCount.toLocaleString()}</strong>
              <small>
                {series.adjustmentCount > 0
                  ? `${formatSigned(series.adjustmentNet)} net units (separate)`
                  : "None in period"}
              </small>
            </div>
          </div>

          <div className="chart-inspect-bar" aria-live="polite">
            {activeBucket ? (
              <div className="chart-tooltip-readout">
                <strong>{activeBucket.rangeLabel}</strong>
                <span>
                  Incoming: <b className="tone-in">+{activeBucket.incoming.toLocaleString()}</b>
                </span>
                <span>
                  Outgoing: <b className="tone-out">−{activeBucket.outgoing.toLocaleString()}</b>
                </span>
                <span>
                  Volume: <b>{activeBucket.totalVolume.toLocaleString()}</b>
                </span>
                <span>
                  Net change:{" "}
                  <b
                    className={
                      activeBucket.netChange > 0
                        ? "tone-positive"
                        : activeBucket.netChange < 0
                          ? "tone-negative"
                          : ""
                    }
                  >
                    {formatSigned(activeBucket.netChange)}
                  </b>
                </span>
                {activeBucket.adjustmentCount > 0 && (
                  <span>
                    Adjustments:{" "}
                    <b>
                      {activeBucket.adjustmentCount} ({formatSigned(activeBucket.adjustmentNet)})
                    </b>
                  </span>
                )}
              </div>
            ) : (
              <span className="chart-inspect-hint">
                Hover or focus any period bar to inspect incoming, outgoing, net change, and
                adjustments.
              </span>
            )}
          </div>

          <div className="chart-scroll-wrap">
            <div
              className={`line-chart ${denseColumnLayout ? "dense" : ""}`}
              role="img"
              aria-label={`Stock movement activity (${granularity}) for ${series.window.periodLabel}: ${series.incoming} incoming, ${series.outgoing} outgoing, net change ${formatSigned(series.netChange)}`}
              onMouseLeave={() => setHoveredKey(null)}
            >
              <div className="activity-bars">
                {series.buckets.map((bucket) => {
                  const inHeight =
                    series.maxBucketUnits > 0 ? (bucket.incoming / series.maxBucketUnits) * 100 : 0;
                  const outHeight =
                    series.maxBucketUnits > 0 ? (bucket.outgoing / series.maxBucketUnits) * 100 : 0;
                  const isActive = hoveredKey === bucket.key;
                  const hasActivity = bucket.movementCount > 0;

                  return (
                    <button
                      type="button"
                      className={`activity-col ${isActive ? "is-hovered" : ""} ${hasActivity ? "" : "is-empty"}`}
                      key={bucket.key}
                      onMouseEnter={() => setHoveredKey(bucket.key)}
                      onFocus={() => setHoveredKey(bucket.key)}
                      onBlur={() => setHoveredKey((cur) => (cur === bucket.key ? null : cur))}
                      aria-label={`${bucket.rangeLabel}: ${bucket.incoming} incoming, ${bucket.outgoing} outgoing, net change ${formatSigned(bucket.netChange)}, ${bucket.adjustmentCount} adjustments`}
                    >
                      <div className="activity-pair">
                        <span
                          className="activity-bar incoming"
                          style={{
                            height: bucket.incoming > 0 ? `${Math.max(4, inHeight)}%` : "0%",
                          }}
                        />
                        <span
                          className="activity-bar outgoing"
                          style={{
                            height: bucket.outgoing > 0 ? `${Math.max(4, outHeight)}%` : "0%",
                          }}
                        />
                      </div>
                      {bucket.adjustmentCount > 0 && (
                        <span
                          className="activity-adj-marker"
                          title={`${bucket.adjustmentCount} adjustment(s) (${formatSigned(bucket.adjustmentNet)})`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              <div className="axis">
                {series.buckets.map((bucket, idx) => (
                  <span key={bucket.key}>{visibleTickIndices.has(idx) ? bucket.label : ""}</span>
                ))}
              </div>
            </div>
          </div>

          <div className="chart-legend-row">
            <div className="chart-legend">
              <span>
                <i className="incoming" />
                Incoming receipts
              </span>
              <span>
                <i className="outgoing" />
                Outgoing dispatches
              </span>
              <span>
                <i className="adjustment" />
                Adjustment recorded
              </span>
            </div>
            {(series.hasLimitedHistory || series.isDailyClipped) && (
              <span className="chart-footnote">
                {series.isDailyClipped
                  ? "Daily view shows the latest 180 days; switch to Weekly or Monthly for full history."
                  : "Limited historical data in this window — trends sharpen as more days accumulate."}
              </span>
            )}
          </div>
        </>
      ) : (
        <Empty
          compact
          title="No movements in this period"
          text={`No stock receipts, dispatches, or adjustments were recorded during ${series.window.periodLabel}.`}
          action={emptyAction}
        />
      )}
    </section>
  );
}
