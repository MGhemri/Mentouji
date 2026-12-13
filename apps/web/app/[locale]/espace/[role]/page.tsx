import { notFound } from "next/navigation";
import { experiencesForRoles, isRole, navigationFor, type Role } from "@mentouji/domain";
import { LOCALES, isLocale, t } from "@mentouji/i18n";
import { DemoBanner, NavBar } from "@mentouji/ui";

const ROLES_HERE = "BUYER,BUSINESS_BUYER,SELLER".split(",") as Role[];

export const generateStaticParams = () =>
  LOCALES.flatMap((locale) => ROLES_HERE.map((role) => ({ locale, role })));
export const dynamicParams = false;

/** Démonstrateur de navigation squelette par rôle (données fictives). Aucune autorisation ici : le serveur décide. */
export default async function RoleSpace({
  params,
}: {
  params: Promise<{ locale: string; role: string }>;
}) {
  const { locale, role } = await params;
  if (!isLocale(locale) || !isRole(role) || !ROLES_HERE.includes(role)) notFound();
  return (
    <main>
      <DemoBanner locale={locale} />
      <h1 className="mj-title">{t(locale, `role.${role}`)}</h1>
      {experiencesForRoles([role]).map((exp) => (
        <NavBar
          key={exp}
          items={navigationFor(exp)}
          locale={locale}
          label={t(locale, `experience.${exp}`)}
          experience={exp}
          hrefFor={() => `/${locale}/espace/${role}`}
        />
      ))}
    </main>
  );
}
