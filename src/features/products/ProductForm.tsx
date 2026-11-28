import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { validateProductDraft } from "@/lib/validation";
import type { Category, Product } from "@/types/inventory";
import type { ProductDraft } from "@/types/ui";

const blankProduct: ProductDraft = {
  name: "",
  sku: "",
  categoryId: "",
  description: "",
  unitCost: 0,
  sellingPrice: 0,
  quantity: 0,
  reorderLevel: 0,
};

interface ProductFormProps {
  product?: Product;
  categories: Category[];
  products: Product[];
  onSave: (draft: ProductDraft) => void;
  onClose: () => void;
}

export function ProductForm({ product, categories, products, onSave, onClose }: ProductFormProps) {
  const [draft, setDraft] = useState<ProductDraft>(
    product
      ? {
          name: product.name,
          sku: product.sku,
          categoryId: product.categoryId,
          description: product.description,
          unitCost: product.unitCost,
          sellingPrice: product.sellingPrice,
          quantity: product.quantity,
          reorderLevel: product.reorderLevel,
        }
      : { ...blankProduct, categoryId: categories[0]?.id || "" },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const update = (key: keyof ProductDraft, value: string | number) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const updateNumeric = (key: "reorderLevel" | "unitCost" | "sellingPrice" | "quantity", raw: string) => {
    const parsed = Number(raw);
    update(key, Number.isFinite(parsed) ? parsed : 0);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = validateProductDraft(draft, products, categories, product?.id);
    setErrors(next);
    if (!Object.keys(next).length) {
      onSave({ ...draft, name: draft.name.trim(), sku: draft.sku.trim().toUpperCase() });
    }
  };

  return (
    <Modal
      title={product ? "Edit product" : "Add product"}
      subtitle="Product details are stored locally in this workspace."
      onClose={onClose}
      size="wide"
    >
      <form onSubmit={submit} className="modal-form">
        <div className="form-grid">
          <Field label="Product name" error={errors.name}>
            <input
              value={draft.name}
              onChange={(e) => update("name", e.target.value)}
              placeholder="e.g. Shipping Box — Large"
              autoFocus
            />
          </Field>
          <Field label="SKU" error={errors.sku}>
            <input
              value={draft.sku}
              onChange={(e) => update("sku", e.target.value)}
              placeholder="e.g. PKG-1201"
            />
          </Field>
          <Field label="Category" error={errors.categoryId}>
            <select value={draft.categoryId} onChange={(e) => update("categoryId", e.target.value)}>
              {!categories.length && <option value="">Uncategorized</option>}
              {categories.map((category) => (
                <option value={category.id} key={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Reorder level" error={errors.stock}>
            <input
              type="number"
              min="0"
              value={draft.reorderLevel}
              onChange={(e) => updateNumeric("reorderLevel", e.target.value)}
            />
          </Field>
          <Field label="Unit cost" error={errors.pricing}>
            <input
              type="number"
              min="0"
              step=".01"
              value={draft.unitCost}
              onChange={(e) => updateNumeric("unitCost", e.target.value)}
            />
          </Field>
          <Field label="Selling price">
            <input
              type="number"
              min="0"
              step=".01"
              value={draft.sellingPrice}
              onChange={(e) => updateNumeric("sellingPrice", e.target.value)}
            />
          </Field>
          <Field label="Available quantity" error={errors.stock}>
            <input
              type="number"
              min="0"
              value={draft.quantity}
              onChange={(e) => updateNumeric("quantity", e.target.value)}
              disabled={Boolean(product)}
            />
          </Field>
          <Field label="Description">
            <textarea
              value={draft.description}
              onChange={(e) => update("description", e.target.value)}
              placeholder="Short product description"
            />
          </Field>
        </div>
        <footer>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">{product ? "Save changes" : "Add product"}</Button>
        </footer>
      </form>
    </Modal>
  );
}
