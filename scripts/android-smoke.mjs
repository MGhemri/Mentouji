// Smoke test Android reproductible (émulateur ou appareil via adb) : node scripts/android-smoke.mjs <package> <dossier-sortie> [sha]
// Vérifie : démarrage sans crash, FR puis AR (RTL natif : ordre de la barre de navigation), logo, bandeau démonstrateur,
// persistance de la langue après relance, petits écrans / grande police, absence de FATAL EXCEPTION / ANR. Produit des captures + results.json.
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

const FR_BANNER = "Démonstrateur technique";
const AR_BANNER = "عرض تقني";
const FR_SWITCH = "Passer en arabe";
const AR_SWITCH = "التبديل إلى الفرنسية";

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
  ]);
  const extra = [...new Set(requested)].filter(
    (p) => !allowed.has(p) && !p.endsWith(".DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"),
  );
  check(
    "permissions Android déclarées : réseau seulement",
    extra.length === 0,
    `demandées=${[...new Set(requested)].join(",")} ; hors liste=${extra.join(",") || "aucune"}`,
  );

  // 1. Démarrage, français par défaut
  await launch();
  let nodes = await waitFor((n) => has(n, FR_BANNER).length > 0, "bandeau démonstrateur FR", 90000);
  check("démarrage sans crash", alive());
  check("bandeau démonstrateur présent (FR)", has(nodes, FR_BANNER).length > 0);
  check(
    "logo officiel affiché (image accessible)",
    has(nodes, "Logo Mentouji").some((n) => n.x2 - n.x1 > 50 && n.y2 - n.y1 > 20),
  );
  check("navigation FR : « Accueil » présent", has(nodes, "Accueil").length > 0);
  shot("01-fr");

  // 2. Passage en arabe + RTL natif
  tap(has(nodes, FR_SWITCH)[0]);
  nodes = await waitFor(
    (n) => has(n, AR_BANNER).length > 0 && has(n, AR_SWITCH).length > 0,
    "interface arabe",
  );
  check("textes arabes affichés", has(nodes, AR_SWITCH).length > 0);
  const first = has(nodes, "الرئيسية").sort((a, b) => b.cy - a.cy)[0];
  const last = has(nodes, "الملف الشخصي").sort((a, b) => b.cy - a.cy)[0];
  check(
    "RTL natif : 1re entrée de navigation à droite de la dernière",
    first && last && first.cx > last.cx,
    first && last ? `x=${first.cx} > x=${last.cx}` : "entrées introuvables",
  );
  const banner = has(nodes, AR_BANNER)[0];
  const width = Math.max(...nodes.map((n) => n.x2));
  check(
    "bandeau aligné à droite en RTL",
    banner && banner.x2 > width * 0.9,
    banner ? `x2=${banner.x2}/${width}` : "",
  );
  shot("02-ar");

  // 3. Persistance après relance
  await launch();
  nodes = await waitFor((n) => has(n, AR_BANNER).length > 0, "arabe conservé après relance", 90000);
  check("langue arabe persistée après relance", has(nodes, AR_BANNER).length > 0);
  shot("03-ar-relance");

  // 4. Petit écran + grande police (arabe)
  adb("shell", "wm", "size", "540x960");
  adb("shell", "wm", "density", "320");
  adb("shell", "settings", "put", "system", "font_scale", "1.3");
  await launch();
  nodes = await waitFor((n) => has(n, AR_BANNER).length > 0, "petit écran + police 1.3", 90000);
  const w2 = Math.max(...nodes.map((n) => n.x2));
  check(
    "petit écran / police 130 % : démarrage et contenu visible",
    alive() && has(nodes, AR_BANNER).length > 0,
  );
  check(
    "aucun élément débordant horizontalement",
    nodes.every((n) => n.x2 <= w2 + 1 && n.x1 >= -1),
  );
  shot("04-ar-petit-ecran-police-130");

  // 5. Retour au français (nettoyage) et capture finale
  tap(has(nodes, AR_SWITCH)[0]);
  nodes = await waitFor((n) => has(n, FR_BANNER).length > 0, "retour français");
  check("retour au français", has(nodes, FR_SWITCH).length > 0);
  shot("05-fr-petit-ecran-police-130");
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
