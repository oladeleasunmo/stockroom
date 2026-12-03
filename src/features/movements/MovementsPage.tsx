import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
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
  const [page, setPage] = useState(1);

  const perPage = 15;

  const filtered = useMemo(
    () =>
      filterMovementsByRange(data.movements, range).filter(
        (movement) =>
          (type === "all" || movement.type === type) &&
          (productId === "all" || movement.productId === productId),
      ),
    [data.movements, range, type, productId],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
  const currentPage = Math.min(page, totalPages);

  useEffect(() => setPage(1), [type, productId, range]);
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const visible = filtered.slice((currentPage - 1) * perPage, currentPage * perPage);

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
            <option value="today">Today</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
          <span className="toolbar-note tabular-nums">
            {filtered.length.toLocaleString()} {filtered.length === 1 ? "movement" : "movements"}
          </span>
        </div>
        {visible.length ? (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Type</th>
                    <th className="num-col">Quantity</th>
                    <th className="num-col">Previous</th>
                    <th className="num-col">Updated</th>
                    <th>Date</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((movement) => {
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
                        <td className="num-col mono tabular-nums">
                          <strong>
                            {movement.type === "outgoing"
                              ? "−"
                              : movement.type === "incoming"
                                ? "+"
                                : movement.quantity > 0
                                  ? "+"
                                  : movement.quantity < 0
                                    ? "−"
                                    : ""}
                            {Math.abs(movement.quantity).toLocaleString()}
                          </strong>
                        </td>
                        <td className="num-col mono tabular-nums">
                          {movement.previousStock.toLocaleString()}
                        </td>
                        <td className="num-col mono tabular-nums">
                          {movement.updatedStock.toLocaleString()}
                        </td>
                        <td className="tabular-nums">{dateTime(movement.date)}</td>
                        <td className="notes-cell">{movement.notes || "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {filtered.length > perPage && (
              <div className="pagination">
                <span>
                  Showing {((currentPage - 1) * perPage + 1).toLocaleString()}–
                  {Math.min(currentPage * perPage, filtered.length).toLocaleString()} of{" "}
                  {filtered.length.toLocaleString()}
                </span>
                <div>
                  <Button
                    variant="secondary"
                    disabled={currentPage === 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <span>
                    {currentPage} / {totalPages}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={currentPage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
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
