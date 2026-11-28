import type { NextConfig } from "next";

/**
 * Panugo Chart Lab is a fully client-side tool: audio never leaves the browser.
 * A static export keeps the deployment target Cloudflare Pages friendly
 * (build once, upload `out/`, no Node server, no adapter required).
 */
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
  // Allows the hosted preview origin to reach `next dev` from this workspace.
  allowedDevOrigins: ["*.freebuff.site", "*.agent37.app", "127.0.0.1"],
};

export default nextConfig;
