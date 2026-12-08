import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { filterMovementsByRange, resolveQueryDateBounds } from "@/lib/analytics";
import { dateTime, getProductDisplay, monogram } from "@/lib/format";
import type { MovementCursor, MovementQueryOptions } from "@/lib/inventoryApi";
import type { AuthActionResult } from "@/types/auth";
import type { StoreData, StockMovement } from "@/types/inventory";

export type FetchMovementsPageFn = (options?: MovementQueryOptions) => Promise<
  AuthActionResult<{
    movements: StockMovement[];
    nextCursor: MovementCursor | null;
    hasMore: boolean;
  }>
>;

interface MovementsPageProps {
  data: StoreData;
  workspaceId?: string;
  isCloudMode?: boolean;
  totalMovementCount?: number | null;
  fetchMovementsPage?: FetchMovementsPageFn;
}

const CLOUD_PAGE_SIZE = 50;
const LOCAL_PER_PAGE = 15;

export function MovementsPage({
  data,
  workspaceId,
  isCloudMode,
  totalMovementCount = null,
  fetchMovementsPage,
}: MovementsPageProps) {
  const [type, setType] = useState("all");
  const [productId, setProductId] = useState("all");
  const [range, setRange] = useState("all");
  const [localPage, setLocalPage] = useState(1);

  const [cloudMovements, setCloudMovements] = useState<StockMovement[]>([]);
  const [nextCursor, setNextCursor] = useState<MovementCursor | null>(null);
  const [cloudHasMore, setCloudHasMore] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(Boolean(isCloudMode));
  const [loadingMore, setLoadingMore] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);

  const requestSeqRef = useRef(0);
  const loadingMoreRef = useRef(false);

  const queryBounds = useMemo(() => resolveQueryDateBounds(range), [range]);
  const isUnfiltered = type === "all" && productId === "all" && range === "all";

  useEffect(() => {
    const reqSeq = ++requestSeqRef.current;
    loadingMoreRef.current = false;
    setLoadingMore(false);

    if (!isCloudMode) {
      setCloudMovements([]);
      setNextCursor(null);
      setCloudHasMore(false);
      setLoadingInitial(false);
      setCloudError(null);
      return;
    }

    if (!workspaceId || !fetchMovementsPage) {
      setCloudMovements([]);
      setNextCursor(null);
      setCloudHasMore(false);
      setLoadingInitial(false);
      setCloudError("Workspace connection is unavailable.");
      return;
    }

    let active = true;
    setCloudMovements([]);
    setNextCursor(null);
    setCloudHasMore(false);
    setLoadingInitial(true);
    setCloudError(null);

    void (async () => {
      const res = await fetchMovementsPage({
        pageSize: CLOUD_PAGE_SIZE,
        type: type === "all" ? undefined : type,
        productId: productId === "all" ? undefined : productId,
        startDate: queryBounds.startIso,
        endDateExclusive: queryBounds.endExclusiveIso,
      });

      if (!active || requestSeqRef.current !== reqSeq) return;

      if (res.ok) {
        setCloudMovements(res.data.movements);
        setNextCursor(res.data.nextCursor);
        setCloudHasMore(res.data.hasMore);
        setCloudError(null);
      } else {
        setCloudMovements([]);
        setNextCursor(null);
        setCloudHasMore(false);
        setCloudError(res.error ?? "Unable to load stock movements.");
      }
      setLoadingInitial(false);
    })();

    return () => {
      active = false;
    };
  }, [
    isCloudMode,
    workspaceId,
    fetchMovementsPage,
    type,
    productId,
    queryBounds.startIso,
    queryBounds.endExclusiveIso,
    retrySeq,
  ]);

  const handleLoadMore = useCallback(async () => {
    if (!isCloudMode || !fetchMovementsPage || !workspaceId) return;
    if (loadingMoreRef.current || !cloudHasMore || !nextCursor) return;

    const reqSeq = requestSeqRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setCloudError(null);

    try {
      const res = await fetchMovementsPage({
        pageSize: CLOUD_PAGE_SIZE,
        cursor: nextCursor,
        type: type === "all" ? undefined : type,
        productId: productId === "all" ? undefined : productId,
        startDate: queryBounds.startIso,
        endDateExclusive: queryBounds.endExclusiveIso,
      });

      if (requestSeqRef.current !== reqSeq) return;

      if (res.ok) {
        setCloudMovements((current) => {
          const seenIds = new Set(current.map((m) => m.id));
          const appended = res.data.movements.filter((m) => {
            if (seenIds.has(m.id)) return false;
            seenIds.add(m.id);
            return true;
          });
          return [...current, ...appended];
        });
        setNextCursor(res.data.nextCursor);
        setCloudHasMore(res.data.hasMore);
      } else {
        setCloudError(res.error ?? "Unable to load more stock movements.");
      }
    } finally {
      if (requestSeqRef.current === reqSeq) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [
    isCloudMode,
    fetchMovementsPage,
    workspaceId,
    cloudHasMore,
    nextCursor,
    type,
    productId,
    queryBounds.startIso,
    queryBounds.endExclusiveIso,
  ]);

  const handleRetry = () => {
    if (cloudMovements.length > 0 && cloudHasMore && nextCursor) {
      void handleLoadMore();
      return;
    }
    setRetrySeq((seq) => seq + 1);
  };

  const localFiltered = useMemo(() => {
    if (isCloudMode) return [];
    return filterMovementsByRange(data.movements, range).filter(
      (movement) =>
        (type === "all" || movement.type === type) &&
        (productId === "all" || movement.productId === productId),
    );
  }, [isCloudMode, data.movements, range, type, productId]);

  const totalLocalPages = Math.max(1, Math.ceil(localFiltered.length / LOCAL_PER_PAGE));
  const currentLocalPage = Math.min(localPage, totalLocalPages);

  useEffect(() => {
    if (!isCloudMode) setLocalPage(1);
  }, [type, productId, range, isCloudMode]);

  useEffect(() => {
    if (localPage > totalLocalPages) setLocalPage(totalLocalPages);
  }, [localPage, totalLocalPages]);

  const visible = isCloudMode
    ? cloudMovements
    : localFiltered.slice(
        (currentLocalPage - 1) * LOCAL_PER_PAGE,
        currentLocalPage * LOCAL_PER_PAGE,
      );

  const toolbarSummary = useMemo(() => {
    if (!isCloudMode) {
      return `${localFiltered.length.toLocaleString()} ${localFiltered.length === 1 ? "movement" : "movements"}`;
    }
    if (loadingInitial) {
      return "Loading movements…";
    }
    if (cloudError && cloudMovements.length === 0) {
      return "Unable to load movements";
    }
    if (isUnfiltered && typeof totalMovementCount === "number") {
      if (cloudHasMore) {
        return `${cloudMovements.length.toLocaleString()} loaded of ${totalMovementCount.toLocaleString()} movements`;
      }
      return `${totalMovementCount.toLocaleString()} ${totalMovementCount === 1 ? "movement" : "movements"}`;
    }
    if (cloudHasMore) {
      return `${cloudMovements.length.toLocaleString()} loaded (more available)`;
    }
    return `${cloudMovements.length.toLocaleString()} matching ${cloudMovements.length === 1 ? "movement" : "movements"}`;
  }, [
    isCloudMode,
    localFiltered.length,
    loadingInitial,
    cloudError,
    cloudMovements.length,
    isUnfiltered,
    totalMovementCount,
    cloudHasMore,
  ]);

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
          <span className="toolbar-note tabular-nums">{toolbarSummary}</span>
        </div>

        {isCloudMode && cloudError && (
          <div className="inline-alert error" role="alert" style={{ margin: "0 1rem 1rem" }}>
            <span>{cloudError}</span>
            <Button type="button" variant="secondary" icon="refresh" onClick={handleRetry}>
              Retry
            </Button>
          </div>
        )}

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

            {isCloudMode && cloudHasMore && (
              <div
                style={{
                  padding: "0.75rem 1rem",
                  textAlign: "center",
                  borderTop: "1px solid var(--border)",
                }}
              >
                <Button
                  type="button"
                  variant="secondary"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMore()}
                >
                  {loadingMore ? "Loading more movements..." : "Load more movements"}
                </Button>
              </div>
            )}

            {isCloudMode && !cloudHasMore && !loadingInitial && !cloudError && (
              <div
                role="status"
                style={{
                  padding: "0.75rem 1rem",
                  textAlign: "center",
                  borderTop: "1px solid var(--border)",
                  color: "var(--muted)",
                  fontSize: "0.875rem",
                }}
              >
                End of movement history ({cloudMovements.length.toLocaleString()}{" "}
                {cloudMovements.length === 1 ? "record" : "records"} loaded)
              </div>
            )}

            {!isCloudMode && localFiltered.length > LOCAL_PER_PAGE && (
              <div className="pagination">
                <span>
                  Showing {((currentLocalPage - 1) * LOCAL_PER_PAGE + 1).toLocaleString()}–
                  {Math.min(
                    currentLocalPage * LOCAL_PER_PAGE,
                    localFiltered.length,
                  ).toLocaleString()}{" "}
                  of {localFiltered.length.toLocaleString()}
                </span>
                <div>
                  <Button
                    variant="secondary"
                    disabled={currentLocalPage === 1}
                    onClick={() => setLocalPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <span>
                    {currentLocalPage} / {totalLocalPages}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={currentLocalPage >= totalLocalPages}
                    onClick={() => setLocalPage((p) => Math.min(totalLocalPages, p + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : isCloudMode && cloudError ? null : (
          <Empty
            title={
              isCloudMode && loadingInitial
                ? "Loading movements..."
                : !isUnfiltered || (!isCloudMode && data.movements.length > 0)
                  ? "No movements found"
                  : "No stock movements yet"
            }
            text={
              isCloudMode && loadingInitial
                ? "Please wait while stock movements are retrieved."
                : !isUnfiltered || (!isCloudMode && data.movements.length > 0)
                  ? "Adjust the filters to see more inventory activity."
                  : "Record stock changes on the Inventory page to build an activity log."
            }
          />
        )}
      </section>
    </>
  );
}
