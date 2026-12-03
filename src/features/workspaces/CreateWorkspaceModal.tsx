import { useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { WORKSPACE_CURRENCY_OPTIONS, validateCreateWorkspaceInput } from "@/lib/workspaces";
import type {
  AuthActionResult,
  CreateWorkspaceInput,
  CreateWorkspaceResultData,
} from "@/types/auth";

export function CreateWorkspaceModal({
  submitting,
  serverError,
  onClearError,
  onCreate,
  onClose,
}: {
  submitting: boolean;
  serverError: string | null;
  onClearError: () => void;
  onCreate: (input: CreateWorkspaceInput) => Promise<AuthActionResult<CreateWorkspaceResultData>>;
  onClose: () => void;
}) {
  const [businessName, setBusinessName] = useState("");
  const [businessInfo, setBusinessInfo] = useState("");
  const [currency, setCurrency] = useState("GBP");
  const [fieldErrors, setFieldErrors] = useState<{
    businessName?: string;
    businessInfo?: string;
    currency?: string;
  }>({});
  const [localError, setLocalError] = useState<string | null>(null);
  const submitLockRef = useRef(false);

  const visibleError = localError ?? serverError;

  const handleClose = () => {
    if (submitting || submitLockRef.current) return;
    onClearError();
    onClose();
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || submitLockRef.current) return;

    setLocalError(null);
    onClearError();

    const validation = validateCreateWorkspaceInput({
      businessName,
      businessInfo,
      currency,
    });
    if (
      validation.errors.businessName ||
      validation.errors.businessInfo ||
      validation.errors.currency
    ) {
      setFieldErrors(validation.errors);
      return;
    }

    setFieldErrors({});
    submitLockRef.current = true;
    try {
      const result = await onCreate({
        businessName: validation.businessName,
        businessInfo: validation.businessInfo,
        currency: validation.currency,
      });
      if (!result.ok) {
        setLocalError(result.error);
        return;
      }
      onClose();
    } finally {
      submitLockRef.current = false;
    }
  };

  return (
    <Modal
      title="Create workspace"
      subtitle="Set up a new Stockroom workspace. You will be assigned as its owner."
      onClose={handleClose}
    >
      <form onSubmit={handleSubmit} noValidate>
        <div className="modal-body-stack">
          {visibleError && (
            <div className="inline-alert error" role="alert" aria-live="polite">
              {visibleError}
            </div>
          )}

          <Field label="Business name" error={fieldErrors.businessName}>
            <input
              type="text"
              name="businessName"
              placeholder="Northside Goods"
              maxLength={120}
              value={businessName}
              disabled={submitting}
              autoFocus
              onChange={(event) => {
                setBusinessName(event.target.value);
                if (fieldErrors.businessName) {
                  setFieldErrors((prev) => ({ ...prev, businessName: undefined }));
                }
              }}
            />
          </Field>

          <Field label="Currency preference" error={fieldErrors.currency}>
            <select
              name="currency"
              value={currency}
              disabled={submitting}
              onChange={(event) => {
                setCurrency(event.target.value);
                if (fieldErrors.currency) {
                  setFieldErrors((prev) => ({ ...prev, currency: undefined }));
                }
              }}
            >
              {WORKSPACE_CURRENCY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Business information (optional)" error={fieldErrors.businessInfo}>
            <textarea
              name="businessInfo"
              placeholder="Optional description of your store or warehouse"
              maxLength={1000}
              value={businessInfo}
              disabled={submitting}
              onChange={(event) => {
                setBusinessInfo(event.target.value);
                if (fieldErrors.businessInfo) {
                  setFieldErrors((prev) => ({ ...prev, businessInfo: undefined }));
                }
              }}
            />
          </Field>
        </div>

        <footer className="modal-actions">
          <span />
          <Button type="button" variant="secondary" disabled={submitting} onClick={handleClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={submitting}>
            {submitting ? "Creating workspace…" : "Create workspace"}
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
