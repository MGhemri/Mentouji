import { notFound } from "next/navigation";
import { VIEW_STATES, type ViewState } from "@mentouji/domain";
import { LOCALES, isLocale } from "@mentouji/i18n";
import { DemoBanner, StateView } from "@mentouji/ui";

export const generateStaticParams = () =>
  LOCALES.flatMap((locale) => VIEW_STATES.map((state) => ({ locale, state })));
export const dynamicParams = false;

export default async function StatePage({
  params,
}: {
  params: Promise<{ locale: string; state: string }>;
}) {
  const { locale, state } = await params;
  if (!isLocale(locale) || !(VIEW_STATES as readonly string[]).includes(state)) notFound();
  return (
    <main>
      <DemoBanner locale={locale} />
      <StateView state={state as ViewState} locale={locale} />
    </main>
  );
}
