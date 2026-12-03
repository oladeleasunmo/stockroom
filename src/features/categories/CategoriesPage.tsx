import { useState, type FormEvent } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { monogram } from "@/lib/format";
import { validateCategoryInput } from "@/lib/validation";
import type { Category, StoreData } from "@/types/inventory";
import type { NotifyFn, WorkspaceActions } from "@/types/ui";

interface CategoriesPageProps {
  data: StoreData;
  actions: Pick<WorkspaceActions, "createCategory" | "updateCategory" | "deleteCategory">;
  notify: NotifyFn;
  canManageCategories?: boolean;
}

export function CategoriesPage({
  data,
  actions,
  notify,
  canManageCategories = true,
}: CategoriesPageProps) {
  const [modal, setModal] = useState<"new" | { categoryId: string } | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const editingCategory =
    modal && modal !== "new"
      ? (data.categories.find((c) => c.id === modal.categoryId) ?? null)
      : null;

  const open = (item: Category | "new") => {
    if (!canManageCategories) return;
    setModal(item === "new" ? "new" : { categoryId: item.id });
    setName(item === "new" ? "" : item.name);
    setDescription(item === "new" ? "" : item.description);
    setError("");
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManageCategories || submitting) return;
    const editingId = editingCategory ? editingCategory.id : null;
    const validationError = validateCategoryInput(name, data.categories, editingId);
    if (validationError) return setError(validationError);

    setSubmitting(true);
    try {
      const ok =
        modal === "new"
          ? await actions.createCategory({ name, description })
          : editingId
            ? await actions.updateCategory(editingId, { name, description })
            : false;
      if (ok) {
        setModal(null);
        notify(modal === "new" ? "Category created." : "Category updated.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const activeProducts = data.products.filter((p) => !p.archivedAt);

  const remove = async (category: Category) => {
    if (!canManageCategories || deletingId) return;
    const assignedCount = activeProducts.filter((p) => p.categoryId === category.id).length;
    if (assignedCount > 0) {
      return notify(
        `Cannot delete ${category.name}: ${assignedCount.toLocaleString()} ${assignedCount === 1 ? "product is" : "products are"} still assigned.`,
        "error",
      );
    }
    setDeletingId(category.id);
    try {
      const ok = await actions.deleteCategory(category.id);
      if (ok) {
        notify("Category deleted.");
      }
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <>
      <PageHeader
        page="categories"
        action={
          canManageCategories ? (
            <Button icon="plus" onClick={() => open("new")}>
              New category
            </Button>
          ) : undefined
        }
      />
      <section className="category-list panel">
        {data.categories.length ? (
          <>
            <div className={`category-row header${!canManageCategories ? " readonly" : ""}`}>
              <span>Category</span>
              <span>Description</span>
              <span>Products</span>
              {canManageCategories && <span />}
            </div>
            {data.categories.map((category) => {
              const count = activeProducts.filter((p) => p.categoryId === category.id).length;
              return (
                <div
                  className={`category-row${!canManageCategories ? " readonly" : ""}`}
                  key={category.id}
                >
                  <span>
                    <i>{monogram(category.name)}</i>
                    <strong>{category.name}</strong>
                  </span>
                  <p>{category.description.trim() || "—"}</p>
                  <span className="category-count tabular-nums">
                    {count.toLocaleString()} {count === 1 ? "product" : "products"}
                  </span>
                  {canManageCategories && (
                    <div className="row-actions">
                      <button
                        type="button"
                        disabled={deletingId === category.id}
                        onClick={() => open(category)}
                        aria-label={`Edit ${category.name}`}
                      >
                        <Icon name="edit" />
                      </button>
                      <button
                        type="button"
                        disabled={deletingId === category.id}
                        onClick={() => void remove(category)}
                        aria-label={`Delete ${category.name}`}
                      >
                        <Icon name="trash" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </>
        ) : (
          <Empty
            title="No categories yet"
            text={
              canManageCategories
                ? "Create your first category using New category to keep your product catalogue organized."
                : "No categories are available in this workspace yet."
            }
          />
        )}
      </section>
      {(modal === "new" || editingCategory) && (
        <Modal
          title={modal === "new" ? "Create category" : "Edit category"}
          onClose={() => {
            if (!submitting) setModal(null);
          }}
        >
          <form className="modal-form" onSubmit={(e) => void save(e)}>
            <Field label="Category name" error={error}>
              <input
                value={name}
                disabled={submitting}
                onChange={(e) => setName(e.target.value)}
                autoFocus
              />
            </Field>
            <Field label="Description">
              <textarea
                value={description}
                disabled={submitting}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
            <footer>
              <Button
                variant="secondary"
                type="button"
                disabled={submitting}
                onClick={() => setModal(null)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? "Saving…" : "Save category"}
              </Button>
            </footer>
          </form>
        </Modal>
      )}
    </>
  );
}
