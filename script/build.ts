import { build as viteBuild } from "vite";
import { build as esbuild } from "esbuild";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");

const aliasPlugin = {
  name: "local-aliases",
  setup(build: any) {
    build.onResolve({ filter: /^@shared\// }, (args: any) => ({
      path: path.join(root, "shared", args.path.replace(/^@shared\//, "")),
    }));
    build.onResolve({ filter: /^@\// }, (args: any) => ({
      path: path.join(root, "client", "src", args.path.replace(/^@\//, "")),
    }));
  },
};

console.log("Building Vite client...");
await viteBuild({ configFile: path.join(root, "vite.config.ts") });

console.log("Building Express server...");
await esbuild({
  entryPoints: [path.join(root, "server", "index.ts")],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  outfile: path.join(root, "dist", "index.cjs"),
  packages: "external",
  plugins: [aliasPlugin],
  sourcemap: true,
});

console.log("Build complete.");
