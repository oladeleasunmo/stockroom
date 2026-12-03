import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import {
  WORKSPACE_CURRENCY_OPTIONS,
  canEditWorkspaceSettings,
  validateWorkspaceSettingsInput,
} from "@/lib/workspaces";
import type {
  AuthActionResult,
  UpdateWorkspaceSettingsInput,
  WorkspaceMembershipSummary,
  WorkspaceSummary,
} from "@/types/auth";

export function WorkspaceSettingsPanel({
  membership,
  saving,
  saveError,
  saveSuccess,
  onClearFeedback,
  onSave,
}: {
  membership: WorkspaceMembershipSummary;
  saving: boolean;
  saveError: string | null;
  saveSuccess: string | null;
  onClearFeedback: () => void;
  onSave: (input: UpdateWorkspaceSettingsInput) => Promise<AuthActionResult<WorkspaceSummary>>;
}) {
  const workspace = membership.workspace;
  const canEdit = canEditWorkspaceSettings(membership);

  const [businessName, setBusinessName] = useState(workspace?.businessName ?? "");
  const [businessInfo, setBusinessInfo] = useState(workspace?.businessInfo ?? "");
  const [currency, setCurrency] = useState(workspace?.currency ?? "GBP");
  const [lowStockAlerts, setLowStockAlerts] = useState(workspace?.lowStockAlerts ?? true);
  const [weeklyDigest, setWeeklyDigest] = useState(workspace?.weeklyDigest ?? true);
  const [fieldErrors, setFieldErrors] = useState<{
    businessName?: string;
    businessInfo?: string;
    currency?: string;
  }>({});

  useEffect(() => {
    setBusinessName(workspace?.businessName ?? "");
    setBusinessInfo(workspace?.businessInfo ?? "");
    setCurrency(workspace?.currency ?? "GBP");
    setLowStockAlerts(workspace?.lowStockAlerts ?? true);
    setWeeklyDigest(workspace?.weeklyDigest ?? true);
    setFieldErrors({});
  }, [
    workspace?.id,
    workspace?.businessName,
    workspace?.businessInfo,
    workspace?.currency,
    workspace?.lowStockAlerts,
    workspace?.weeklyDigest,
  ]);

  const currencyOptions = useMemo(() => {
    const normalizedCurrent = (workspace?.currency ?? "GBP").trim().toUpperCase();
    if (
      !normalizedCurrent ||
      WORKSPACE_CURRENCY_OPTIONS.some((option) => option.value === normalizedCurrent)
    ) {
      return WORKSPACE_CURRENCY_OPTIONS;
    }
    return [...WORKSPACE_CURRENCY_OPTIONS, { value: normalizedCurrent, label: normalizedCurrent }];
  }, [workspace?.currency]);

  const isDirty = useMemo(() => {
    if (!workspace) return false;
    return (
      businessName !== workspace.businessName ||
      businessInfo !== (workspace.businessInfo ?? "") ||
      currency !== workspace.currency ||
      lowStockAlerts !== (workspace.lowStockAlerts ?? true) ||
      weeklyDigest !== (workspace.weeklyDigest ?? true)
    );
  }, [businessInfo, businessName, currency, lowStockAlerts, weeklyDigest, workspace]);

  const resetDraft = () => {
    onClearFeedback();
    setBusinessName(workspace?.businessName ?? "");
    setBusinessInfo(workspace?.businessInfo ?? "");
    setCurrency(workspace?.currency ?? "GBP");
    setLowStockAlerts(workspace?.lowStockAlerts ?? true);
    setWeeklyDigest(workspace?.weeklyDigest ?? true);
    setFieldErrors({});
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || saving) return;

    onClearFeedback();
    const validation = validateWorkspaceSettingsInput({
      businessName,
      businessInfo,
      currency,
      lowStockAlerts,
      weeklyDigest,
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
    await onSave({
      businessName: validation.businessName,
      businessInfo: validation.businessInfo,
      currency: validation.currency,
      lowStockAlerts: validation.lowStockAlerts,
      weeklyDigest: validation.weeklyDigest,
    });
  };

  if (!workspace) {
    return (
      <section className="hub-section" aria-label="Workspace settings">
        <div className="inline-alert error" role="alert">
          Workspace details are currently unavailable. Try refreshing your workspace access.
        </div>
      </section>
    );
  }

  if (!canEdit) {
    return (
      <section className="hub-section" aria-label="Workspace settings">
        <div className="hub-section-head">
          <div>
            <h2>Workspace settings</h2>
            <p>
              Read-only view for your <strong className="role-inline">{membership.role}</strong>{" "}
              role. Only workspace owners and admins can edit workspace settings.
            </p>
          </div>
        </div>

        <dl className="details hub-readonly-details">
          <div>
            <dt>Business name</dt>
            <dd>{workspace.businessName}</dd>
          </div>
          <div>
            <dt>Currency</dt>
            <dd>{workspace.currency}</dd>
          </div>
          <div>
            <dt>Workspace slug</dt>
            <dd>{workspace.slug ?? "—"}</dd>
          </div>
          <div>
            <dt>Your role</dt>
            <dd className="role-inline">{membership.role}</dd>
          </div>
          <div>
            <dt>Low-stock alerts</dt>
            <dd>{(workspace.lowStockAlerts ?? true) ? "Enabled" : "Disabled"}</dd>
          </div>
          <div>
            <dt>Weekly inventory digest</dt>
            <dd>{(workspace.weeklyDigest ?? true) ? "Enabled" : "Disabled"}</dd>
          </div>
        </dl>

        <div className="hub-readonly-info">
          <span>Business information</span>
          <p>{workspace.businessInfo || "No business description has been added yet."}</p>
        </div>
      </section>
    );
  }

  return (
    <section className="hub-section" aria-label="Workspace settings">
      <div className="hub-section-head">
        <div>
          <h2>Workspace settings</h2>
          <p>
            Update operational details for <strong>{workspace.businessName}</strong>. Slug and
            ownership metadata remain locked.
          </p>
        </div>
        <span className="subtle-tag">Slug: {workspace.slug}</span>
      </div>

      {saveError && (
        <div className="inline-alert error" role="alert" aria-live="polite">
          {saveError}
        </div>
      )}

      {saveSuccess && (
        <div className="inline-alert success" role="status" aria-live="polite">
          {saveSuccess}
        </div>
      )}

      <form className="hub-settings-form" onSubmit={handleSubmit} noValidate>
        <div className="hub-settings-grid">
          <Field label="Business name" error={fieldErrors.businessName}>
            <input
              type="text"
              name="businessName"
              maxLength={120}
              value={businessName}
              disabled={saving}
              onChange={(event) => {
                onClearFeedback();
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
              disabled={saving}
              onChange={(event) => {
                onClearFeedback();
                setCurrency(event.target.value);
                if (fieldErrors.currency) {
                  setFieldErrors((prev) => ({ ...prev, currency: undefined }));
                }
              }}
            >
              {currencyOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field label="Business information" error={fieldErrors.businessInfo}>
          <textarea
            name="businessInfo"
            maxLength={1000}
            placeholder="Optional description of your business, store, or warehouse"
            value={businessInfo}
            disabled={saving}
            onChange={(event) => {
              onClearFeedback();
              setBusinessInfo(event.target.value);
              if (fieldErrors.businessInfo) {
                setFieldErrors((prev) => ({ ...prev, businessInfo: undefined }));
              }
            }}
          />
        </Field>

        <div className="toggles hub-toggles">
          <label>
            <span>
              <strong>Low-stock alerts</strong>
              <small>Show alerts when inventory products reach their reorder threshold.</small>
            </span>
            <input
              type="checkbox"
              name="lowStockAlerts"
              checked={lowStockAlerts}
              disabled={saving}
              onChange={(event) => {
                onClearFeedback();
                setLowStockAlerts(event.target.checked);
              }}
            />
          </label>
          <label>
            <span>
              <strong>Weekly inventory digest</strong>
              <small>Include a weekly stock summary preference for this workspace.</small>
            </span>
            <input
              type="checkbox"
              name="weeklyDigest"
              checked={weeklyDigest}
              disabled={saving}
              onChange={(event) => {
                onClearFeedback();
                setWeeklyDigest(event.target.checked);
              }}
            />
          </label>
        </div>

        <div className="hub-form-actions">
          {isDirty && (
            <Button type="button" variant="secondary" disabled={saving} onClick={resetDraft}>
              Reset changes
            </Button>
          )}
          <Button type="submit" variant="primary" disabled={saving}>
            {saving ? "Saving settings…" : "Save settings"}
          </Button>
        </div>
      </form>
    </section>
  );
}
