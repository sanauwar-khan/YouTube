import { Eye, EyeOff, LoaderCircle } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/router";
import { useUser } from "@/lib/AuthContext";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

interface AuthDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type AuthMode = "signin" | "register" | "reset" | "verify";

export default function AuthDialog({ open, onOpenChange }: AuthDialogProps) {
  const router = useRouter();
  const {
    user,
    handlegooglesignin,
    handleEmailSignIn,
    handleEmailRegistration,
    handleResendVerificationEmail,
    handleVerifyEmail,
    handleReturnToSignIn,
    handlePasswordReset,
    pendingVerificationUser,
    verificationIsNewAccount,
    authError,
    authNotice,
    authLoading,
    clearAuthError,
    clearAuthNotice,
  } = useUser();
  const [mode, setMode] = useState<AuthMode>("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    if (open) {
      clearAuthError();
      clearAuthNotice();
      setFormError("");
    }
  }, [open, clearAuthError, clearAuthNotice]);

  useEffect(() => {
    if (user && open) {
      onOpenChange(false);
      if (router.asPath !== "/") void router.push("/");
    }
  }, [user, open, onOpenChange, router]);

  useEffect(() => {
    if (open && pendingVerificationUser) {
      setMode("verify");
    } else if (!pendingVerificationUser && mode === "verify") {
      setMode("signin");
    }
  }, [open, pendingVerificationUser, mode]);

  const changeMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setFormError("");
    clearAuthError();
    clearAuthNotice();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError("");
    clearAuthError();
    clearAuthNotice();

    if (mode === "signin") {
      await handleEmailSignIn(email, password);
      return;
    }

    if (mode === "register") {
      if (name.trim().length < 2) {
        setFormError("Enter your full name.");
        return;
      }
      if (password.length < 6) {
        setFormError("Password must contain at least 6 characters.");
        return;
      }
      if (password !== confirmPassword) {
        setFormError("Passwords do not match.");
        return;
      }
      const created = await handleEmailRegistration(name, email, password);
      if (created) {
        setMode("verify");
        setPassword("");
        setConfirmPassword("");
      }
      return;
    }

    if (mode === "reset") await handlePasswordReset(email);
  };

  const title =
    mode === "verify"
      ? "Verify your email"
      : mode === "register"
      ? "Create your account"
      : mode === "reset"
        ? "Reset your password"
        : "Sign in to YouTube";
  const description =
    mode === "verify"
      ? "One more step before you can sign in to YouTube."
      : mode === "register"
      ? "Join YouTube with your email or Google account."
      : mode === "reset"
        ? "Enter your email and we’ll send password reset instructions."
        : "Continue with your email and password or Google account.";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-md">
        <DialogHeader className="pr-6">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {mode === "verify" ? (
          <div className="space-y-5">
            <div className="space-y-3 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-600/10 text-red-600">
                <span aria-hidden="true" className="text-xl">✉</span>
              </div>
              <p className="text-base font-semibold">
                {verificationIsNewAccount
                  ? "Your account has been created! Please verify your email address."
                  : "Please verify your email address before signing in."}
              </p>
              <p className="break-all font-medium text-foreground">
                {pendingVerificationUser?.email || email}
              </p>
              <p className="text-sm text-muted-foreground">
                Open the link in your email, then return here and check your verification status.
              </p>
            </div>

            {(formError || authError) && (
              <p role="alert" className="text-sm text-destructive">
                {formError || authError}
              </p>
            )}
            {authNotice && (
              <p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">
                {authNotice}
              </p>
            )}

            <div className="space-y-3">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                disabled={authLoading}
                onClick={() => void handleResendVerificationEmail()}
              >
                {authLoading && <LoaderCircle className="h-4 w-4 animate-spin" />}
                Resend Verification Email
              </Button>
              <Button
                type="button"
                className="w-full bg-red-600 text-white hover:bg-red-700"
                disabled={authLoading}
                onClick={() => void handleVerifyEmail()}
              >
                {authLoading && <LoaderCircle className="h-4 w-4 animate-spin" />}
                I’ve verified my email
              </Button>
              <Button
                type="button"
                variant="link"
                className="w-full"
                disabled={authLoading}
                onClick={async () => {
                  if (await handleReturnToSignIn()) {
                    setMode("signin");
                    setPassword("");
                    setConfirmPassword("");
                  }
                }}
              >
                Return to Sign In
              </Button>
            </div>
          </div>
        ) : (
          <>
            <form className="space-y-4" onSubmit={(event) => void handleSubmit(event)}>
          {mode === "register" && (
            <div className="space-y-2">
              <label htmlFor="auth-name" className="text-sm font-medium">Full name</label>
              <Input
                id="auth-name"
                name="name"
                type="text"
                autoComplete="name"
                placeholder="Your full name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={100}
                required
                disabled={authLoading}
              />
            </div>
          )}

          <div className="space-y-2">
            <label htmlFor="auth-email" className="text-sm font-medium">Email address</label>
            <Input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              disabled={authLoading}
            />
          </div>

          {mode !== "reset" && (
            <div className="space-y-2">
              <label htmlFor="auth-password" className="text-sm font-medium">Password</label>
              <div className="relative">
                <Input
                  id="auth-password"
                  name="password"
                  type={showPassword ? "text" : "password"}
                  autoComplete={mode === "register" ? "new-password" : "current-password"}
                  placeholder="Enter your password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  minLength={mode === "register" ? 6 : undefined}
                  required
                  disabled={authLoading}
                  className="pr-11"
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  disabled={authLoading}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
          )}

          {mode === "register" && (
            <div className="space-y-2">
              <label htmlFor="auth-confirm-password" className="text-sm font-medium">Confirm password</label>
              <Input
                id="auth-confirm-password"
                name="confirmPassword"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                placeholder="Confirm your password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                minLength={6}
                required
                disabled={authLoading}
              />
            </div>
          )}

          {mode === "signin" && (
            <div className="-mt-2 flex justify-end">
              <Button type="button" variant="link" className="h-auto p-0 text-sm" onClick={() => changeMode("reset")}>
                Forgot password?
              </Button>
            </div>
          )}

          {(formError || authError) && (
            <p role="alert" className="text-sm text-destructive">
              {formError || authError}
            </p>
          )}
          {authNotice && (
            <p role="status" className="text-sm text-emerald-600 dark:text-emerald-400">
              {authNotice}
            </p>
          )}

          <Button
            type="submit"
            className="w-full bg-red-600 text-white hover:bg-red-700"
            disabled={authLoading}
          >
            {authLoading && <LoaderCircle className="h-4 w-4 animate-spin" />}
            {mode === "register" ? "Create account" : mode === "reset" ? "Send reset link" : "Sign in"}
          </Button>
            </form>

            {mode !== "reset" && (
              <>
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="h-px flex-1 bg-border" />
                  OR
                  <span className="h-px flex-1 bg-border" />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={authLoading}
                  onClick={() => void handlegooglesignin()}
                >
                  <span aria-hidden="true" className="font-bold text-base text-blue-500">G</span>
                  Continue with Google
                </Button>
              </>
            )}

            <p className="text-center text-sm text-muted-foreground">
              {mode === "register" ? (
                <>
                  Already have an account?{" "}
                  <Button type="button" variant="link" className="h-auto p-0" onClick={() => changeMode("signin")}>
                    Sign in
                  </Button>
                </>
              ) : mode === "signin" ? (
                <>
                  Don’t have an account?{" "}
                  <Button type="button" variant="link" className="h-auto p-0" onClick={() => changeMode("register")}>
                    Create account
                  </Button>
                </>
              ) : (
                <Button type="button" variant="link" className="h-auto p-0" onClick={() => changeMode("signin")}>
                  Back to sign in
                </Button>
              )}
            </p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
