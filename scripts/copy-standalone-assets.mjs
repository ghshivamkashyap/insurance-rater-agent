// After `next build`, copy static assets next to the standalone server so `npm start`
// (node .next/standalone/server.js) serves them locally. The Dockerfile copies them itself.
import { cpSync, existsSync } from "node:fs";

if (existsSync(".next/standalone")) {
  cpSync(".next/static", ".next/standalone/.next/static", { recursive: true });
  cpSync("public", ".next/standalone/public", { recursive: true });
}
