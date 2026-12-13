// Plugin Expo : signe le bundle Android « release » avec la clé d'envoi fournie PAR VARIABLES D'ENVIRONNEMENT.
// Sans ces variables (smokes CI, développement), il ne change rien : la signature de débogage du modèle Expo est conservée.
// Aucune clé ni aucun mot de passe n'est lu, écrit ou stocké ailleurs que dans l'environnement du processus de build.
// `expo` n'est pas une dépendance de la racine (pnpm) : on le résout depuis le dossier de l'application qui construit.
const { withAppBuildGradle } = require(
  require.resolve("expo/config-plugins", { paths: [process.cwd()] }),
);

const VARS = [
  "ANDROID_KEYSTORE_PATH",
  "ANDROID_KEYSTORE_PASSWORD",
  "ANDROID_KEY_ALIAS",
  "ANDROID_KEY_PASSWORD",
];

module.exports = function withAndroidReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (!VARS.every((v) => process.env[v])) return cfg;
    let g = cfg.modResults.contents;
    if (g.includes("MENTOUJI_UPLOAD_KEY")) return cfg;
    const block = `
        // MENTOUJI_UPLOAD_KEY : clé d'envoi fournie par l'environnement de build
        release {
            storeFile file(System.getenv("ANDROID_KEYSTORE_PATH"))
            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias System.getenv("ANDROID_KEY_ALIAS")
            keyPassword System.getenv("ANDROID_KEY_PASSWORD")
        }`;
    if (!/signingConfigs\s*\{/.test(g))
      throw new Error("Bloc signingConfigs introuvable dans build.gradle");
    g = g.replace(/signingConfigs\s*\{/, (m) => m + block);
    // Le type de build release doit utiliser cette configuration et non la signature de débogage.
    g = g.replace(
      /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/,
      "$1signingConfig signingConfigs.release",
    );
    if (!g.includes("signingConfig signingConfigs.release"))
      throw new Error("Type de build release introuvable");
    cfg.modResults.contents = g;
    return cfg;
  });
};
