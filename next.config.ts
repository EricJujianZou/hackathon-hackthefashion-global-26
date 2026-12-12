import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // better-sqlite3 is a native module and must not be bundled.
  serverExternalPackages: ["better-sqlite3"],
  // Result files reach the browser byte for byte, so their AI label metadata stays.
  images: { unoptimized: true },
};

export default nextConfig;
