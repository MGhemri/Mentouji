// Copie octet pour octet les logos (version nettoyée validée, originaux vérifiés) vers les apps (noms ASCII). Aucune transformation.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(
  readFileSync(path.join(root, "packages/brand/src/manifest.json"), "utf8"),
);
const srcDir = path.join(root, "design/logos");
const cleanDir = path.join(root, "design/proposals/logos-propres");
const byNfc = new Map(readdirSync(srcDir).map((f) => [f.normalize("NFC"), f]));
const targets = [
  [
    "apps/web/public/brand",
    ["logo-main.png", "logo-public.png", "logo-dark.png", "icon-public.png"],
  ],
  ["apps/backoffice/public/brand", ["logo-main.png", "logo-dark.png", "icon-public.png"]],
  [
    "apps/buyer-mobile/assets/brand",
    ["logo-public.png", "logo-business.png", "icon-public.png", "icon-business.png"],
  ],
  ["apps/seller-mobile/assets/brand", ["logo-pro.png", "icon-pro.png"]],
];
for (const [dir, assets] of targets) {
  mkdirSync(path.join(root, dir), { recursive: true });
  for (const asset of assets) {
    const entry = manifest.logos.find((l) => l.asset === asset);
    if (!entry) throw new Error(`Asset hors manifeste : ${asset}`);
    // Les originaux doivent rester inchangés ; les applications utilisent la version nettoyée validée (empreinte verrouillée).
    const orig = readFileSync(path.join(srcDir, byNfc.get(entry.source.normalize("NFC"))));
    if (createHash("sha256").update(orig).digest("hex") !== entry.sha256)
      throw new Error(`Logo officiel modifié : ${entry.source}`);
    const buf = readFileSync(path.join(cleanDir, asset));
    if (createHash("sha256").update(buf).digest("hex") !== entry.cleanSha256)
      throw new Error(`Logo nettoyé modifié : ${asset}`);
    writeFileSync(path.join(root, dir, asset), buf);
  }
}
// Icônes d'application (iOS opaque, premier plan Android adaptatif) : versions validées, empreintes verrouillées.
for (const icon of manifest.appIcons) {
  const buf = readFileSync(path.join(cleanDir, "icones-app", icon.source));
  if (createHash("sha256").update(buf).digest("hex") !== icon.sha256)
    throw new Error(`Icône d'application modifiée : ${icon.source}`);
  writeFileSync(path.join(root, "apps", icon.app, "assets/brand", icon.asset), buf);
}
// Notices de licence des polices : livrées avec chaque build (obligation OFL-1.1).
const notices = readFileSync(path.join(root, "docs/THIRD-PARTY-NOTICES.md"));
for (const dir of [
  "apps/web/public",
  "apps/backoffice/public",
  "apps/buyer-mobile/assets",
  "apps/seller-mobile/assets",
]) {
  mkdirSync(path.join(root, dir), { recursive: true });
  writeFileSync(path.join(root, dir, "third-party-notices.txt"), notices);
}
console.log("Logos nettoyés validés et notices de licence synchronisés (octet pour octet).");
