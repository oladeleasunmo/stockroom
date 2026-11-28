import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Empty } from "@/components/ui/Empty";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { monogram } from "@/lib/format";
import { validateCategoryInput } from "@/lib/validation";
import { createCategory, deleteCategory, updateCategory } from "@/lib/workspaceMutations";
import type { Category, StoreData } from "@/types/inventory";
import type { NotifyFn } from "@/types/ui";

interface CategoriesPageProps {
  data: StoreData;
  setData: Dispatch<SetStateAction<StoreData>>;
  notify: NotifyFn;
}

export function CategoriesPage({ data, setData, notify }: CategoriesPageProps) {
  const [modal, setModal] = useState<"new" | { categoryId: string } | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");

  const editingCategory =
    modal && modal !== "new"
      ? (data.categories.find((c) => c.id === modal.categoryId) ?? null)
      : null;

  const open = (item: Category | "new") => {
    setModal(item === "new" ? "new" : { categoryId: item.id });
    setName(item === "new" ? "" : item.name);
    setDescription(item === "new" ? "" : item.description);
    setError("");
  };

  const save = (e: FormEvent) => {
    e.preventDefault();
    const editingId = editingCategory ? editingCategory.id : null;
    const validationError = validateCategoryInput(name, data.categories, editingId);
    if (validationError) return setError(validationError);
    setData((current) =>
      modal === "new"
        ? createCategory(current, { name, description })
        : editingId
          ? updateCategory(current, editingId, { name, description })
          : current,
    );
    setModal(null);
    notify(modal === "new" ? "Category created." : "Category updated.");
  };

  const remove = (category: Category) => {
    const result = deleteCategory(data, category.id);
    if (!result.ok) {
      return notify(
        `Cannot delete ${category.name}: ${result.assignedCount} products are still assigned.`,
        "error",
      );
    }
    setData(result.data);
    notify("Category deleted.");
  };

  return (
    <>
      <PageHeader
        page="categories"
        action={
          <Button icon="plus" onClick={() => open("new")}>
            New category
          </Button>
        }
      />
      <section className="category-list panel">
        {data.categories.length ? (
          <>
            <div className="category-row header">
              <span>Category</span>
              <span>Description</span>
              <span>Products</span>
              <span />
            </div>
            {data.categories.map((category) => {
              const count = data.products.filter((p) => p.categoryId === category.id).length;
              return (
                <div className="category-row" key={category.id}>
                  <span>
                    <i>{monogram(category.name)}</i>
                    <strong>{category.name}</strong>
                  </span>
                  <p>{category.description}</p>
                  <span className="category-count">{count} products</span>
                  <div className="row-actions">
                    <button
                      type="button"
                      onClick={() => open(category)}
                      aria-label={`Edit ${category.name}`}
                    >
                      <Icon name="edit" />
                    </button>
                    <button
                      type="button"
                      onClick={() => remove(category)}
                      aria-label={`Delete ${category.name}`}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                </div>
              );
            })}
          </>
        ) : (
          <Empty
            title="No categories yet"
            text="Create your first category using New category to keep your product catalogue organized."
          />
        )}
      </section>
      {(modal === "new" || editingCategory) && (
        <Modal
          title={modal === "new" ? "Create category" : "Edit category"}
          onClose={() => setModal(null)}
        >
          <form className="modal-form" onSubmit={save}>
            <Field label="Category name" error={error}>
              <input value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </Field>
            <Field label="Description">
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <footer>
              <Button variant="secondary" type="button" onClick={() => setModal(null)}>
                Cancel
              </Button>
              <Button type="submit">Save category</Button>
            </footer>
          </form>
        </Modal>
      )}
    </>
  );
}
