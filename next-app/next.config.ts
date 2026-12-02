import type { NextConfig } from "next";

const config: NextConfig = {
  agentRules: false,
  devIndicators: false,
  // This app lives in next-app/ inside a repository that has its own package.json and lockfile.
  // Pin the project root here so a local `npm run dev` doesn't pick up the repository root's config.
  turbopack: { root: process.cwd() },
};

export default config;
