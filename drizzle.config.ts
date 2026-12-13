import { defineConfig } from "drizzle-kit";

// No credentials in this file: everything comes from the environment.
// Falls back to a password-less local default for convenience only.
const url = process.env.DATABASE_URL ?? "postgresql://postgres@127.0.0.1:5432/app_db";

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  dbCredentials: { url },
});
