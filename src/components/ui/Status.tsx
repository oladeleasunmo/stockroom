import { statusClass, stockStatus } from "@/lib/stock";
import type { Product } from "@/types/inventory";

export function Status({ product }: { product: Product }) {
  const value = stockStatus(product);
  return (
    <span className={`status ${statusClass(value)}`}>
      <i />
      {value}
    </span>
  );
}
