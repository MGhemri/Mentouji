// Vérifie que chaque chemin cité entre accents graves dans docs/TRACABILITE.md existe.
import { existsSync, readFileSync } from "node:fs";
const md = readFileSync("docs/TRACABILITE.md", "utf8");
const paths = new Set(
  [...md.matchAll(/`([\w@./-]+\.(?:ts|tsx|sql|mjs|sh|md|json|css))`/g)].map((m) => m[1]),
);
const missing = [...paths].filter((p) => !existsSync(p));
if (missing.length) {
  console.error("Chemins introuvables dans TRACABILITE.md :\n" + missing.join("\n"));
  process.exit(1);
}
console.log(`Traçabilité : ${paths.size} chemins vérifiés.`);
