import { useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Empty } from "@/components/ui/Empty";
import { ExportMenu } from "@/components/ui/ExportMenu";
import { Metric } from "@/components/ui/Metric";
import { Status } from "@/components/ui/Status";
import {
  calculateCategoryUnitDistribution,
  calculateMovementSummary,
  calculateStockOverview,
  filterMovementsByRange,
} from "@/lib/analytics";
import { money } from "@/lib/format";
import type { StoreData } from "@/types/inventory";
import type { NotifyFn } from "@/types/ui";

interface ReportsPageProps {
  data: StoreData;
  notify: NotifyFn;
}

export function ReportsPage({ data, notify }: ReportsPageProps) {
  const [range, setRange] = useState("all");
  const filtered = useMemo(
    () => filterMovementsByRange(data.movements, range),
    [data.movements, range],
  );
  const {
    inventoryValue: value,
    totalUnits,
    lowStock: lowProducts,
    outOfStock: outProducts,
    attentionItems: attentionProducts,
  } = useMemo(() => calculateStockOverview(data.products), [data.products]);
  const {
    incoming,
    outgoing,
    incomingCount,
    outgoingCount,
    adjustmentCount,
    totalMoved,
    incomingPct,
  } = useMemo(() => calculateMovementSummary(filtered), [filtered]);
  const { items: categoryUnits, maxUnits: maxCategoryUnits } = useMemo(
    () => calculateCategoryUnitDistribution(data.categories, data.products),
    [data.categories, data.products],
  );

  return (
    <>
      <PageHeader page="reports" action={<ExportMenu data={data} notify={notify} />} />
      <div className="report-filter">
        <span>Reporting period</span>
        <select aria-label="Reporting period" value={range} onChange={(e) => setRange(e.target.value)}>
          <option value="all">All time</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option>
        </select>
      </div>
      <section className="metrics report-metrics">
        <Metric
          label="Inventory valuation"
          value={money(value, data.settings.currency)}
          note={`${totalUnits} units on hand`}
        />
        <Metric
          label="Incoming units"
          value={String(incoming)}
          note={`${incomingCount} receipts`}
          tone="blue"
        />
        <Metric
          label="Outgoing units"
          value={String(outgoing)}
          note={`${outgoingCount} dispatches`}
          tone="amber"
        />
        <Metric
          label="Low-stock items"
          value={String(lowProducts.length)}
          note={`${outProducts.length} out of stock`}
          tone="red"
        />
      </section>
      {data.products.length ? (
        <div className="reports-grid">
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Inventory distribution</h2>
                <p>Units on hand by category</p>
              </div>
            </div>
            {categoryUnits.length ? (
              <div className="bar-report">
                {categoryUnits.map((category) => {
                  const barWidth = maxCategoryUnits > 0 ? (category.units / maxCategoryUnits) * 100 : 0;
                  return (
                    <div key={category.id}>
                      <span>{category.name}</span>
                      <div>
                        <i style={{ width: `${barWidth}%` }} />
                      </div>
                      <strong>{category.units}</strong>
                    </div>
                  );
                })}
              </div>
            ) : (
              <Empty
                compact
                title="No categories available"
                text="Create a category to view unit distribution."
              />
            )}
          </section>
          <section className="panel">
            <div className="panel-head">
              <div>
                <h2>Stock movement summary</h2>
                <p>Activity in the selected period</p>
              </div>
            </div>
            {filtered.length ? (
              <div className="movement-summary">
                <div
                  className="donut"
                  style={{
                    background:
                      totalMoved > 0
                        ? `conic-gradient(#1b59f8 0 ${incomingPct}%, #ff9166 0)`
                        : "#edf0f4",
                  }}
                >
                  <span>
                    <strong>{totalMoved}</strong>
                    <small>units moved</small>
                  </span>
                </div>
                <div>
                  <p>
                    <i className="incoming" />
                    Incoming <strong>{incoming}</strong>
                  </p>
                  <p>
                    <i className="outgoing" />
                    Outgoing <strong>{outgoing}</strong>
                  </p>
                  <p>
                    <i className="adjustment" />
                    Adjustments <strong>{adjustmentCount}</strong>
                  </p>
                </div>
              </div>
            ) : (
              <Empty
                compact
                title="No movements in period"
                text="Try selecting a wider reporting period or record new stock movements."
              />
            )}
          </section>
          <section className="panel low-report">
            <div className="panel-head">
              <div>
                <h2>Low-stock overview</h2>
                <p>Current products at or below reorder level</p>
              </div>
            </div>
            {attentionProducts.length ? (
              attentionProducts.map((p) => (
                <div key={p.id}>
                  <span>
                    <strong>{p.name}</strong>
                    <small>{p.sku}</small>
                  </span>
                  <Status product={p} />
                  <b>
                    {p.quantity} / {p.reorderLevel}
                  </b>
                </div>
              ))
            ) : (
              <Empty
                compact
                title="No items below reorder level"
                text="All current products are stocked above their reorder threshold."
              />
            )}
          </section>
        </div>
      ) : (
        <section className="panel">
          <Empty
            title="No inventory data to report"
            text="Add products on the Products page to generate valuation, distribution, and low-stock reports."
          />
        </section>
      )}
    </>
  );
}
