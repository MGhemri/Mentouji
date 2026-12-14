import type { Locale } from "@mentouji/i18n";

/** Page publique « Suppression du compte » : décrit ce que fait réellement `account_erase` (migrations 15 et 61). Arabe à faire relire. */
export type DeletionPage = {
  title: string;
  intro: string;
  steps: { title: string; body: string[] }[];
  erased: { title: string; items: string[] };
  kept: { title: string; items: string[] };
  limits: { title: string; body: string[] };
};

export const DELETION: Record<Locale, DeletionPage> = {
  fr: {
    title: "Suppression du compte",
    intro:
      "Vous pouvez supprimer votre compte Mentouji à tout moment, depuis l'application ou depuis le site. Cette page explique comment faire, ce qui est effacé et ce qui est conservé.",
    steps: [
      {
        title: "Depuis l'application Mentouji ou Mentouji Pro",
        body: [
          "Ouvrez l'onglet Profil, appuyez sur « Supprimer mon compte », puis confirmez. Vous êtes déconnecté et le compte est désactivé immédiatement.",
        ],
      },
      {
        title: "Depuis le site",
        body: [
          "Connectez-vous, ouvrez « Mon compte », cochez la confirmation et choisissez « Effacer mon compte ». Vous pouvez d'abord télécharger vos données (JSON) depuis la même page.",
        ],
      },
      {
        title: "Si vous ne pouvez pas vous connecter",
        body: [
          "Écrivez-nous depuis l'adresse e-mail du compte, en indiquant « Suppression de compte Mentouji » : nous vérifions votre identité puis effaçons le compte.",
        ],
      },
    ],
    erased: {
      title: "Ce qui est effacé",
      items: [
        "Votre adresse e-mail de connexion et votre mot de passe : le compte ne peut plus être utilisé.",
        "Votre nom d'affichage, vos adresses de livraison et votre panier.",
        "Vos sessions sur tous vos appareils.",
      ],
    },
    kept: {
      title: "Ce qui est conservé, et pourquoi",
      items: [
        "Vos commandes passées et leurs factures, sans votre adresse ni donnée de contact : obligation légale et comptable, et protection des vendeurs et des acheteurs en cas de litige.",
        "Le journal de sécurité des actions sensibles (date et nature de l'action), sans contenu personnel inutile.",
      ],
    },
    limits: {
      title: "Comptes professionnels",
      body: [
        "Tant que vous possédez une organisation (boutique, entreprise) ou détenez un rôle actif, la suppression est refusée : transférez ou clôturez d'abord l'organisation, puis supprimez le compte. Pour demander la clôture d'une organisation, contactez-nous (adresse ci-dessous) depuis l'adresse du compte.",
        "La suppression est définitive : elle ne peut pas être annulée.",
      ],
    },
  },
  ar: {
    title: "حذف الحساب",
    intro:
      "يمكنك حذف حسابك في منتوجي في أي وقت، من التطبيق أو من الموقع. توضح هذه الصفحة كيفية ذلك، وما الذي يُمحى وما الذي يُحفظ.",
    steps: [
      {
        title: "من تطبيق منتوجي أو منتوجي برو",
        body: [
          "افتح تبويب الملف الشخصي، ثم اضغط «حذف حسابي»، ثم أكّد. يتم تسجيل خروجك ويُعطَّل الحساب فورًا.",
        ],
      },
      {
        title: "من الموقع",
        body: [
          "سجّل الدخول، وافتح «حسابي»، وضع علامة التأكيد ثم اختر «مسح حسابي». يمكنك قبل ذلك تنزيل بياناتك (JSON) من الصفحة نفسها.",
        ],
      },
      {
        title: "إذا تعذّر عليك تسجيل الدخول",
        body: [
          "راسلنا من عنوان البريد الإلكتروني الخاص بالحساب مع ذكر «حذف حساب منتوجي»: نتحقق من هويتك ثم نمسح الحساب.",
        ],
      },
    ],
    erased: {
      title: "ما الذي يُمحى",
      items: [
        "عنوان بريدك الإلكتروني لتسجيل الدخول وكلمة المرور: لا يمكن استعمال الحساب بعد ذلك.",
        "اسمك المعروض وعناوين التوصيل وسلتك.",
        "جلساتك على جميع أجهزتك.",
      ],
    },
    kept: {
      title: "ما الذي يُحفظ ولماذا",
      items: [
        "طلباتك السابقة وفواتيرها، دون عنوانك أو أي بيانات اتصال: التزام قانوني ومحاسبي، وحماية للبائعين والمشترين عند النزاع.",
        "سجل الأمان للإجراءات الحساسة (تاريخ الإجراء وطبيعته)، دون محتوى شخصي غير ضروري.",
      ],
    },
    limits: {
      title: "الحسابات المهنية",
      body: [
        "ما دمتَ تملك مؤسسة (متجرًا أو شركة) أو تحمل دورًا نشطًا، يُرفض الحذف: انقل المؤسسة أو أغلقها أولًا ثم احذف الحساب. لطلب إغلاق مؤسسة، تواصل معنا (العنوان أدناه) من عنوان الحساب.",
        "الحذف نهائي ولا يمكن التراجع عنه.",
      ],
    },
  },
};
