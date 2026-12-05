// Module hooks that let plain Node import the site's data files (src/data/*.ts)
// the way Vite does: extensionless imports, ?raw sketch files, JSON, and an
// empty import.meta.env. Load with `--import ./scripts/lib/site-data.mjs`.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export async function resolve(spec, ctx, next) {
  if ((spec.startsWith(".") || spec.startsWith("/")) && ctx.parentURL?.startsWith("file:")) {
    const [path, query] = spec.split("?");
    const base = new URL(path, ctx.parentURL);
    if (query === "raw") return { url: `${base.href}?raw`, format: "module", shortCircuit: true };
    const file = fileURLToPath(base);
    if (!existsSync(file) || !/\.[a-z]+$/i.test(file)) {
      for (const ext of [".ts", "/index.ts", ".js"]) if (existsSync(file + ext)) return { url: base.href + ext, shortCircuit: true };
    }
  }
  return next(spec, ctx);
}

export async function load(url, ctx, next) {
  if (url.endsWith("?raw")) {
    const text = readFileSync(fileURLToPath(url.slice(0, -4)), "utf8");
    return { format: "module", shortCircuit: true, source: `export default ${JSON.stringify(text)};` };
  }
  if (url.endsWith(".json")) return next(url, { ...ctx, importAttributes: { type: "json" } });
  if (url.endsWith(".ts") && url.includes("/src/")) {
    const loaded = await next(url, ctx);
    return { ...loaded, source: `import.meta.env ??= {};\n${loaded.source ?? readFileSync(fileURLToPath(url), "utf8")}` };
  }
  return next(url, ctx);
}
