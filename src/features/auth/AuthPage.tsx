import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import type { ThemeMode } from "@/hooks/useTheme";
import { buildEmailConfirmationRedirectUrl } from "@/lib/workspaces";
import type { AuthActionResult, SignInResultData, SignUpResultData } from "@/types/auth";

type AuthView =
  | "sign-in"
  | "sign-up"
  | "reset"
  | "confirm-email"
  | "reset-sent"
  | "update-password"
  | "recovery-complete";

export type AuthRecoveryMode = "update-password" | "recovery-complete" | null;

interface FieldErrors {
  fullName?: string;
  email?: string;
  password?: string;
  newPassword?: string;
  confirmPassword?: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getRedirectBaseUrl(): string | undefined {
  if (typeof window === "undefined") return undefined;
  return `${window.location.origin}${window.location.pathname}`;
}

export function AuthPage({
  authError,
  onClearError,
  onSignIn,
  onSignUp,
  onResetPassword,
  onUpdatePassword,
  onCancelRecovery,
  onCompleteRecovery,
  recoveryMode = null,
  recoveryEmail = "",
  onEnterLocalDemo,
  pendingInviteToken = null,
  onDismissPendingInvite,
  theme = "light",
  onToggleTheme,
}: {
  authError: string | null;
  onClearError: () => void;
  onSignIn: (email: string, password: string) => Promise<AuthActionResult<SignInResultData>>;
  onSignUp: (input: {
    email: string;
    password: string;
    fullName?: string;
    emailRedirectTo?: string;
  }) => Promise<AuthActionResult<SignUpResultData>>;
  onResetPassword: (email: string, redirectTo?: string) => Promise<AuthActionResult<null>>;
  onUpdatePassword?: (password: string) => Promise<AuthActionResult<null>>;
  onCancelRecovery?: () => Promise<unknown>;
  onCompleteRecovery?: () => void;
  recoveryMode?: AuthRecoveryMode;
  recoveryEmail?: string;
  onEnterLocalDemo: () => void;
  pendingInviteToken?: string | null;
  onDismissPendingInvite?: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
}) {
  const [view, setView] = useState<AuthView>("sign-in");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedEmail, setSubmittedEmail] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [localError, setLocalError] = useState<string | null>(null);

  const activeView: AuthView = recoveryMode ?? view;
  const visibleError = localError ?? authError;

  const switchView = (nextView: AuthView) => {
    setView(nextView);
    setFieldErrors({});
    setLocalError(null);
    setShowPassword(false);
    onClearError();
  };

  const validateEmail = (value: string): string | undefined => {
    const trimmed = value.trim();
    if (!trimmed) return "Enter your email address.";
    if (!EMAIL_PATTERN.test(trimmed)) return "Enter a valid email address.";
    return undefined;
  };

  const handleSignIn = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    onClearError();

    const errors: FieldErrors = {
      email: validateEmail(email),
      password: password ? undefined : "Enter your password.",
    };
    if (errors.email || errors.password) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    const result = await onSignIn(email.trim(), password);
    setSubmitting(false);

    if (!result.ok) {
      setLocalError(result.error);
    }
  };

  const handleSignUp = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    onClearError();

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();
    const errors: FieldErrors = {
      fullName: trimmedName.length >= 2 ? undefined : "Enter your full name.",
      email: validateEmail(trimmedEmail),
      password: password.length >= 6 ? undefined : "Use at least 6 characters.",
    };

    if (errors.fullName || errors.email || errors.password) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    const result = await onSignUp({
      email: trimmedEmail,
      password,
      fullName: trimmedName,
      emailRedirectTo: buildEmailConfirmationRedirectUrl(pendingInviteToken),
    });
    setSubmitting(false);

    if (!result.ok) {
      setLocalError(result.error);
      return;
    }

    if (result.data.needsEmailConfirmation) {
      setSubmittedEmail(trimmedEmail);
      setPassword("");
      setView("confirm-email");
    }
  };

  const handleResetPassword = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    onClearError();

    const trimmedEmail = email.trim();
    const emailError = validateEmail(trimmedEmail);
    if (emailError) {
      setFieldErrors({ email: emailError });
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    const result = await onResetPassword(trimmedEmail, getRedirectBaseUrl());
    setSubmitting(false);

    if (!result.ok) {
      setLocalError(result.error);
      return;
    }

    setSubmittedEmail(trimmedEmail);
    setView("reset-sent");
  };

  const handleUpdatePassword = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    onClearError();

    const errors: FieldErrors = {
      newPassword: newPassword.length >= 6 ? undefined : "Use at least 6 characters.",
      confirmPassword: !confirmPassword
        ? "Confirm your new password."
        : confirmPassword !== newPassword
          ? "Passwords do not match."
          : undefined,
    };

    if (errors.newPassword || errors.confirmPassword) {
      setFieldErrors(errors);
      return;
    }

    if (!onUpdatePassword) {
      setLocalError("Password update is currently unavailable.");
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    const result = await onUpdatePassword(newPassword);
    setSubmitting(false);

    if (!result.ok) {
      setLocalError(result.error);
      return;
    }

    setNewPassword("");
    setConfirmPassword("");
    setShowNewPassword(false);
    setShowConfirmPassword(false);
  };

  const handleCancelRecovery = async () => {
    if (!onCancelRecovery) return;
    setLocalError(null);
    setFieldErrors({});
    setNewPassword("");
    setConfirmPassword("");
    setSubmitting(true);
    await onCancelRecovery();
    setSubmitting(false);
  };

  const showModeTabs = activeView === "sign-in" || activeView === "sign-up";
  const inRecoveryFlow =
    activeView === "update-password" || activeView === "recovery-complete";

  return (
    <main className="auth-shell">
      {onToggleTheme && (
        <div className="auth-topbar">
          <button
            type="button"
            className="icon-button"
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            onClick={onToggleTheme}
          >
            <Icon name={theme === "dark" ? "sun" : "moon"} />
          </button>
        </div>
      )}
      <div className="auth-layout">
        <section className="auth-intro" aria-label="Stockroom overview">
          <div className="auth-brand">
            <div className="brand-mark" aria-hidden="true">
              S
            </div>
            <div>
              <strong>STOCKROOM</strong>
              <span>Inventory, considered.</span>
            </div>
          </div>

          <div className="auth-copy">
            <h1>Inventory control built for focused retail teams.</h1>
            <p>
              Sign in with your Stockroom account to access your assigned workspaces, or continue in
              the standalone browser demo without connecting a cloud account.
            </p>
          </div>

          <ul className="auth-points">
            <li>
              <strong>Role-based workspace access</strong>
              <span>Workspaces and stock permissions stay scoped to your team membership.</span>
            </li>
            <li>
              <strong>Audited stock movements</strong>
              <span>Every receipt, dispatch, and count adjustment is tracked chronologically.</span>
            </li>
            <li>
              <strong>Independent local demo</strong>
              <span>Try the full catalogue and reporting workflow locally in your browser.</span>
            </li>
          </ul>
        </section>

        <section className="panel auth-card" aria-label="Authentication">
          {showModeTabs && (
            <div className="auth-tabs" role="tablist" aria-label="Account mode">
              <button
                type="button"
                role="tab"
                aria-selected={view === "sign-in"}
                className={view === "sign-in" ? "active" : ""}
                disabled={submitting}
                onClick={() => switchView("sign-in")}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === "sign-up"}
                className={view === "sign-up" ? "active" : ""}
                disabled={submitting}
                onClick={() => switchView("sign-up")}
              >
                Create account
              </button>
            </div>
          )}

          {Boolean(pendingInviteToken) && showModeTabs && (
            <div className="inline-alert success" role="status" aria-live="polite">
              <span>
                Workspace invitation pending. Sign in or create an account with your invited email
                address to join the workspace.
              </span>
              {onDismissPendingInvite && (
                <>
                  {" "}
                  <button
                    type="button"
                    className="auth-link-btn"
                    onClick={onDismissPendingInvite}
                  >
                    Dismiss
                  </button>
                </>
              )}
            </div>
          )}

          {activeView === "sign-in" && (
            <>
              <div className="auth-card-head">
                <h2>Sign in to Stockroom</h2>
                <p>Enter the email and password for your cloud account.</p>
              </div>
              <form className="auth-form" onSubmit={handleSignIn} noValidate>
                {visibleError && (
                  <div className="inline-alert error" role="alert" aria-live="polite">
                    {visibleError}
                  </div>
                )}

                <Field label="Email address" error={fieldErrors.email}>
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="you@company.com"
                    value={email}
                    disabled={submitting}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      if (fieldErrors.email) {
                        setFieldErrors((prev) => ({ ...prev, email: undefined }));
                      }
                    }}
                  />
                </Field>

                <Field label="Password" error={fieldErrors.password}>
                  <div className="auth-password-wrap">
                    <input
                      type={showPassword ? "text" : "password"}
                      name="password"
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={password}
                      disabled={submitting}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        if (fieldErrors.password) {
                          setFieldErrors((prev) => ({ ...prev, password: undefined }));
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="auth-password-toggle"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      disabled={submitting}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      <Icon name={showPassword ? "eyeOff" : "eye"} />
                    </button>
                  </div>
                </Field>

                <div className="auth-form-row">
                  <button
                    type="button"
                    className="auth-link-btn"
                    disabled={submitting}
                    onClick={() => switchView("reset")}
                  >
                    Forgot password?
                  </button>
                </div>

                <Button type="submit" className="button primary auth-submit" disabled={submitting}>
                  {submitting ? "Signing in…" : "Sign in"}
                </Button>
              </form>
            </>
          )}

          {activeView === "sign-up" && (
            <>
              <div className="auth-card-head">
                <h2>Create your account</h2>
                <p>Register a Stockroom account with your name and email address.</p>
              </div>
              <form className="auth-form" onSubmit={handleSignUp} noValidate>
                {visibleError && (
                  <div className="inline-alert error" role="alert" aria-live="polite">
                    {visibleError}
                  </div>
                )}

                <Field label="Full name" error={fieldErrors.fullName}>
                  <input
                    type="text"
                    name="fullName"
                    autoComplete="name"
                    placeholder="Alex Morgan"
                    value={fullName}
                    disabled={submitting}
                    onChange={(event) => {
                      setFullName(event.target.value);
                      if (fieldErrors.fullName) {
                        setFieldErrors((prev) => ({ ...prev, fullName: undefined }));
                      }
                    }}
                  />
                </Field>

                <Field label="Email address" error={fieldErrors.email}>
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="you@company.com"
                    value={email}
                    disabled={submitting}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      if (fieldErrors.email) {
                        setFieldErrors((prev) => ({ ...prev, email: undefined }));
                      }
                    }}
                  />
                </Field>

                <Field label="Password" error={fieldErrors.password}>
                  <div className="auth-password-wrap">
                    <input
                      type={showPassword ? "text" : "password"}
                      name="password"
                      autoComplete="new-password"
                      placeholder="At least 6 characters"
                      value={password}
                      disabled={submitting}
                      onChange={(event) => {
                        setPassword(event.target.value);
                        if (fieldErrors.password) {
                          setFieldErrors((prev) => ({ ...prev, password: undefined }));
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="auth-password-toggle"
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      disabled={submitting}
                      onClick={() => setShowPassword((prev) => !prev)}
                    >
                      <Icon name={showPassword ? "eyeOff" : "eye"} />
                    </button>
                  </div>
                </Field>

                <Button type="submit" className="button primary auth-submit" disabled={submitting}>
                  {submitting ? "Creating account…" : "Create account"}
                </Button>
              </form>
            </>
          )}

          {activeView === "reset" && (
            <>
              <div className="auth-card-head">
                <h2>Reset your password</h2>
                <p>Enter your account email and we will send you a password reset link.</p>
              </div>
              <form className="auth-form" onSubmit={handleResetPassword} noValidate>
                {visibleError && (
                  <div className="inline-alert error" role="alert" aria-live="polite">
                    {visibleError}
                  </div>
                )}

                <Field label="Email address" error={fieldErrors.email}>
                  <input
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="you@company.com"
                    value={email}
                    disabled={submitting}
                    onChange={(event) => {
                      setEmail(event.target.value);
                      if (fieldErrors.email) {
                        setFieldErrors((prev) => ({ ...prev, email: undefined }));
                      }
                    }}
                  />
                </Field>

                <Button type="submit" className="button primary auth-submit" disabled={submitting}>
                  {submitting ? "Sending reset link…" : "Send reset link"}
                </Button>

                <Button variant="ghost" disabled={submitting} onClick={() => switchView("sign-in")}>
                  Back to sign in
                </Button>
              </form>
            </>
          )}

          {activeView === "confirm-email" && (
            <>
              <div className="auth-card-head">
                <h2>Confirm your email</h2>
                <p>Your account was created and needs email verification before you sign in.</p>
              </div>

              <div className="inline-alert success" role="status" aria-live="polite">
                We sent a confirmation link to <strong>{submittedEmail}</strong>. Open the link in
                your inbox to verify your email address
                {pendingInviteToken
                  ? " and continue joining your invited workspace."
                  : ", then return here to sign in."}
              </div>

              <div className="auth-confirm-actions">
                <Button variant="primary" onClick={() => switchView("sign-in")}>
                  Back to sign in
                </Button>
              </div>
            </>
          )}

          {activeView === "reset-sent" && (
            <>
              <div className="auth-card-head">
                <h2>Check your inbox</h2>
                <p>Follow the link in your email to choose a new password.</p>
              </div>

              <div className="inline-alert success" role="status" aria-live="polite">
                If an account exists for <strong>{submittedEmail}</strong>, a password reset link
                has been sent.
              </div>

              <div className="auth-confirm-actions">
                <Button variant="primary" onClick={() => switchView("sign-in")}>
                  Back to sign in
                </Button>
                <Button variant="ghost" onClick={() => switchView("reset")}>
                  Try a different email
                </Button>
              </div>
            </>
          )}

          {activeView === "update-password" && (
            <>
              <div className="auth-card-head">
                <h2>Choose a new password</h2>
                <p>
                  {recoveryEmail
                    ? `Set a new password for ${recoveryEmail} before entering your Stockroom workspace.`
                    : "Set a new password before entering your Stockroom workspace."}
                </p>
              </div>

              <form className="auth-form" onSubmit={handleUpdatePassword} noValidate>
                {visibleError && (
                  <div className="inline-alert error" role="alert" aria-live="polite">
                    {visibleError}
                  </div>
                )}

                <Field label="New password" error={fieldErrors.newPassword}>
                  <div className="auth-password-wrap">
                    <input
                      type={showNewPassword ? "text" : "password"}
                      name="newPassword"
                      autoComplete="new-password"
                      placeholder="At least 6 characters"
                      value={newPassword}
                      disabled={submitting}
                      onChange={(event) => {
                        setNewPassword(event.target.value);
                        if (fieldErrors.newPassword) {
                          setFieldErrors((prev) => ({ ...prev, newPassword: undefined }));
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="auth-password-toggle"
                      aria-label={showNewPassword ? "Hide new password" : "Show new password"}
                      aria-pressed={showNewPassword}
                      disabled={submitting}
                      onClick={() => setShowNewPassword((prev) => !prev)}
                    >
                      <Icon name={showNewPassword ? "eyeOff" : "eye"} />
                    </button>
                  </div>
                </Field>

                <Field label="Confirm new password" error={fieldErrors.confirmPassword}>
                  <div className="auth-password-wrap">
                    <input
                      type={showConfirmPassword ? "text" : "password"}
                      name="confirmPassword"
                      autoComplete="new-password"
                      placeholder="Re-enter your new password"
                      value={confirmPassword}
                      disabled={submitting}
                      onChange={(event) => {
                        setConfirmPassword(event.target.value);
                        if (fieldErrors.confirmPassword) {
                          setFieldErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="auth-password-toggle"
                      aria-label={
                        showConfirmPassword ? "Hide confirm password" : "Show confirm password"
                      }
                      aria-pressed={showConfirmPassword}
                      disabled={submitting}
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                    >
                      <Icon name={showConfirmPassword ? "eyeOff" : "eye"} />
                    </button>
                  </div>
                </Field>

                <Button type="submit" className="button primary auth-submit" disabled={submitting}>
                  {submitting ? "Updating password…" : "Update password"}
                </Button>

                {onCancelRecovery && (
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={submitting}
                    onClick={() => void handleCancelRecovery()}
                  >
                    Cancel and sign out
                  </Button>
                )}
              </form>
            </>
          )}

          {activeView === "recovery-complete" && (
            <>
              <div className="auth-card-head">
                <h2>Password updated</h2>
                <p>
                  {recoveryEmail
                    ? `Your password for ${recoveryEmail} has been updated.`
                    : "Your account password has been updated."}
                </p>
              </div>

              <div className="inline-alert success" role="status" aria-live="polite">
                Your new password is active. Continue to open your Stockroom workspaces.
              </div>

              <div className="auth-confirm-actions">
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => onCompleteRecovery?.()}
                >
                  Continue to Stockroom
                </Button>
              </div>
            </>
          )}

          {!inRecoveryFlow && (
            <>
              <div className="auth-divider" />

              <div className="auth-demo-box">
                <p>
                  Exploring without a cloud account? Local demo data stays strictly in this
                  browser.
                </p>
                <Button variant="secondary" disabled={submitting} onClick={onEnterLocalDemo}>
                  Continue in local demo
                </Button>
              </div>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
