// Génère packages/design-tokens depuis design/tokens.json (source unique). `--check` : échoue si désynchronisé.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = JSON.parse(readFileSync(path.join(root, "design/tokens.json"), "utf8"));
const outTs = path.join(root, "packages/design-tokens/src/tokens.generated.ts");
const outCss = path.join(root, "packages/design-tokens/src/tokens.css");

const kebab = (s) => s.replace(/([A-Z])/g, "-$1").toLowerCase();
const ts =
  `// GÉNÉRÉ par scripts/gen-tokens.mjs depuis design/tokens.json — ne pas modifier à la main.\n` +
  `export const tokens = ${JSON.stringify(src, null, 2)} as const;\n`;

const lines = [];
for (const [group, values] of Object.entries(src.color))
  for (const [k, v] of Object.entries(values))
    lines.push(`  --color-${kebab(group)}-${kebab(k)}: ${v};`);
src.space.forEach((v, i) => lines.push(`  --space-${i}: ${v}px;`));
for (const [k, v] of Object.entries(src.radius)) lines.push(`  --radius-${k}: ${v}px;`);
for (const [k, v] of Object.entries(src.font.size))
  lines.push(`  --font-size-${kebab(k)}: ${v}px;`);
for (const [k, v] of Object.entries(src.font.lineHeight)) lines.push(`  --line-height-${k}: ${v};`);
for (const [k, v] of Object.entries(src.motion)) lines.push(`  --motion-${k}: ${v}ms;`);
lines.push(`  --touch-target: ${src.touchTarget}px;`);
// Les noms « Variable » correspondent aux polices auto-hébergées (Fontsource, OFL-1.1) ; piles de repli système sinon.
lines.push(
  `  --font-display: "${src.font.display} Variable", "${src.font.display}", Georgia, serif;`,
);
lines.push(
  `  --font-body: "${src.font.body} Variable", "${src.font.body}", system-ui, sans-serif;`,
);
lines.push(
  `  --font-arabic: "${src.font.arabic} Variable", "${src.font.arabic}", "Segoe UI", Tahoma, sans-serif;`,
);
const css = `/* GÉNÉRÉ depuis design/tokens.json — ne pas modifier à la main. */\n:root {\n${lines.join("\n")}\n}\n`;

if (process.argv.includes("--check")) {
  const same =
    existsSync(outTs) &&
    existsSync(outCss) &&
    readFileSync(outTs, "utf8") === ts &&
    readFileSync(outCss, "utf8") === css;
  if (!same) {
    console.error("Tokens désynchronisés : lancer `pnpm gen:tokens`.");
    process.exit(1);
  }
  console.log("Tokens à jour.");
} else {
  writeFileSync(outTs, ts);
  writeFileSync(outCss, css);
  console.log("Tokens générés.");
}
