import {
  type Db,
  mkAssignment,
  mkMember,
  mkOrg,
  mkRole,
  mkStore,
  mkTerritory,
  mkUser,
} from "./helpers";

/** Scénario fictif : deux territoires, trois boutiques d'organisations différentes, tous les rôles. */
export const buildWorld = async (db: Db) => {
  const t1 = await mkTerritory(db, "T1");
  const t2 = await mkTerritory(db, "T2");
  const orgA = await mkOrg(db, "SELLER", "Vendeur A", t1);
  const orgB = await mkOrg(db, "SELLER", "Vendeur B", t2);
  const orgC = await mkOrg(db, "SELLER", "Vendeur C (non validé)", t1, "submitted");
  const orgX = await mkOrg(db, "BUSINESS", "Pro X", t1);
  const orgY = await mkOrg(db, "BUSINESS", "Pro Y", t2);

  const u = {
    buyer1: await mkUser(db, "buyer1"),
    buyer2: await mkUser(db, "buyer2"),
    bizX: await mkUser(db, "bizx"),
    bizY: await mkUser(db, "bizy"),
    sellerA: await mkUser(db, "sellera"),
    sellerB: await mkUser(db, "sellerb"),
    sellerC: await mkUser(db, "sellerc"),
    commercialT1: await mkUser(db, "comm1"),
    commercialT2: await mkUser(db, "comm2"),
    managerT1: await mkUser(db, "man1"),
    managerT2: await mkUser(db, "man2"),
    admin: await mkUser(db, "admin"),
    admin2: await mkUser(db, "admin2"),
  };
  await mkMember(db, u.bizX, orgX);
  await mkRole(db, u.bizX, "BUSINESS_BUYER", "organization", orgX);
  await mkMember(db, u.bizY, orgY);
  await mkRole(db, u.bizY, "BUSINESS_BUYER", "organization", orgY);
  await mkMember(db, u.sellerA, orgA);
  await mkRole(db, u.sellerA, "SELLER", "organization", orgA);
  await mkMember(db, u.sellerB, orgB);
  await mkRole(db, u.sellerB, "SELLER", "organization", orgB);
  await mkMember(db, u.sellerC, orgC);
  await mkRole(db, u.sellerC, "SELLER", "organization", orgC);
  await mkRole(db, u.commercialT1, "COMMERCIAL", "territory", t1);
  await mkRole(db, u.commercialT2, "COMMERCIAL", "territory", t2);
  await mkRole(db, u.managerT1, "MANAGER", "territory", t1);
  await mkRole(db, u.managerT2, "MANAGER", "territory", t2);
  await mkRole(db, u.admin, "ADMIN");
  await mkRole(db, u.admin2, "ADMIN");

  // Affectation explicite : commercial T1 -> orgA, orgC (pas orgX); commercial T2 -> orgB.
  await mkAssignment(db, orgA, u.commercialT1);
  await mkAssignment(db, orgC, u.commercialT1);
  await mkAssignment(db, orgB, u.commercialT2);

  const s = {
    a1: await mkStore(db, orgA, "Boutique A1 active", "active"),
    a2: await mkStore(db, orgA, "Boutique A2 brouillon", "draft"),
    b1: await mkStore(db, orgB, "Boutique B1 active", "active"),
    b2: await mkStore(db, orgB, "Boutique B2 brouillon", "draft"),
    c1: await mkStore(db, orgC, "Boutique C1 brouillon", "draft"),
  };
  return { t1, t2, orgA, orgB, orgC, orgX, orgY, u, s };
};
export type World = Awaited<ReturnType<typeof buildWorld>>;
