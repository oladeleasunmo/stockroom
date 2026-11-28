import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { calculateResultingStock, validateStockAdjustment } from "@/lib/validation";
import type { MovementType, Product } from "@/types/inventory";

interface StockModalProps {
  product: Product;
  onClose: () => void;
  onSave: (type: MovementType, quantity: number, notes: string, target?: number) => void;
}

export function StockModal({ product, onClose, onSave }: StockModalProps) {
  const [type, setType] = useState<MovementType>("incoming");
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");

  const resulting = calculateResultingStock(type, product.quantity, quantity);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const validation = validateStockAdjustment(type, quantity, product.quantity, notes);
    if (!validation.ok) return setError(validation.error);
    onSave(type, quantity, notes.trim(), type === "adjustment" ? quantity : undefined);
  };

  return (
    <Modal
      title="Update stock"
      subtitle={`${product.name} · ${product.quantity} currently available`}
      onClose={onClose}
    >
      <form className="modal-form" onSubmit={submit}>
        <div className="segmented">
          {(["incoming", "outgoing", "adjustment"] satisfies MovementType[]).map((item) => (
            <button
              type="button"
              className={type === item ? "active" : ""}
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
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Why is this stock changing?"
          />
        </Field>
        <footer>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Record movement</Button>
        </footer>
      </form>
    </Modal>
  );
}
