import { defineConfig } from "@neon/config/v1";

export default defineConfig({
  // Declare your Neon services here
  preview: {
    realtime: true,
  },
  auth: true,
  functions: {
    hello: { name: "Hello World", source: "./hello.ts" },
    api: {
      name: "SpotShelf API",
      source: "./functions/api.ts",
      env: {
        NEON_REALTIME_SECRET: {
          value: process.env.NEON_REALTIME_SECRET,
          required: true,
        },
        GEMINI_API_KEY: {
          value: process.env.GEMINI_API_KEY,
          required: true,
        },
        GEMINI_MODEL: {
          value: process.env.GEMINI_MODEL || "gemini-3.8-flash",
          required: false,
        },
      },
    },
  },
  buckets: {
    // Private bucket for SpotShelf screenshot uploads (branching with DB)
    uploads: { access: "private" },
  },
  // Branch policy: per-branch tuning
  branch: (branch) => {
    if (branch.isDefault) {
      // Default branch: no overrides, uses project defaults
      return {};
    }
    if (!branch.exists) {
      // New non-default branches: auto-expire
      // Run `neon checkout <name>` to create a new branch with these settings
      return { ttl: "7d" };
    }
    // Existing branch: no changes
    return {};
  },
});
