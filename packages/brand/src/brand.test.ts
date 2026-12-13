import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { LOGOS, logoForExperience, logoAssetPath } from "./index";

const dir = path.resolve(import.meta.dirname, "../../../design/logos");
const files = new Map(readdirSync(dir).map((f) => [f.normalize("NFC"), f]));

describe("logos (originaux et versions nettoyées validées)", () => {
  it("existent dans design/logos et sont strictement inchangés (SHA-256)", () => {
    for (const l of LOGOS) {
      const real = files.get(l.source.normalize("NFC"));
      expect(real, l.source).toBeDefined();
      const sha = createHash("sha256")
        .update(readFileSync(path.join(dir, real!)))
        .digest("hex");
      expect(sha, l.source).toBe(l.sha256);
    }
  });
  it("les versions nettoyées validées sont inchangées (SHA-256), de mêmes dimensions que les originaux", () => {
    const clean = path.resolve(import.meta.dirname, "../../../design/proposals/logos-propres");
    for (const l of LOGOS) {
      const buf = readFileSync(path.join(clean, l.asset));
      expect(createHash("sha256").update(buf).digest("hex"), l.asset).toBe(l.cleanSha256);
      expect(buf.readUInt32BE(16), l.key).toBe(l.width);
      expect(buf.readUInt32BE(20), l.key).toBe(l.height);
    }
  });
  it("icônes d'application : empreintes verrouillées, 1024×1024 sans canal alpha (exigence iOS)", async () => {
    const manifest = (await import("./manifest.json")).default as {
      appIcons: { source: string; sha256: string }[];
    };
    const dir2 = path.resolve(
      import.meta.dirname,
      "../../../design/proposals/logos-propres/icones-app",
    );
    expect(manifest.appIcons.length).toBeGreaterThan(0);
    for (const i of manifest.appIcons) {
      const buf = readFileSync(path.join(dir2, i.source));
      expect(createHash("sha256").update(buf).digest("hex"), i.source).toBe(i.sha256);
      expect([buf.readUInt32BE(16), buf.readUInt32BE(20)], i.source).toEqual([1024, 1024]);
      expect(buf[25], `${i.source} : type de couleur PNG (2 = RVB, sans alpha)`).toBe(2);
    }
  });
  it("dimensions PNG conformes au manifeste", () => {
    for (const l of LOGOS) {
      const buf = readFileSync(path.join(dir, files.get(l.source.normalize("NFC"))!));
      expect(buf.readUInt32BE(16), l.key).toBe(l.width);
      expect(buf.readUInt32BE(20), l.key).toBe(l.height);
    }
  });
  it("un logo par expérience, Public vert / Pro or / Business bleu", () => {
    expect(logoForExperience("public")).toBe("public");
    expect(logoForExperience("pro")).toBe("pro");
    expect(logoForExperience("business")).toBe("business");
    expect(logoAssetPath("pro")).toBe("/brand/logo-pro.png");
  });
});
