import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)), "server-only": fileURLToPath(new URL("./test/local/empty.ts", import.meta.url)) } },
  // The tests write their log elsewhere, so logs/app.log only has what the app did.
  test: { include: ["test/*.test.ts"], fileParallelism: false, env: { LOG_FILE: "/tmp/koya-test.log" } },
})
