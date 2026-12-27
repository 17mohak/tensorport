import type { NextConfig } from "next";

/** The site is plain files. Anything not prepared ahead is asked of NEXT_PUBLIC_API_URL. */
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
};

export default nextConfig;
