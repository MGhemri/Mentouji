// Vérifie que chaque application mobile a une version cohérente et INDÉPENDANTE de l'autre :
// versionName semver identique dans app.json et package.json, versionCode entier >= 1, identifiants figés.
import { readFileSync } from "node:fs";

const APPS = [
  { dir: "apps/buyer-mobile", pkg: "dz.mentouji.app" },
  { dir: "apps/seller-mobile", pkg: "dz.mentouji.pro" },
];
const errors = [];
for (const a of APPS) {
  const app = JSON.parse(readFileSync(`${a.dir}/app.json`, "utf8")).expo;
  const pkg = JSON.parse(readFileSync(`${a.dir}/package.json`, "utf8"));
  if (!/^\d+\.\d+\.\d+$/.test(app.version))
    errors.push(`${a.dir}: version « ${app.version} » non semver`);
  if (app.version !== pkg.version)
    errors.push(`${a.dir}: app.json ${app.version} ≠ package.json ${pkg.version}`);
  if (!Number.isInteger(app.android?.versionCode) || app.android.versionCode < 1)
    errors.push(`${a.dir}: android.versionCode doit être un entier >= 1`);
  if (app.android?.package !== a.pkg)
    errors.push(`${a.dir}: identifiant Android ${app.android?.package} ≠ ${a.pkg}`);
  if (app.ios?.bundleIdentifier !== a.pkg) errors.push(`${a.dir}: identifiant iOS inattendu`);
  console.log(`${a.pkg} : ${app.version} (versionCode ${app.android?.versionCode})`);
}
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
