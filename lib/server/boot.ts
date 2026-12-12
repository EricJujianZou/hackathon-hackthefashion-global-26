import "server-only";
import { getDb } from "./db";
import { getQueue } from "./queue";
import { runSeed } from "./seed";

const g = globalThis as unknown as { __preflightBoot?: Promise<void> };

/** Opens the database, applies the seed and starts the try-on queue, once per process. */
export function boot(): Promise<void> {
  if (!g.__preflightBoot) {
    g.__preflightBoot = (async () => {
      getDb();
      await runSeed();
      getQueue().start();
    })().catch((err) => {
      console.error("[boot] failed:", err instanceof Error ? err.message : err);
    });
  }
  return g.__preflightBoot;
}
