export const getMongoConnectionOptions = (env = process.env) => {
  const configuredName = typeof env.MONGODB_DB_NAME === "string" ? env.MONGODB_DB_NAME.trim() : "";

  if (env.NODE_ENV === "production" && !configuredName) {
    throw new Error("MONGODB_DB_NAME must be set to a non-empty database name in production");
  }

  // In development and tests, an unset name preserves MongoDB's existing URI
  // behavior (database from the URI, or the driver's default when omitted).
  return configuredName ? { dbName: configuredName } : {};
};
