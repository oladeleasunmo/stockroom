import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Empty } from "@/components/ui/Empty";
import { filterMovementsByRange } from "@/lib/analytics";
import { dateTime, getProductDisplay, monogram } from "@/lib/format";
import type { StoreData } from "@/types/inventory";

interface MovementsPageProps {
  data: StoreData;
}

export function MovementsPage({ data }: MovementsPageProps) {
  const [type, setType] = useState("all");
  const [productId, setProductId] = useState("all");
  const [range, setRange] = useState("all");

  const filtered = filterMovementsByRange(data.movements, range).filter(
    (movement) =>
      (type === "all" || movement.type === type) &&
      (productId === "all" || movement.productId === productId),
  );

  return (
    <>
      <PageHeader page="movements" />
      <section className="table-panel">
        <div className="toolbar">
          <select
            aria-label="Filter by movement type"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="all">All movement types</option>
            <option value="incoming">Incoming</option>
            <option value="outgoing">Outgoing</option>
            <option value="adjustment">Adjustment</option>
          </select>
          <select
            aria-label="Filter by product"
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
          >
            <option value="all">All products</option>
            {data.products.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by date range"
            value={range}
            onChange={(e) => setRange(e.target.value)}
          >
            <option value="all">All dates</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
          <span className="toolbar-note">{filtered.length} movements</span>
        </div>
        {filtered.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Type</th>
                  <th>Quantity</th>
                  <th>Previous</th>
                  <th>Updated</th>
                  <th>Date</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((movement) => {
                  const { name: productName, sku: productSku } = getProductDisplay(
                    data.products,
                    movement.productId,
                  );
                  return (
                    <tr key={movement.id}>
                      <td>
                        <div className="product-cell">
                          <div className="product-monogram">{monogram(productName)}</div>
                          <span>
                            <strong>{productName}</strong>
                            <small>{productSku}</small>
                          </span>
                        </div>
                      </td>
                      <td>
                        <span className={`movement-type ${movement.type}`}>{movement.type}</span>
                      </td>
                      <td>
                        <strong>
                          {movement.type === "outgoing"
                            ? "−"
                            : movement.type === "incoming"
                              ? "+"
                              : ""}
                          {Math.abs(movement.quantity)}
                        </strong>
                      </td>
                      <td>{movement.previousStock}</td>
                      <td>{movement.updatedStock}</td>
                      <td>{dateTime(movement.date)}</td>
                      <td className="notes-cell">{movement.notes}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title={data.movements.length ? "No movements found" : "No stock movements yet"}
            text={
              data.movements.length
                ? "Adjust the filters to see more inventory activity."
                : "Record stock changes on the Inventory page to build an activity log."
            }
          />
        )}
      </section>
    </>
  );
}
