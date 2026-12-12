// Runs once when the Next.js server starts: opens the database, applies the seed (house model
// and pinned run) and starts the try-on queue. It does nothing in the Edge runtime and during
// `next build`.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  const { boot } = await import("./lib/server/boot");
  await boot();
}
