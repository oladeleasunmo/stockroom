import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { UserAvatar } from "@/components/ui/UserAvatar";
import {
  isValidHttpAvatarUrl,
  PROFILE_AVATAR_URL_MAX_LENGTH,
  PROFILE_FULL_NAME_MAX_LENGTH,
  validateAvatarFile,
  validateProfileUpdateInput,
} from "@/lib/auth";
import { initials } from "@/lib/format";
import type { AuthActionResult, UpdateOwnProfileInput, UserProfile } from "@/types/auth";
import type { NotifyFn } from "@/types/ui";

const AVATAR_URL_HINT =
  "Upload a JPEG, PNG, or WebP image (max 2 MiB), or enter an http:// or https:// image URL (max 2,048 characters).";

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface ProfileEditorFieldsProps {
  fullName: string;
  email: string;
  avatarUrl: string | null;
  onUpdateProfile: (input: UpdateOwnProfileInput) => Promise<AuthActionResult<UserProfile>>;
  onSuccess: () => void;
  onCancel: () => void;
  notify?: NotifyFn;
  autoFocusName?: boolean;
  cancelLabel?: string;
  submitLabel?: string;
  insideModal?: boolean;
}

function ProfileEditorForm({
  fullName,
  email,
  avatarUrl,
  onUpdateProfile,
  onSuccess,
  onCancel,
  notify,
  autoFocusName = false,
  cancelLabel = "Cancel",
  submitLabel = "Save profile",
  insideModal = false,
}: ProfileEditorFieldsProps) {
  const [nameDraft, setNameDraft] = useState(fullName);
  const [avatarDraft, setAvatarDraft] = useState(avatarUrl ?? "");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedFilePreviewUrl, setSelectedFilePreviewUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ fullName?: string; avatarUrl?: string }>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const objectUrlRef = useRef<string | null>(null);

  const revokeObjectUrl = useCallback(() => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
  }, []);

  const clearSelectedFile = useCallback(() => {
    revokeObjectUrl();
    setSelectedFile(null);
    setSelectedFilePreviewUrl(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, [revokeObjectUrl]);

  useEffect(() => {
    return () => {
      revokeObjectUrl();
    };
  }, [revokeObjectUrl]);

  useEffect(() => {
    setNameDraft(fullName);
    setAvatarDraft(avatarUrl ?? "");
    clearSelectedFile();
    setFieldErrors({});
    setServerError(null);
  }, [avatarUrl, clearSelectedFile, fullName]);

  const previewAvatarUrl = isValidHttpAvatarUrl(avatarDraft) ? avatarDraft.trim() : null;
  const previewName = nameDraft.trim() || email.trim() || "Account";

  const handleAvatarFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    if (!file) return;

    const validation = validateAvatarFile(file);
    if (!validation.ok) {
      setFieldErrors((cur) => ({ ...cur, avatarUrl: validation.error }));
      setServerError(validation.error);
      return;
    }

    revokeObjectUrl();
    const nextPreviewUrl = URL.createObjectURL(file);
    objectUrlRef.current = nextPreviewUrl;
    setSelectedFile(file);
    setSelectedFilePreviewUrl(nextPreviewUrl);
    setFieldErrors((cur) => ({ ...cur, avatarUrl: undefined }));
    setServerError(null);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;

    if (selectedFile) {
      const nameValidation = validateProfileUpdateInput({ fullName: nameDraft });
      const fileValidation = validateAvatarFile(selectedFile);
      const nextErrors: { fullName?: string; avatarUrl?: string } = {};

      if (!nameValidation.ok) {
        nextErrors.fullName = nameValidation.fieldErrors.fullName;
      }
      if (!fileValidation.ok) {
        nextErrors.avatarUrl = fileValidation.error;
      }
      if (nextErrors.fullName || nextErrors.avatarUrl || !nameValidation.ok) {
        setFieldErrors(nextErrors);
        setServerError(nextErrors.fullName ?? nextErrors.avatarUrl ?? "Check profile details.");
        return;
      }

      setFieldErrors({});
      setServerError(null);
      setSaving(true);
      try {
        const result = await onUpdateProfile({
          fullName: nameValidation.data.fullName,
          avatarFile: selectedFile,
          previousAvatarUrl: avatarUrl,
        });
        if (!result.ok) {
          setServerError(result.error);
          notify?.(result.error, "error");
          return;
        }
        clearSelectedFile();
        onSuccess();
      } finally {
        setSaving(false);
      }
      return;
    }

    const validation = validateProfileUpdateInput({
      fullName: nameDraft,
      avatarUrl: avatarDraft,
    });
    if (!validation.ok) {
      setFieldErrors(validation.fieldErrors);
      setServerError(validation.error);
      return;
    }

    setFieldErrors({});
    setServerError(null);
    setSaving(true);
    try {
      const result = await onUpdateProfile({
        fullName: validation.data.fullName,
        avatarUrl: validation.data.avatarUrl,
        previousAvatarUrl: avatarUrl,
      });
      if (!result.ok) {
        setServerError(result.error);
        notify?.(result.error, "error");
        return;
      }
      onSuccess();
    } finally {
      setSaving(false);
    }
  };

  const fieldsBody = (
    <>
      <div className="profile-avatar-editor">
        <UserAvatar
          name={previewName}
          avatarUrl={previewAvatarUrl}
          previewObjectUrl={selectedFilePreviewUrl}
          className="profile-settings-avatar large"
        />
        <div className="profile-avatar-editor-copy">
          <strong>Profile avatar</strong>
          <span>
            {selectedFile
              ? `Ready to upload ${selectedFile.name} (${formatFileSize(selectedFile.size)})`
              : previewAvatarUrl
                ? "Previewing saved or entered image URL"
                : `Using initials (${initials(previewName, "U")})`}
          </span>
        </div>
        <div className="profile-avatar-editor-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only-input"
            aria-label="Upload avatar image file"
            disabled={saving}
            onChange={handleAvatarFileChange}
          />
          <Button
            type="button"
            variant="secondary"
            icon="upload"
            disabled={saving}
            onClick={() => fileInputRef.current?.click()}
          >
            {selectedFile ? "Change image" : "Upload image"}
          </Button>
          {(selectedFile !== null || avatarDraft.trim().length > 0) && (
            <Button
              type="button"
              variant="ghost"
              disabled={saving}
              onClick={() => {
                clearSelectedFile();
                setAvatarDraft("");
                setFieldErrors((cur) => ({ ...cur, avatarUrl: undefined }));
                setServerError(null);
              }}
            >
              Remove avatar
            </Button>
          )}
        </div>
      </div>

      <div className="profile-edit-fields">
        <Field label="Full name" error={fieldErrors.fullName}>
          <input
            value={nameDraft}
            maxLength={PROFILE_FULL_NAME_MAX_LENGTH}
            disabled={saving}
            placeholder="Enter your full name"
            autoFocus={autoFocusName}
            onChange={(e) => {
              setNameDraft(e.target.value);
              if (fieldErrors.fullName || serverError) {
                setFieldErrors((cur) => ({ ...cur, fullName: undefined }));
                setServerError(null);
              }
            }}
            required
          />
        </Field>

        <Field label="Email address">
          <div className="profile-readonly-value" title={email || undefined}>
            {email || "—"}
          </div>
          <small className="field-hint">Account email is managed by authentication.</small>
        </Field>

        <Field label="Avatar image URL" error={fieldErrors.avatarUrl}>
          <input
            type="url"
            value={avatarDraft}
            maxLength={PROFILE_AVATAR_URL_MAX_LENGTH}
            disabled={saving}
            placeholder="https://example.com/avatar.png"
            onChange={(e) => {
              if (selectedFile) {
                clearSelectedFile();
              }
              setAvatarDraft(e.target.value);
              if (fieldErrors.avatarUrl || serverError) {
                setFieldErrors((cur) => ({ ...cur, avatarUrl: undefined }));
                setServerError(null);
              }
            }}
          />
          <small className="field-hint">{AVATAR_URL_HINT}</small>
        </Field>
      </div>

      {serverError && (
        <div className="inline-alert error" role="alert">
          {serverError}
        </div>
      )}
    </>
  );

  return (
    <form
      className={insideModal ? undefined : "profile-edit-form"}
      onSubmit={(e) => void handleSubmit(e)}
      noValidate
    >
      {insideModal ? <div className="modal-body-stack">{fieldsBody}</div> : fieldsBody}

      <footer className={insideModal ? "modal-actions" : "profile-edit-actions"}>
        {insideModal && <span />}
        <Button type="button" variant="secondary" disabled={saving} onClick={onCancel}>
          {cancelLabel}
        </Button>
        <Button type="submit" disabled={saving} aria-busy={saving || undefined}>
          {saving ? (selectedFile ? "Uploading & saving…" : "Saving…") : submitLabel}
        </Button>
      </footer>
    </form>
  );
}

export function UserProfileSection({
  fullName,
  email,
  avatarUrl,
  onUpdateProfile,
  notify,
  editJumpSeq = 0,
}: {
  fullName: string;
  email: string;
  avatarUrl: string | null;
  onUpdateProfile?: (input: UpdateOwnProfileInput) => Promise<AuthActionResult<UserProfile>>;
  notify: NotifyFn;
  editJumpSeq?: number;
}) {
  const [editing, setEditing] = useState(false);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const lastHandledJumpSeqRef = useRef(0);

  useEffect(() => {
    if (!editJumpSeq || editJumpSeq === lastHandledJumpSeqRef.current) return;
    lastHandledJumpSeqRef.current = editJumpSeq;
    if (onUpdateProfile) {
      setSuccessMessage(null);
      setEditing(true);
    }
    const frame = window.requestAnimationFrame(() => {
      const section = document.getElementById("user-profile-heading")?.closest("section");
      section?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [editJumpSeq, onUpdateProfile]);

  const displayName = fullName.trim() || email.trim() || "—";

  return (
    <section className="panel settings-section" aria-labelledby="user-profile-heading">
      <div>
        <h2 id="user-profile-heading">User profile</h2>
        <p>Manage your display name and profile avatar across Stockroom workspaces.</p>
      </div>
      <div className="profile-section-content">
        {editing && onUpdateProfile ? (
          <ProfileEditorForm
            fullName={fullName}
            email={email}
            avatarUrl={avatarUrl}
            onUpdateProfile={onUpdateProfile}
            notify={notify}
            autoFocusName
            onCancel={() => setEditing(false)}
            onSuccess={() => {
              setEditing(false);
              setSuccessMessage("Your profile has been updated.");
              notify("Profile updated.");
            }}
          />
        ) : (
          <>
            <div className="profile-overview-bar">
              <div className="profile-overview-identity">
                <UserAvatar
                  name={displayName}
                  avatarUrl={avatarUrl}
                  className="profile-settings-avatar"
                />
                <div className="profile-overview-meta">
                  <strong>{displayName}</strong>
                  {email && <span>{email}</span>}
                </div>
              </div>
              {onUpdateProfile && (
                <Button
                  type="button"
                  variant="secondary"
                  icon="edit"
                  onClick={() => {
                    setSuccessMessage(null);
                    setEditing(true);
                  }}
                >
                  Edit profile
                </Button>
              )}
            </div>
            <dl className="details settings-readonly-details">
              <div>
                <dt>Full name</dt>
                <dd>{fullName.trim() || "—"}</dd>
              </div>
              <div>
                <dt>Email address</dt>
                <dd>{email.trim() || "—"}</dd>
              </div>
            </dl>
            {successMessage && (
              <div className="inline-alert success" role="status" aria-live="polite">
                {successMessage}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export function ProfileEditModal({
  fullName,
  email,
  avatarUrl,
  onUpdateProfile,
  onClose,
  onSaved,
}: {
  fullName: string;
  email: string;
  avatarUrl: string | null;
  onUpdateProfile: (input: UpdateOwnProfileInput) => Promise<AuthActionResult<UserProfile>>;
  onClose: () => void;
  onSaved?: () => void;
}) {
  return (
    <Modal
      title="Edit profile"
      subtitle="Update your Stockroom display name and profile avatar."
      onClose={onClose}
    >
      <ProfileEditorForm
        fullName={fullName}
        email={email}
        avatarUrl={avatarUrl}
        onUpdateProfile={onUpdateProfile}
        autoFocusName
        insideModal
        onCancel={onClose}
        onSuccess={() => {
          onSaved?.();
          onClose();
        }}
      />
    </Modal>
  );
}
