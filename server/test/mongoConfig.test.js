import test from "node:test";
import assert from "node:assert/strict";
import { getMongoConnectionOptions } from "../lib/mongoConfig.js";

test("production requires MONGODB_DB_NAME when it is missing", () => {
  assert.throws(
    () => getMongoConnectionOptions({ NODE_ENV: "production" }),
    /MONGODB_DB_NAME must be set/,
  );
});

test("production rejects empty or whitespace-only database names", () => {
  for (const value of ["", "   "]) {
    assert.throws(
      () => getMongoConnectionOptions({ NODE_ENV: "production", MONGODB_DB_NAME: value }),
      /MONGODB_DB_NAME must be set/,
    );
  }
});

test("a valid database name is trimmed and passed explicitly to Mongoose", () => {
  assert.deepEqual(
    getMongoConnectionOptions({ NODE_ENV: "production", MONGODB_DB_NAME: "  yourtube_prod  " }),
    { dbName: "yourtube_prod" },
  );
});

test("development and test retain URI/default database selection when the name is unset", () => {
  assert.deepEqual(getMongoConnectionOptions({ NODE_ENV: "development" }), {});
  assert.deepEqual(getMongoConnectionOptions({ NODE_ENV: "test", MONGODB_DB_NAME: " " }), {});
});
