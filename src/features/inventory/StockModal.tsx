import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { calculateResultingStock, validateStockAdjustment } from "@/lib/validation";
import type { MovementType, Product } from "@/types/inventory";

const DEFAULT_MOVEMENT_TYPES: MovementType[] = ["incoming", "outgoing", "adjustment"];

interface StockModalProps {
  product: Product;
  allowedTypes?: MovementType[];
  onClose: () => void;
  onSave: (
    type: MovementType,
    quantity: number,
    notes: string,
    target?: number,
  ) => void | Promise<void>;
}

export function StockModal({
  product,
  allowedTypes = DEFAULT_MOVEMENT_TYPES,
  onClose,
  onSave,
}: StockModalProps) {
  const [type, setType] = useState<MovementType>(() => allowedTypes[0] ?? "incoming");
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (allowedTypes.length > 0 && !allowedTypes.includes(type)) {
      setType(allowedTypes[0]);
      setError("");
    }
  }, [allowedTypes, type]);

  const resulting = calculateResultingStock(type, product.quantity, quantity);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!allowedTypes.includes(type)) {
      setError("You do not have permission to record this stock movement type.");
      return;
    }
    const validation = validateStockAdjustment(type, quantity, product.quantity, notes);
    if (!validation.ok) return setError(validation.error);
    setSubmitting(true);
    try {
      await onSave(type, quantity, notes.trim(), type === "adjustment" ? quantity : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      title="Update stock"
      subtitle={`${product.name} · ${product.quantity} currently available`}
      onClose={() => {
        if (!submitting) onClose();
      }}
    >
      <form className="modal-form" onSubmit={(e) => void submit(e)}>
        <div className="segmented">
          {allowedTypes.map((item) => (
            <button
              type="button"
              className={type === item ? "active" : ""}
              disabled={submitting}
              onClick={() => {
                setType(item);
                setError("");
              }}
              key={item}
            >
              {item[0].toUpperCase() + item.slice(1)}
            </button>
          ))}
        </div>
        <Field label={type === "adjustment" ? "Set quantity to" : "Quantity"} error={error}>
          <input
            type="number"
            min="0"
            value={quantity}
            disabled={submitting}
            onChange={(e) => {
              const parsed = Number(e.target.value);
              setQuantity(Number.isFinite(parsed) ? parsed : 0);
            }}
            autoFocus
          />
        </Field>
        <div className="stock-preview">
          <span>
            Current stock <strong>{product.quantity}</strong>
          </span>
          <Icon name="chevron" />
          <span>
            Updated stock <strong>{Math.max(0, resulting)}</strong>
          </span>
        </div>
        <Field label="Notes">
          <textarea
            value={notes}
            disabled={submitting}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Why is this stock changing?"
          />
        </Field>
        <footer>
          <Button type="button" variant="secondary" disabled={submitting} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting ? "Recording…" : "Record movement"}
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
