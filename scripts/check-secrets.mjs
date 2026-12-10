// Contrôle simple de secrets dans les fichiers suivis par git (complète le secret scanning GitHub).
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const patterns = [
  [/-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/, "clé privée"],
  [/\bsk_(live|test)_[A-Za-z0-9]{16,}/, "clé de type Stripe"],
  [/\bAKIA[0-9A-Z]{16}\b/, "clé AWS"],
  [/\beyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}/, "JWT en clair"],
  [/\bsbp_[a-f0-9]{30,}/, "jeton Supabase"],
  [/\bghp_[A-Za-z0-9]{30,}/, "jeton GitHub"],
];
const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean);
let bad = 0;
for (const f of files) {
  if (/\.(png|jpe?g|ttf|woff2?|lock|yaml)$/i.test(f) && !f.endsWith("ci.yml")) continue;
  let text;
  try {
    text = readFileSync(f, "utf8");
  } catch {
    continue;
  }
  for (const [re, label] of patterns)
    if (re.test(text)) {
      console.error(`Secret probable (${label}) : ${f}`);
      bad++;
    }
}
if (bad) process.exit(1);
console.log(`Aucun secret détecté (${files.length} fichiers suivis).`);
