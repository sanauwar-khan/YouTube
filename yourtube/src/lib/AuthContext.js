import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithPopup,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
} from "firebase/auth";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { provider, auth } from "./firebase";
import axiosInstance from "./axiosinstance";

const UserContext = createContext();

const verificationActionSettings = () => ({
  url: `${window.location.origin}/`,
  handleCodeInApp: false,
});

const firebaseErrorMessage = (error, method = "email") => {
  switch (error?.code) {
    case "auth/invalid-credential":
    case "auth/invalid-login-credentials":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return method === "google"
        ? "The Google sign-in credential is invalid. Please try again."
        : "Email or password is incorrect. If you registered with Google, continue with Google.";
    case "auth/email-already-in-use":
      return "An account already exists for this email. Sign in instead.";
    case "auth/account-exists-with-different-credential":
      return "This email already uses another sign-in method. Continue with the provider you used to register.";
    case "auth/weak-password":
      return "Choose a stronger password with at least 6 characters.";
    case "auth/invalid-email":
      return "Enter a valid email address.";
    case "auth/operation-not-allowed":
      return "Email and password sign-in is not enabled in Firebase Authentication.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/too-many-requests":
      return "Too many attempts. Please try again later.";
    case "auth/popup-closed-by-user":
      return "";
    case "auth/network-request-failed":
      return "Unable to reach Firebase. Check your internet connection.";
    default:
      return "Unable to complete authentication. Please try again.";
  }
};

const backendErrorMessage = (error) => {
  const status = error?.response?.status;
  if (status === 401) return "Firebase sign-in could not be verified. Please sign in again.";
  if (status === 403) {
    return error.response?.data?.message || "Verify your email address before signing in.";
  }
  if (status === 503) {
    return error.response?.data?.message || "The authentication service is not configured.";
  }
  return error?.response?.data?.message || error?.message || "Unable to complete sign-in.";
};

export const UserProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [authError, setAuthError] = useState("");
  const [authNotice, setAuthNotice] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [authInitialized, setAuthInitialized] = useState(false);
  const registrationInProgress = useRef(false);
  const sessionSyncInProgress = useRef(false);
  const newlyCreatedUid = useRef(null);
  const [pendingVerificationUser, setPendingVerificationUser] = useState(null);
  const [verificationIsNewAccount, setVerificationIsNewAccount] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem("user");
      if (saved) {
        const restoredUser = JSON.parse(saved);
        if (restoredUser && typeof restoredUser === "object") setUser(restoredUser);
      }
    } catch (error) {
      console.error("Could not restore the saved user session:", error?.message);
      try {
        localStorage.removeItem("user");
      } catch (storageError) {
        console.error("Could not clear the saved user session:", storageError?.message);
      }
    }
  }, []);

  const login = (userdata, isAdmin = false) => {
    const signedInUser = { ...userdata, isAdmin };
    setUser(signedInUser);
    localStorage.setItem("user", JSON.stringify(signedInUser));
    setAuthError("");
    setAuthNotice("");
    setPendingVerificationUser(null);
    setVerificationIsNewAccount(false);
    newlyCreatedUid.current = null;
  };

  const logout = async () => {
    let revocationError = null;
    try {
      await axiosInstance.post("/user/logout");
    } catch (error) {
      if (error?.response?.status !== 401) revocationError = error;
    }

    setUser(null);
    setPendingVerificationUser(null);
    setVerificationIsNewAccount(false);
    newlyCreatedUid.current = null;
    try {
      localStorage.removeItem("user");
    } catch (error) {
      console.error("Could not clear the saved user session:", error?.message);
    }

    try {
      await signOut(auth);
    } catch (error) {
      console.error("Could not clear Firebase sign-in:", error?.message);
    }

    if (revocationError) {
      console.error(
        "Could not revoke the server session:",
        revocationError?.response?.data?.message || revocationError?.message
      );
      throw new Error("Local sign-out completed, but server session revocation failed.");
    }
  };

  const handlegooglesignin = async () => {
    setAuthError("");
    setAuthNotice("");
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      setAuthLoading(false);
      const message = firebaseErrorMessage(error, "google");
      if (message) setAuthError(message);
    }
  };

  const handleEmailSignIn = async (email, password) => {
    setAuthError("");
    setAuthNotice("");
    setAuthLoading(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (error) {
      setAuthLoading(false);
      setAuthError(firebaseErrorMessage(error));
    }
  };

  const handleEmailRegistration = async (name, email, password) => {
    setAuthError("");
    setAuthNotice("");
    setAuthLoading(true);
    registrationInProgress.current = true;
    try {
      const credential = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const createdUser = credential.user;
      newlyCreatedUid.current = createdUser.uid;
      setPendingVerificationUser(createdUser);
      setVerificationIsNewAccount(true);
      setUser(null);
      try {
        localStorage.removeItem("user");
      } catch (error) {
        console.error("Could not clear the saved user session:", error?.message);
      }

      let completionError = "";
      try {
        await updateProfile(createdUser, { displayName: name.trim() });
      } catch (error) {
        console.error("Could not save the Firebase display name:", error?.code || error?.message);
        completionError = "Your account was created, but its profile name could not be saved.";
      }

      try {
        await sendEmailVerification(createdUser, verificationActionSettings());
      } catch (error) {
        console.error("Could not send the Firebase verification email:", error?.code || error?.message);
        completionError = "Your account was created, but a verification email could not be sent.";
      }

      if (completionError) {
        setAuthError(`${completionError} You can retry from the verification screen.`);
      } else {
        setAuthNotice("Your account has been created! Please verify your email address.");
      }
      return true;
    } catch (error) {
      setAuthError(firebaseErrorMessage(error));
      return false;
    } finally {
      registrationInProgress.current = false;
      setAuthLoading(false);
      setAuthInitialized(true);
    }
  };

  const handleResendVerificationEmail = async () => {
    setAuthError("");
    setAuthNotice("");
    setAuthLoading(true);
    try {
      const currentUser = auth.currentUser;
      if (!currentUser || currentUser.emailVerified) {
        setAuthError("There is no unverified email account to resend verification for.");
        return false;
      }
      if (!currentUser.providerData.some(({ providerId }) => providerId === "password")) {
        setAuthError("Email verification resend is only available for email and password accounts.");
        return false;
      }
      await sendEmailVerification(currentUser, verificationActionSettings());
      setAuthNotice(`Verification email sent to ${currentUser.email}.`);
      return true;
    } catch (error) {
      setAuthError(firebaseErrorMessage(error));
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyEmail = async () => {
    setAuthError("");
    setAuthNotice("");
    setAuthLoading(true);
    try {
      const currentUser = auth.currentUser;
      if (!currentUser || !currentUser.providerData.some(({ providerId }) => providerId === "password")) {
        setAuthError("Sign in with the email account you are verifying, then try again.");
        return false;
      }

      await currentUser.reload();
      const refreshedUser = auth.currentUser;
      if (!refreshedUser?.emailVerified) {
        setPendingVerificationUser(refreshedUser || currentUser);
        setAuthError("Your email is not verified yet. Open the link in your email, then check again.");
        return false;
      }

      setAuthNotice("Email verified. Signing you in…");
      return await syncFirebaseUser(refreshedUser, true);
    } catch (error) {
      setAuthError(firebaseErrorMessage(error));
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const handleReturnToSignIn = async () => {
    setAuthError("");
    setAuthNotice("");
    setAuthLoading(true);
    try {
      await signOut(auth);
      setPendingVerificationUser(null);
      setVerificationIsNewAccount(false);
      newlyCreatedUid.current = null;
      setUser(null);
      try {
        localStorage.removeItem("user");
      } catch (error) {
        console.error("Could not clear the saved user session:", error?.message);
      }
      return true;
    } catch (error) {
      setAuthError("Could not return to sign in. Please try again.");
      return false;
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePasswordReset = async (email) => {
    setAuthError("");
    setAuthNotice("");
    setAuthLoading(true);
    try {
      await sendPasswordResetEmail(auth, email.trim());
    } catch (error) {
      if (error?.code !== "auth/user-not-found" && error?.code !== "auth/email-not-found") {
        setAuthError(firebaseErrorMessage(error));
        setAuthLoading(false);
        return false;
      }
    }

    setAuthNotice("If an account exists for this email, password reset instructions will be sent.");
    setAuthLoading(false);
    return true;
  };

  const clearAuthError = useCallback(() => setAuthError(""), []);
  const clearAuthNotice = useCallback(() => setAuthNotice(""), []);

  const syncFirebaseUser = async (firebaseUser, forceRefresh = false) => {
    if (sessionSyncInProgress.current) return false;
    sessionSyncInProgress.current = true;
    setAuthLoading(true);
    setAuthError("");
    let backendSessionCreated = false;
    try {
      const firebaseToken = await firebaseUser.getIdToken(forceRefresh);
      if (typeof firebaseToken !== "string" || !firebaseToken.trim()) {
        throw new Error("Firebase did not provide an ID token.");
      }
      const response = await axiosInstance.post("/user/login", {}, {
        headers: { Authorization: `Bearer ${firebaseToken.trim()}` },
      });

      if (response.data.otpRequired) {
        const otp = window.prompt("A new device was detected. Enter the 6-digit code sent to your email:");
        if (!otp) throw new Error("Login verification was cancelled.");
        const verified = await axiosInstance.post("/user/verify-otp", {
          auditId: response.data.loginAudit?._id,
          otp,
        });
        backendSessionCreated = true;
        login(verified.data.result, verified.data.isAdmin);
      } else {
        backendSessionCreated = true;
        login(response.data.result, response.data.isAdmin);
      }
      return true;
    } catch (error) {
      const message = error?.response ? backendErrorMessage(error) : error?.message || "Unable to sign in.";
      console.error("Sign-in failed:", message);
      setAuthError(message);

      if (backendSessionCreated) {
        try {
          await axiosInstance.post("/user/logout");
        } catch (logoutError) {
          if (logoutError?.response?.status !== 401) {
            console.error(
              "Could not revoke the server session after sign-in failed:",
              logoutError?.response?.data?.message || logoutError?.message
            );
          }
        }
      }

      setUser(null);
      try {
        localStorage.removeItem("user");
      } catch (storageError) {
        console.error("Could not clear the saved user session:", storageError?.message);
      }
      try {
        await signOut(auth);
      } catch (signOutError) {
        console.error("Could not clear Firebase sign-in:", signOutError?.message);
      }
      return false;
    } finally {
      sessionSyncInProgress.current = false;
      setAuthLoading(false);
      setAuthInitialized(true);
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser && registrationInProgress.current) {
        return;
      }

      if (!firebaseUser) {
        setUser(null);
        setPendingVerificationUser(null);
        setVerificationIsNewAccount(false);
        newlyCreatedUid.current = null;
        try {
          localStorage.removeItem("user");
        } catch (error) {
          console.error("Could not clear the saved user session:", error?.message);
        }
        setAuthLoading(false);
        setAuthInitialized(true);
        return;
      }

      if (
        !firebaseUser.emailVerified &&
        firebaseUser.providerData.some(({ providerId }) => providerId === "password")
      ) {
        setUser(null);
        setPendingVerificationUser(firebaseUser);
        setVerificationIsNewAccount(newlyCreatedUid.current === firebaseUser.uid);
        setAuthError("Please verify your email address before signing in.");
        try {
          localStorage.removeItem("user");
        } catch (storageError) {
          console.error("Could not clear the saved user session:", storageError?.message);
        }
        setAuthLoading(false);
        setAuthInitialized(true);
        return;
      }

      setPendingVerificationUser(null);
      setVerificationIsNewAccount(false);
      await syncFirebaseUser(firebaseUser);
    });

    return () => unsubscribe();
  }, []);

  return (
    <UserContext.Provider
      value={{
        user,
        login,
        logout,
        handlegooglesignin,
        authError,
        authNotice,
        authLoading,
        authInitialized,
        pendingVerificationUser,
        verificationIsNewAccount,
        clearAuthError,
        clearAuthNotice,
        handleEmailSignIn,
        handleEmailRegistration,
        handleResendVerificationEmail,
        handleVerifyEmail,
        handleReturnToSignIn,
        handlePasswordReset,
      }}
    >
      {children}
    </UserContext.Provider>
  );
};

export const useUser = () => useContext(UserContext);
