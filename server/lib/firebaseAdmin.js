import fs from "node:fs";
import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

const configurationError = (message, cause) => {
  const error = new Error(message);
  error.code = "FIREBASE_ADMIN_CONFIGURATION";
  if (cause) error.cause = cause;
  return error;
};

export function validateServiceAccount(serviceAccount, projectId) {
  if (!serviceAccount || typeof serviceAccount !== "object" || Array.isArray(serviceAccount)) {
    throw configurationError("Firebase Admin service-account JSON must be an object.");
  }
  if (serviceAccount.type !== "service_account") {
    throw configurationError("Firebase Admin credentials must be a service-account JSON file.");
  }
  if (typeof serviceAccount.project_id !== "string" || serviceAccount.project_id !== projectId) {
    throw configurationError("Firebase Admin service-account project_id must match FIREBASE_PROJECT_ID.");
  }
  if (typeof serviceAccount.client_email !== "string" || !serviceAccount.client_email.trim()) {
    throw configurationError("Firebase Admin service-account JSON is missing client_email.");
  }
  if (
    typeof serviceAccount.private_key !== "string" ||
    !/-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----/.test(serviceAccount.private_key)
  ) {
    throw configurationError("Firebase Admin service-account JSON is missing a valid private_key.");
  }
  return serviceAccount;
}

function parseServiceAccountJson(json, source) {
  try {
    return JSON.parse(json);
  } catch (error) {
    throw configurationError(`${source} must contain valid JSON.`, error);
  }
}

function loadServiceAccount(projectId) {
  const inlineJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (inlineJson) {
    return validateServiceAccount(
      parseServiceAccountJson(inlineJson, "FIREBASE_SERVICE_ACCOUNT_JSON"),
      projectId
    );
  }

  const credentialPath = process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim();
  if (!credentialPath) return null;

  let contents;
  try {
    contents = fs.readFileSync(credentialPath, "utf8");
  } catch (error) {
    throw configurationError(
      "The file referenced by GOOGLE_APPLICATION_CREDENTIALS cannot be read.",
      error
    );
  }
  return validateServiceAccount(
    parseServiceAccountJson(contents, "The file referenced by GOOGLE_APPLICATION_CREDENTIALS"),
    projectId
  );
}

function getAdminApp() {
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim();
  if (!projectId) {
    throw configurationError("FIREBASE_PROJECT_ID is required for Firebase token verification.");
  }

  const apps = getApps();
  if (apps.length) {
    const app = apps[0];
    if (app.options.projectId && app.options.projectId !== projectId) {
      throw configurationError("The initialized Firebase Admin app uses a different project.");
    }
    return app;
  }

  let credential;
  try {
    const serviceAccount = loadServiceAccount(projectId);
    credential = serviceAccount
      ? cert(serviceAccount)
      : applicationDefault();
  } catch (error) {
    if (error?.code === "FIREBASE_ADMIN_CONFIGURATION") throw error;
    throw configurationError("Firebase Admin credentials are invalid or unavailable.", error);
  }

  try {
    return initializeApp({ credential, projectId });
  } catch (error) {
    throw configurationError("Firebase Admin credentials could not be initialized.", error);
  }
}

export async function verifyFirebaseIdToken(token) {
  if (typeof token !== "string" || token.trim().split(".").length !== 3) {
    const error = new Error("Firebase ID token is missing or malformed.");
    error.code = "auth/argument-error";
    throw error;
  }

  const app = getAdminApp();
  try {
    return await getAuth(app).verifyIdToken(token.trim(), true);
  } catch (error) {
    if (
      error instanceof TypeError &&
      /reading ['"]?length['"]?/.test(String(error.message))
    ) {
      throw configurationError("Firebase Admin credentials are invalid or unavailable.", error);
    }
    throw error;
  }
}
