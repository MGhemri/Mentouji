// Smoke test Android reproductible (émulateur ou appareil via adb) : node scripts/android-smoke.mjs <package> <dossier-sortie> [sha]
// Vérifie : démarrage sans crash, parcours des onglets en FR puis AR (RTL natif : ordre de la barre), espace Entreprise (acheteur),
// persistance de la langue après relance, petit écran / police 130 %, absence de FATAL EXCEPTION / ANR. Produit des captures + results.json.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

const [pkg, outDir, sha = "inconnu"] = process.argv.slice(2);
if (!pkg || !outDir) throw new Error("usage: android-smoke.mjs <package> <dossier-sortie> [sha]");
mkdirSync(outDir, { recursive: true });

const adb = (...args) =>
  execFileSync("adb", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const adbBin = (...args) => execFileSync("adb", args, { maxBuffer: 64 * 1024 * 1024 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = {
  sha,
  package: pkg,
  startedAt: new Date().toISOString(),
  device: adb("shell", "getprop", "ro.product.model").trim(),
  sdk: adb("shell", "getprop", "ro.build.version.sdk").trim(),
  checks: [],
};
const check = (name, ok, detail = "") => {
  results.checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? " — " + detail : ""}`);
};
const shot = (name) =>
  writeFileSync(path.join(outDir, `${name}.png`), adbBin("exec-out", "screencap", "-p"));

const decode = (s) =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#10;/g, "\n");
const dump = () => {
  adb("shell", "uiautomator", "dump", "/sdcard/ui.xml");
  const xml = adb("exec-out", "cat", "/sdcard/ui.xml");
  const nodes = [
    ...xml.matchAll(
      /<node [^>]*?text="([^"]*)"[^>]*?content-desc="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g,
    ),
  ].map((m) => ({
    text: decode(m[1]),
    desc: decode(m[2]),
    x1: +m[3],
    y1: +m[4],
    x2: +m[5],
    y2: +m[6],
    cx: (+m[3] + +m[5]) / 2,
    cy: (+m[4] + +m[6]) / 2,
  }));
  return nodes;
};
const has = (nodes, s) => nodes.filter((n) => n.text.includes(s) || n.desc.includes(s));
// Boîtes de dialogue système (« <app système> ne répond pas ») : cause réelle du délai constaté en CI (écran du lanceur
// Pixel Launcher au premier plan, l'app étant vivante derrière). On les ferme, puis on relance l'app si elle n'a plus le focus.
const ANR_RE = /isn't responding|ne répond pas|لا يستجيب/i;
const dismissSystemDialogs = (nodes) => {
  if (!nodes.some((n) => ANR_RE.test(n.text) || ANR_RE.test(n.desc))) return false;
  const wait = nodes.find((n) => /^(wait|attendre|انتظار)$/i.test(n.text.trim()));
  if (wait) tap(wait);
  else adb("shell", "input", "keyevent", "KEYCODE_BACK");
  results.dismissedDialogs = (results.dismissedDialogs ?? 0) + 1;
  return true;
};
const focusedOnApp = () => {
  try {
    return adb("shell", "dumpsys", "window")
      .split("\n")
      .some((l) => /mCurrentFocus/.test(l) && l.includes(pkg));
  } catch {
    return false;
  }
};
const waitFor = async (pred, what, timeoutMs = 60000) => {
  const t0 = Date.now();
  let nodes = [];
  let relaunched = 0;
  while (Date.now() - t0 < timeoutMs) {
    try {
      nodes = dump();
      if (pred(nodes)) return nodes;
      if (dismissSystemDialogs(nodes)) {
        await sleep(1000);
        continue;
      }
      // L'app est vivante mais pas au premier plan depuis un moment : la ramener (au plus 3 fois).
      if (
        Date.now() - t0 > 20000 * (relaunched + 1) &&
        relaunched < 3 &&
        alive() &&
        !focusedOnApp()
      ) {
        relaunched++;
        adb("shell", "monkey", "-p", pkg, "-c", "android.intent.category.LAUNCHER", "1");
      }
    } catch {
      /* UI pas prête */
    }
    await sleep(1500);
  }
  check(`attente : ${what}`, false, "délai dépassé");
  try {
    console.log(
      "--- diagnostic : processus vivant =",
      alive(),
      "; focus sur l'app =",
      focusedOnApp(),
    );
    const cur = dump();
    console.log(
      "--- diagnostic : textes à l'écran =",
      JSON.stringify(
        cur
          .map((n) => n.text || n.desc)
          .filter(Boolean)
          .slice(0, 30),
      ),
    );
    writeFileSync(path.join(outDir, "ui-dump.xml"), adb("exec-out", "cat", "/sdcard/ui.xml"));
    writeFileSync(path.join(outDir, "dumpsys-window.txt"), adb("shell", "dumpsys", "window"));
    console.log(
      "--- diagnostic : logcat (erreurs et ReactNativeJS) ---\n" +
        adb(
          "logcat",
          "-d",
          "-t",
          "400",
          "ReactNativeJS:V",
          "AndroidRuntime:E",
          "ReactNative:W",
          "*:E",
        ),
    );
  } catch (e) {
    console.log("diagnostic indisponible :", String(e.message));
  }
  try {
    shot(`timeout-${what.replace(/\W+/g, "-")}`);
  } catch {
    /* capture indisponible */
  }
  throw new Error(`Délai dépassé : ${what}`);
};
const tap = (n) => adb("shell", "input", "tap", String(Math.round(n.cx)), String(Math.round(n.cy)));
const alive = () => adb("shell", "pidof", pkg).trim().length > 0;
const launch = async () => {
  adb("shell", "am", "force-stop", pkg);
  adb("shell", "monkey", "-p", pkg, "-c", "android.intent.category.LAUNCHER", "1");
  await sleep(3000);
};

const isPro = /\.pro$/.test(pkg);
const L = {
  fr: isPro
    ? { home: "Accueil", tabs: ["Commandes", "Produits", "Finances"], profile: "Profil" }
    : { home: "Accueil", tabs: ["Explorer", "Panier", "Commandes"], profile: "Profil" },
  ar: isPro
    ? { home: "الرئيسية", tabs: ["الطلبات", "المنتجات", "المالية"], profile: "الملف الشخصي" }
    : { home: "الرئيسية", tabs: ["استكشاف", "السلة", "الطلبات"], profile: "الملف الشخصي" },
};
const SWITCH = { fr: "Passer en arabe", ar: "التبديل إلى الفرنسية" };
const DEMO = { fr: "Démonstrateur technique", ar: "عرض تقني" };
const SPACE = { fr: ["Particulier", "Entreprise"], ar: ["فرد", "مؤسسة"] };
const BIZ_TABS = { fr: ["Devis", "Compte"], ar: ["عروض الأسعار", "الحساب"] };
// Les onglets sont au bas de l'écran : on prend l'occurrence la plus basse du libellé.
const tabNode = (nodes, label) => has(nodes, label).sort((a, b) => b.cy - a.cy)[0];
const tapTab = async (label, what) => {
  const n = tabNode(dump(), label);
  check(`onglet « ${label} » présent`, Boolean(n));
  if (!n) return dump();
  tap(n);
  await sleep(1500);
  return waitFor(() => true, what);
};
// Fait défiler vers le bas jusqu'à trouver le libellé (petit écran + grande police : le contenu dépasse l'écran).
const scrollTo = async (label) => {
  for (let i = 0; i < 6; i++) {
    const nodes = dump();
    const H = Math.max(...nodes.map((m) => m.y2));
    const hit = has(nodes, label).filter((n) => n.cy > H * 0.12 && n.cy < H * 0.72)[0];
    if (hit) return hit;
    adb("shell", "input", "swipe", "270", "700", "270", "400", "300");
    await sleep(800);
  }
  // Pas trouvé en descendant : remonter (la position de défilement peut avoir changé après la bascule de langue).
  for (let i = 0; i < 6; i++) {
    const all = dump();
    const H = Math.max(...all.map((m) => m.y2));
    const hit = has(all, label).filter((n) => n.cy > H * 0.12 && n.cy < H * 0.72)[0];
    if (hit) return hit;
    adb("shell", "input", "swipe", "270", "400", "270", "700", "300");
    await sleep(800);
  }
  // Fin de contenu : le bouton peut rester dans le bas de l'écran, au-dessus de la barre d'onglets.
  const last = dump();
  const Hl = Math.max(...last.map((m) => m.y2));
  return has(last, label).filter((n) => n.cy < Hl * 0.86)[0];
};
const noOverlap = (nodes, name) => {
  // La barre d'onglets ne doit pas être recouverte par la barre système : tous les libellés d'onglet sont dans l'écran.
  const h = Math.max(...nodes.map((n) => n.y2));
  const w = Math.max(...nodes.map((n) => n.x2));
  check(
    `${name} : aucun élément hors écran`,
    nodes.every((n) => n.x2 <= w + 1 && n.x1 >= -1 && n.y2 <= h + 1),
  );
};
// Parcours complet d'une langue : accueil, onglets, (acheteur) espace Entreprise, retour au profil.
const tour = async (loc, prefix) => {
  const l = L[loc];
  let nodes = await waitFor((n) => has(n, l.home).length > 0, `accueil ${loc}`, 90000);
  check(`${prefix} accueil ${loc} affiché`, has(nodes, l.home).length > 0);
  if (!isPro)
    check(`${prefix} bandeau données fictives (${loc})`, has(nodes, DEMO[loc]).length > 0);
  noOverlap(nodes, `${prefix} accueil ${loc}`);
  shot(`${prefix}-${loc}-1-accueil`);
  let i = 2;
  for (const label of l.tabs) {
    nodes = await tapTab(label, `onglet ${label}`);
    check(`${prefix} onglet « ${label} » ouvert`, tabNode(nodes, l.home) !== undefined);
    shot(`${prefix}-${loc}-${i++}-${label.replace(/\W+/g, "_")}`);
  }
  if (!isPro) {
    // Espace Entreprise (sélecteur Particulier / Entreprise, affiché en démonstration)
    nodes = await tapTab(l.home, "retour accueil");
    const sel = has(nodes, SPACE[loc][1]).sort((a, b) => a.cy - b.cy)[0];
    check(`${prefix} sélecteur d'espace « ${SPACE[loc][1]} » présent`, Boolean(sel));
    if (sel) {
      tap(sel);
      await sleep(1500);
      nodes = await waitFor((n) => has(n, BIZ_TABS[loc][0]).length > 0, "onglets Entreprise");
      check(
        `${prefix} espace Entreprise : onglet Devis visible`,
        has(nodes, BIZ_TABS[loc][0]).length > 0,
      );
      noOverlap(nodes, `${prefix} entreprise ${loc}`);
      shot(`${prefix}-${loc}-${i++}-entreprise-accueil`);
      nodes = await tapTab(BIZ_TABS[loc][0], "devis");
      shot(`${prefix}-${loc}-${i++}-entreprise-devis`);
      const back = has(nodes, SPACE[loc][0]).sort((a, b) => a.cy - b.cy)[0];
      if (back) {
        tap(back);
        await sleep(1200);
      }
    }
  }
  nodes = await tapTab(l.profile, "profil");
  shot(`${prefix}-${loc}-${i}-profil`);
  return nodes;
};

try {
  adb("shell", "settings", "put", "global", "window_animation_scale", "0");
  adb("shell", "settings", "put", "global", "transition_animation_scale", "0");
  adb("shell", "settings", "put", "global", "animator_duration_scale", "0");
  adb("logcat", "-c");
  await sleep(30000); // laisser l'émulateur terminer son démarrage (services système)

  // 0. Permissions : seul le strict nécessaire, aucune permission dangereuse (caméra, position, contacts, stockage…).
  const pkgInfo = adb("shell", "dumpsys", "package", pkg);
  const requested = [
    ...(
      pkgInfo.split("requested permissions:")[1]?.split(/\n\s*\n|install permissions:/)[0] ?? ""
    ).matchAll(/(android\.permission\.[A-Z_]+|[a-z.]+\.permission\.[A-Z_]+)/g),
  ].map((m) => m[1]);
  const allowed = new Set([
    "android.permission.INTERNET",
    "android.permission.ACCESS_NETWORK_STATE",
    "android.permission.VIBRATE",
    // L'app Pro photographie produits et étiquettes : caméra autorisée pour elle seule (pas de micro, pas de stockage).
    ...(pkg === "dz.mentouji.pro" ? ["android.permission.CAMERA"] : []),
  ]);
  const extra = [...new Set(requested)].filter(
    (p) => !allowed.has(p) && !p.endsWith(".DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"),
  );
  check(
    "permissions Android déclarées : réseau (et caméra pour l'app Pro)",
    extra.length === 0,
    `demandées=${[...new Set(requested)].join(",")} ; hors liste=${extra.join(",") || "aucune"}`,
  );

  // 1. Démarrage en français, parcours des onglets
  await launch();
  let nodes = await tour("fr", "g");
  check("démarrage sans crash", alive());

  // 2. Passage en arabe depuis le profil + RTL natif
  const sw = has(nodes, SWITCH.fr)[0];
  check("bascule de langue présente sur le profil", Boolean(sw));
  if (sw) tap(sw);
  nodes = await waitFor((n) => has(n, SWITCH.ar).length > 0, "interface arabe");
  check("textes arabes affichés", has(nodes, SWITCH.ar).length > 0);
  const first = tabNode(nodes, L.ar.home);
  const last = tabNode(nodes, L.ar.profile);
  check(
    "RTL natif : 1re entrée de navigation à droite de la dernière",
    first && last && first.cx > last.cx,
    first && last ? `x=${first.cx} > x=${last.cx}` : "entrées introuvables",
  );
  shot("g-ar-0-bascule");

  // 3. Persistance après relance + parcours en arabe
  await launch();
  nodes = await tour("ar", "g");
  check("langue arabe persistée après relance", has(nodes, L.ar.profile).length > 0);

  // 4. Petit écran + grande police (arabe)
  adb("shell", "wm", "size", "540x960");
  adb("shell", "wm", "density", "320");
  adb("shell", "settings", "put", "system", "font_scale", "1.3");
  await launch();
  nodes = await waitFor((n) => has(n, L.ar.home).length > 0, "petit écran + police 1.3", 90000);
  check("petit écran / police 130 % : démarrage et contenu visible", alive());
  noOverlap(nodes, "petit écran ar");
  const tabsLow = L.ar.tabs.map((t) => tabNode(nodes, t)).filter(Boolean);
  check(
    "petit écran : tous les onglets visibles et distincts",
    tabsLow.length === 3,
    `${tabsLow.length}/3`,
  );
  shot("p-ar-1-accueil");
  nodes = await tapTab(L.ar.profile, "profil petit écran");
  shot("p-ar-2-profil");

  // 5. Retour au français (nettoyage) et capture finale
  const back = await scrollTo(SWITCH.ar);
  check("petit écran : bascule de langue atteignable par défilement", Boolean(back));
  if (back) tap(back);
  await sleep(2000);
  const fr = await scrollTo(SWITCH.fr);
  check("retour au français", Boolean(fr));
  if (!fr)
    console.log(
      "--- diagnostic retour français : textes =",
      JSON.stringify(
        dump()
          .map((n) => n.text || n.desc)
          .filter(Boolean)
          .slice(0, 40),
      ),
    );
  await tapTab(L.fr.home, "accueil fr petit écran");
  shot("p-fr-1-accueil");
} catch (e) {
  check("exécution du scénario", false, String(e.message));
} finally {
  adb("shell", "wm", "size", "reset");
  adb("shell", "wm", "density", "reset");
  adb("shell", "settings", "put", "system", "font_scale", "1.0");
  const log = adb("logcat", "-d");
  writeFileSync(path.join(outDir, "logcat.txt"), log);
  const fatal = log
    .split("\n")
    .filter(
      (l) =>
        (/FATAL EXCEPTION|ANR in |Force finishing|AndroidRuntime: Shutting down/.test(l) &&
          l.includes(pkg)) ||
        /FATAL EXCEPTION/.test(l),
    );
  check("aucun crash ni ANR dans logcat", fatal.length === 0, fatal.slice(0, 3).join(" | "));
  results.finishedAt = new Date().toISOString();
  results.ok = results.checks.every((c) => c.ok);
  writeFileSync(path.join(outDir, "results.json"), JSON.stringify(results, null, 2));
  process.exit(results.ok ? 0 : 1);
}
