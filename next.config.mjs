/** @type {import('next').NextConfig} */
const nextConfig = {
  // NEXT_OUTPUT=export produces a static build for GitHub Pages / Netlify Drop;
  // the agent then calls its free external tools directly from the browser.
  output: process.env.NEXT_OUTPUT === "export" ? "export" : undefined,
};
export default nextConfig;
