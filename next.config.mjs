const isGhPages = process.env.GITHUB_PAGES === "true";
const basePath = isGhPages ? "/rong-ruean-pos" : "";

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(isGhPages
    ? {
        output: "export",
        trailingSlash: true,
        basePath,
      }
    : {}),
  env: {
    NEXT_PUBLIC_BASE_PATH: basePath,
    NEXT_PUBLIC_STATIC_MODE: isGhPages ? "true" : "false",
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
