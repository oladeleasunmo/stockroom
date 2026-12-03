import { useEffect, useState, type FormEvent } from "react";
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

export function resolveDefaultCategoryIdForCreate(categories: Category[]): string {
  return categories.length === 1 ? categories[0].id : "";
}

interface ProductFormProps {
  product?: Product;
  categories: Category[];
  products: Product[];
  requireCategory?: boolean;
  allowUncategorized?: boolean;
  onSave: (draft: ProductDraft) => boolean | void | Promise<boolean | void>;
  onClose: () => void;
}

export function ProductForm({
  product,
  categories,
  products,
  requireCategory = false,
  allowUncategorized = true,
  onSave,
  onClose,
}: ProductFormProps) {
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
      : { ...blankProduct, categoryId: resolveDefaultCategoryIdForCreate(categories) },
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (product) return;
    setDraft((current) => {
      if (categories.length === 1) {
        const onlyCategoryId = categories[0].id;
        if (!current.categoryId || !categories.some((c) => c.id === current.categoryId)) {
          return { ...current, categoryId: onlyCategoryId };
        }
        return current;
      }
      if (current.categoryId && !categories.some((c) => c.id === current.categoryId)) {
        return { ...current, categoryId: "" };
      }
      return current;
    });
  }, [product, categories]);

  const update = (key: keyof ProductDraft, value: string | number) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const updateNumeric = (
    key: "reorderLevel" | "unitCost" | "sellingPrice" | "quantity",
    raw: string,
  ) => {
    const parsed = Number(raw);
    update(key, Number.isFinite(parsed) ? parsed : 0);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    const normalizedDraft: ProductDraft = {
      ...draft,
      name: draft.name.trim(),
      sku: draft.sku.trim().toUpperCase(),
      categoryId: draft.categoryId.trim(),
    };
    const next = validateProductDraft(normalizedDraft, products, categories, product?.id, {
      requireCategory,
      allowUncategorized,
    });
    setErrors(next);
    if (!Object.keys(next).length) {
      setSubmitting(true);
      try {
        await onSave(normalizedDraft);
      } finally {
        setSubmitting(false);
      }
    }
  };

  const noPermittedCategories = categories.length === 0 && requireCategory && !allowUncategorized;

  return (
    <Modal
      title={product ? "Edit product" : "Add product"}
      subtitle="Manage SKU, category, pricing, and reorder thresholds for this workspace."
      onClose={() => {
        if (!submitting) onClose();
      }}
      size="wide"
    >
      <form onSubmit={(e) => void submit(e)} className="modal-form">
        <div className="form-grid">
          <Field label="Product name" error={errors.name}>
            <input
              value={draft.name}
              onChange={(e) => update("name", e.target.value)}
              placeholder="e.g. Shipping Box — Large"
              disabled={submitting}
              autoFocus
            />
          </Field>
          <Field label="SKU" error={errors.sku}>
            <input
              value={draft.sku}
              onChange={(e) => update("sku", e.target.value)}
              placeholder="e.g. PKG-1201"
              disabled={submitting}
            />
          </Field>
          <Field label="Category" error={errors.categoryId}>
            <select
              value={draft.categoryId}
              onChange={(e) => {
                update("categoryId", e.target.value);
                if (errors.categoryId) {
                  setErrors((current) => {
                    const next = { ...current };
                    delete next.categoryId;
                    return next;
                  });
                }
              }}
              disabled={submitting || noPermittedCategories}
            >
              {categories.length ? (
                <option value="" disabled>
                  Select category
                </option>
              ) : noPermittedCategories ? (
                <option value="" disabled>
                  No permitted categories available
                </option>
              ) : (
                <option value="">Uncategorized</option>
              )}
              {categories.map((category) => (
                <option value={category.id} key={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
            {noPermittedCategories && !errors.categoryId && (
              <small className="field-hint">
                Your account does not have permission to create products in any category.
              </small>
            )}
          </Field>
          <Field label="Reorder level" error={errors.stock}>
            <input
              type="number"
              min="0"
              value={draft.reorderLevel}
              onChange={(e) => updateNumeric("reorderLevel", e.target.value)}
              disabled={submitting}
            />
          </Field>
          <Field label="Unit cost" error={errors.pricing}>
            <input
              type="number"
              min="0"
              step=".01"
              value={draft.unitCost}
              onChange={(e) => updateNumeric("unitCost", e.target.value)}
              disabled={submitting}
            />
          </Field>
          <Field label="Selling price">
            <input
              type="number"
              min="0"
              step=".01"
              value={draft.sellingPrice}
              onChange={(e) => updateNumeric("sellingPrice", e.target.value)}
              disabled={submitting}
            />
          </Field>
          <Field label="Available quantity" error={errors.stock}>
            <input
              type="number"
              min="0"
              value={draft.quantity}
              onChange={(e) => updateNumeric("quantity", e.target.value)}
              disabled={Boolean(product) || submitting}
            />
            {product && (
              <small className="field-hint">
                Update stock quantities from the Inventory screen.
              </small>
            )}
          </Field>
          <Field label="Description">
            <textarea
              value={draft.description}
              onChange={(e) => update("description", e.target.value)}
              placeholder="Short product description"
              disabled={submitting}
            />
          </Field>
        </div>
        <footer>
          <Button type="button" variant="secondary" disabled={submitting} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? "Saving…" : product ? "Save changes" : "Add product"}
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
