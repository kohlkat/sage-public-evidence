/** @type {import('next').NextConfig} */
const nextConfig = {
  // The downloadable evidence archive is verified separately from the live API.
  ...(process.env.SAGE_ARCHIVE_CHECK === "1" ? { output: "export" } : {}),
  poweredByHeader: false,
  trailingSlash: true,
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
