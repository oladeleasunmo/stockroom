import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { downloadTextFile } from "@/lib/download";
import { dateTime } from "@/lib/format";
import { validateSettings } from "@/lib/validation";
import {
  applyWorkspaceImport,
  buildImportPreview,
  getBackupFilename,
  parseAndValidateBackup,
  serializeWorkspaceBackup,
} from "@/lib/workspaceBackup";
import type { ImportMode, WorkspaceBackup } from "@/types/backup";
import type { Settings, StoreData } from "@/types/inventory";
import type { NotifyFn } from "@/types/ui";

function downloadWorkspaceBackup(data: StoreData, notify: NotifyFn) {
  const content = serializeWorkspaceBackup(data);
  const filename = getBackupFilename();
  downloadTextFile(content, filename, "application/json;charset=utf-8");
  notify(`Workspace backup downloaded (${filename}).`);
}

interface SettingsPageProps {
  data: StoreData;
  onSave: (settings: Settings) => void;
  onImportData: (nextData: StoreData) => void;
  onResetWorkspace: () => void;
  notify: NotifyFn;
  workspaceDataJumpSeq?: number;
}

export function SettingsPage({
  data,
  onSave,
  onImportData,
  onResetWorkspace,
  notify,
  workspaceDataJumpSeq = 0,
}: SettingsPageProps) {
  const [draft, setDraft] = useState(data.settings);
  const [readingFile, setReadingFile] = useState(false);
  const [importError, setImportError] = useState("");
  const [importCandidate, setImportCandidate] = useState<{
    backup: WorkspaceBackup;
    fileName: string;
  } | null>(null);
  const [importMode, setImportMode] = useState<ImportMode>("merge");
  const [applyingImport, setApplyingImport] = useState(false);
  const [resetStep, setResetStep] = useState<1 | 2 | 3 | null>(null);
  const [backupBeforeReset, setBackupBeforeReset] = useState(false);
  const [confirmResetText, setConfirmResetText] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraft(data.settings);
  }, [data.settings]);

  useEffect(() => {
    if (!workspaceDataJumpSeq) return;
    const frame = window.requestAnimationFrame(() => {
      const section = document.getElementById("workspace-data-heading")?.closest("section");
      section?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [workspaceDataJumpSeq]);

  const update = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const errors = validateSettings(draft);
    const firstError = Object.values(errors)[0];
    if (firstError) {
      notify(firstError, "error");
      return;
    }
    onSave({
      ...draft,
      businessName: draft.businessName.trim(),
      userName: draft.userName.trim(),
      userEmail: draft.userEmail.trim(),
    });
    notify("Workspace settings saved.");
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setImportError("");
    setReadingFile(true);
    try {
      const text = await file.text();
      const result = parseAndValidateBackup(text);
      if (!result.ok) {
        setImportError(result.error);
        notify(result.error, "error");
        return;
      }
      setImportMode(data.products.length || data.categories.length ? "merge" : "replace");
      setImportCandidate({ backup: result.backup, fileName: file.name });
    } catch {
      const message = "Unable to read the selected backup file.";
      setImportError(message);
      notify(message, "error");
    } finally {
      setReadingFile(false);
    }
  };

  const importPreview = useMemo(
    () => (importCandidate ? buildImportPreview(data, importCandidate.backup) : null),
    [data, importCandidate],
  );

  const confirmImport = () => {
    if (!importCandidate) return;
    setApplyingImport(true);
    setImportError("");
    try {
      const nextData = applyWorkspaceImport(data, importCandidate.backup, importMode);
      onImportData(nextData);
      setImportCandidate(null);
      notify(
        importMode === "replace"
          ? "Workspace replaced from backup."
          : "Backup merged into workspace.",
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to apply backup. Existing data is unchanged.";
      setImportError(message);
      notify(message, "error");
    } finally {
      setApplyingImport(false);
    }
  };

  const openResetFlow = () => {
    setBackupBeforeReset(false);
    setConfirmResetText("");
    setResetStep(1);
  };

  const closeResetFlow = () => {
    setResetStep(null);
    setConfirmResetText("");
    setBackupBeforeReset(false);
  };

  const handleFinalReset = () => {
    if (confirmResetText !== "RESET WORKSPACE") return;
    closeResetFlow();
    onResetWorkspace();
  };

  return (
    <>
      <PageHeader page="settings" />
      <div className="settings-layout">
        <form className="settings-layout" onSubmit={submit}>
          <section className="panel settings-section">
            <div>
              <h2>Business details</h2>
              <p>Information used throughout this workspace.</p>
            </div>
            <div className="settings-fields">
              <Field label="Business name">
                <input
                  value={draft.businessName}
                  onChange={(e) => update("businessName", e.target.value)}
                  required
                />
              </Field>
              <Field label="Business information">
                <textarea
                  value={draft.businessInfo}
                  onChange={(e) => update("businessInfo", e.target.value)}
                  placeholder="Optional description of your business or warehouse"
                />
              </Field>
              <Field label="Currency preference">
                <select value={draft.currency} onChange={(e) => update("currency", e.target.value)}>
                  <option value="GBP">GBP — British pound</option>
                  <option value="USD">USD — US dollar</option>
                  <option value="EUR">EUR — Euro</option>
                </select>
              </Field>
            </div>
          </section>
          <section className="panel settings-section">
            <div>
              <h2>User profile</h2>
              <p>Your workspace profile and account details.</p>
            </div>
            <div className="settings-fields">
              <Field label="Full name">
                <input
                  value={draft.userName}
                  onChange={(e) => update("userName", e.target.value)}
                  required
                />
              </Field>
              <Field label="Email address">
                <input
                  type="email"
                  value={draft.userEmail}
                  onChange={(e) => update("userEmail", e.target.value)}
                  placeholder="Enter your email address"
                />
              </Field>
            </div>
          </section>
          <section className="panel settings-section">
            <div>
              <h2>Workspace preferences</h2>
              <p>Choose which operational updates you want to see.</p>
            </div>
            <div className="settings-fields toggles">
              <label>
                <span>
                  <strong>Low-stock alerts</strong>
                  <small>Show notifications when products reach their reorder level.</small>
                </span>
                <input
                  type="checkbox"
                  checked={draft.lowStockAlerts}
                  onChange={(e) => update("lowStockAlerts", e.target.checked)}
                />
              </label>
              <label>
                <span>
                  <strong>Weekly inventory digest</strong>
                  <small>Include a weekly summary in your workspace preferences.</small>
                </span>
                <input
                  type="checkbox"
                  checked={draft.weeklyDigest}
                  onChange={(e) => update("weeklyDigest", e.target.checked)}
                />
              </label>
            </div>
          </section>
          <div className="settings-actions">
            <Button type="submit">Save settings</Button>
          </div>
        </form>

        <section className="panel settings-section" aria-labelledby="workspace-data-heading">
          <div>
            <h2 id="workspace-data-heading">Workspace data</h2>
            <p>
              Export a complete portable JSON backup or restore records from an earlier Stockroom
              backup file.
            </p>
          </div>
          <div className="settings-data-panel">
            <div className="data-summary-bar">
              <span>
                <strong>{data.products.length}</strong> products
              </span>
              <span>
                <strong>{data.categories.length}</strong> categories
              </span>
              <span>
                <strong>{data.movements.length}</strong> stock movements
              </span>
            </div>
            <p className="settings-note">
              Backups preserve product IDs, categories, stock history, business details, profile
              settings, and preferences so you can move or restore workspaces safely.
            </p>
            <div className="settings-data-actions">
              <Button
                type="button"
                variant="secondary"
                icon="download"
                onClick={() => downloadWorkspaceBackup(data, notify)}
              >
                Export backup (.json)
              </Button>
              <Button
                type="button"
                variant="secondary"
                icon="arrowUp"
                disabled={readingFile}
                onClick={() => fileInputRef.current?.click()}
              >
                {readingFile ? "Reading backup..." : "Import backup (.json)"}
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="sr-only-input"
                aria-label="Select Stockroom JSON backup file"
                onChange={handleFileChange}
              />
            </div>
            {importError && (
              <div className="inline-alert error" role="alert">
                {importError}
              </div>
            )}
          </div>
        </section>

        <section
          className="panel settings-section danger-zone"
          aria-labelledby="danger-zone-heading"
        >
          <div>
            <h2 id="danger-zone-heading">Danger zone</h2>
            <p>Irreversible actions affecting all data stored in this workspace.</p>
          </div>
          <div className="danger-card">
            <div>
              <strong>Reset workspace</strong>
              <p>
                Remove all products, categories, stock movements, and customized workspace settings
                for Stockroom in this browser and return to a blank workspace. Unrelated browser
                data is untouched.
              </p>
            </div>
            <Button type="button" variant="danger" icon="trash" onClick={openResetFlow}>
              Reset workspace
            </Button>
          </div>
        </section>
      </div>

      {importCandidate && importPreview && (
        <Modal
          title="Import workspace backup"
          subtitle={`File: ${importCandidate.fileName}`}
          onClose={() => {
            if (!applyingImport) setImportCandidate(null);
          }}
          size="wide"
        >
          <div className="modal-body-stack">
            <dl className="details modal-details">
              <div>
                <dt>Backup workspace</dt>
                <dd>{importPreview.businessName}</dd>
              </div>
              <div>
                <dt>Backup date</dt>
                <dd>{importPreview.exportedAt ? dateTime(importPreview.exportedAt) : "Not specified"}</dd>
              </div>
              <div>
                <dt>Products</dt>
                <dd>{importPreview.products}</dd>
              </div>
              <div>
                <dt>Categories & movements</dt>
                <dd>
                  {importPreview.categories} categories · {importPreview.movements} movements
                </dd>
              </div>
            </dl>

            <div className="import-modes" role="radiogroup" aria-label="Import mode">
              <button
                type="button"
                role="radio"
                aria-checked={importMode === "merge"}
                className={`import-mode-card ${importMode === "merge" ? "selected" : ""}`}
                onClick={() => setImportMode("merge")}
              >
                <div className="import-mode-head">
                  <strong>Merge into workspace</strong>
                  <span className="subtle-tag">Preserves existing records</span>
                </div>
                <p>
                  Adds {importPreview.mergeStats.newProducts} new products,{" "}
                  {importPreview.mergeStats.newCategories} new categories, and{" "}
                  {importPreview.mergeStats.newMovements} new movements. Existing records (
                  {importPreview.mergeStats.existingProducts} products,{" "}
                  {importPreview.mergeStats.existingCategories} categories) and{" "}
                  {importPreview.mergeStats.skippedMovements} duplicate movements are preserved
                  without replaying stock quantities. Current workspace settings stay intact.
                </p>
              </button>

              <button
                type="button"
                role="radio"
                aria-checked={importMode === "replace"}
                className={`import-mode-card ${importMode === "replace" ? "selected" : ""}`}
                onClick={() => setImportMode("replace")}
              >
                <div className="import-mode-head">
                  <strong>Replace workspace</strong>
                  <span className="subtle-tag">Overwrites current data</span>
                </div>
                <p>
                  Replaces your current {data.products.length} products, {data.categories.length}{" "}
                  categories, {data.movements.length} movements, and workspace settings with the
                  contents of this backup.
                </p>
              </button>
            </div>
          </div>
          <footer className="modal-actions">
            <span />
            <Button
              type="button"
              variant="secondary"
              disabled={applyingImport}
              onClick={() => setImportCandidate(null)}
            >
              Cancel
            </Button>
            <Button type="button" disabled={applyingImport} onClick={confirmImport}>
              {applyingImport
                ? "Importing..."
                : importMode === "replace"
                  ? "Replace workspace"
                  : "Merge into workspace"}
            </Button>
          </footer>
        </Modal>
      )}

      {resetStep === 1 && (
        <Modal
          title="Reset workspace?"
          subtitle="Step 1 of 3 — Back up your data before resetting"
          onClose={closeResetFlow}
        >
          <div className="modal-body-stack">
            <p className="modal-copy">
              Resetting clears all current Stockroom workspace information—including products,
              categories, stock movements, and customized settings—and returns the application to
              an empty state.
            </p>
            {backupBeforeReset && (
              <div className="inline-alert success" role="status">
                Backup downloaded. You can safely continue to the next step.
              </div>
            )}
            <div className="reset-step-options">
              <Button
                type="button"
                variant="secondary"
                icon="download"
                onClick={() => {
                  downloadWorkspaceBackup(data, notify);
                  setBackupBeforeReset(true);
                }}
              >
                Download a backup before resetting
              </Button>
            </div>
          </div>
          <footer className="modal-actions">
            <span />
            <Button type="button" variant="secondary" onClick={closeResetFlow}>
              Cancel
            </Button>
            <Button type="button" onClick={() => setResetStep(2)}>
              {backupBeforeReset ? "Continue to summary" : "Continue without a backup"}
            </Button>
          </footer>
        </Modal>
      )}

      {resetStep === 2 && (
        <Modal
          title="Review data to be deleted"
          subtitle="Step 2 of 3 — Confirm workspace reset"
          onClose={closeResetFlow}
        >
          <div className="modal-body-stack">
            <p className="modal-copy">
              The following records in <strong>{data.settings.businessName}</strong> will be
              permanently removed from this browser:
            </p>
            <dl className="details modal-details">
              <div>
                <dt>Products</dt>
                <dd>{data.products.length}</dd>
              </div>
              <div>
                <dt>Categories</dt>
                <dd>{data.categories.length}</dd>
              </div>
              <div>
                <dt>Stock movements</dt>
                <dd>{data.movements.length}</dd>
              </div>
              <div>
                <dt>Workspace settings</dt>
                <dd>{data.settings.businessName}</dd>
              </div>
            </dl>
            <Field label="Type RESET WORKSPACE to continue">
              <input
                value={confirmResetText}
                onChange={(e) => setConfirmResetText(e.target.value)}
                placeholder="RESET WORKSPACE"
                autoComplete="off"
                autoFocus
              />
            </Field>
          </div>
          <footer className="modal-actions">
            <Button type="button" variant="ghost" onClick={() => setResetStep(1)}>
              Back
            </Button>
            <span />
            <Button type="button" variant="secondary" onClick={closeResetFlow}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={confirmResetText !== "RESET WORKSPACE"}
              onClick={() => setResetStep(3)}
            >
              Continue
            </Button>
          </footer>
        </Modal>
      )}

      {resetStep === 3 && (
        <Modal
          title="Final confirmation"
          subtitle="Step 3 of 3 — Permanently reset workspace"
          onClose={closeResetFlow}
        >
          <div className="modal-body-stack">
            <div className="inline-alert error" role="alert">
              You are about to remove the current Stockroom workspace data ({data.products.length}{" "}
              products, {data.categories.length} categories, and {data.movements.length} stock
              movements) and restore an empty workspace.
            </div>
            <p className="modal-copy">
              Only Stockroom&apos;s workspace storage key will be cleared. Other browser data will
              remain untouched.
            </p>
          </div>
          <footer className="modal-actions">
            <Button type="button" variant="ghost" onClick={() => setResetStep(2)}>
              Back
            </Button>
            <span />
            <Button type="button" variant="secondary" onClick={closeResetFlow}>
              Cancel
            </Button>
            <Button type="button" variant="danger" icon="trash" onClick={handleFinalReset}>
              Permanently reset workspace
            </Button>
          </footer>
        </Modal>
      )}
    </>
  );
}
