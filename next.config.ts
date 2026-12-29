import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Allow the dev server to be opened through the Arena live-preview proxy
  // (*.e2b.app) without Next blocking cross-origin asset/HMR requests.
  allowedDevOrigins: ["*.e2b.app"],
};

export default nextConfig;
