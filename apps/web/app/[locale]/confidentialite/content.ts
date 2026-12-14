import type { Locale } from "@mentouji/i18n";

/**
 * Politique de confidentialité publique. Le contenu décrit les données réellement traitées par l'application
 * (tables et fonctions de `supabase/migrations`), pas des intentions : à relire dès qu'une collecte est ajoutée.
 * Texte arabe à faire relire par le propriétaire.
 */
export type PolicySection = { title: string; body: string[] };
export type Policy = { title: string; updated: string; intro: string; sections: PolicySection[] };

export const POLICY_UPDATED = "2026-12-14";

export const POLICY: Record<Locale, Policy> = {
  fr: {
    title: "Politique de confidentialité",
    updated: "Dernière mise à jour : 14 décembre 2026",
    intro:
      "Mentouji est une place de marché éditée par l'EURL Pandora Box, qui relie acheteurs, producteurs et entreprises en Algérie. Cette page explique quelles données personnelles nous traitons dans le site et dans les applications Mentouji (acheteur) et Mentouji Pro (vendeur), pourquoi, combien de temps, et comment exercer vos droits.",
    sections: [
      {
        title: "Données que nous traitons",
        body: [
          "Compte : adresse e-mail, mot de passe (jamais stocké en clair : il est géré par le service d'authentification), nom d'affichage et langue choisie (français ou arabe).",
          "Livraison : vos adresses enregistrées (nom du destinataire, rue, commune, wilaya).",
          "Achats : votre panier, vos commandes et leurs lignes, les preuves de paiement que vous choisissez de déposer, vos demandes de retour.",
          "Échanges : avis sur les produits et messages de vos demandes d'aide.",
          "Comptes professionnels (vendeurs et entreprises) : informations de l'organisation, documents justificatifs déposés dans un espace privé, fiches boutique et photos de produits.",
          "Journal de sécurité : les actions sensibles (connexion de comptes privilégiés, modifications de réglages, export ou effacement de données) sont enregistrées avec la date, pour la sécurité et la preuve en cas de litige.",
          "Nous n'utilisons ni publicité, ni suivi publicitaire, ni outil d'analyse d'audience tiers. L'application n'accède pas à votre position, à vos contacts ni à votre micro. Les applications Pro demandent l'accès aux photos ou à l'appareil photo uniquement lorsque vous ajoutez une photo de produit.",
        ],
      },
      {
        title: "Pourquoi nous les utilisons",
        body: [
          "Créer et sécuriser votre compte, traiter vos commandes et leur livraison, permettre au vendeur de les préparer, répondre à vos demandes, gérer les retours et litiges, et respecter nos obligations légales et comptables.",
          "Le paiement n'est pas encaissé par Mentouji : vous réglez directement le vendeur selon le mode qu'il propose (à la livraison, CIB ou Edahabia, BaridiMob, virement).",
        ],
      },
      {
        title: "Qui voit vos données",
        body: [
          "Le vendeur reçoit uniquement ce qui est nécessaire à la commande (articles, nom et adresse de livraison). Les autres utilisateurs ne voient jamais votre adresse ni votre e-mail.",
          "Seules les personnes habilitées de l'équipe Mentouji accèdent aux données, selon leur rôle, et leurs accès sont journalisés.",
          "Nous ne vendons pas vos données. Elles sont hébergées sur l'infrastructure de l'éditeur et de ses prestataires techniques (hébergement et base de données), uniquement pour faire fonctionner le service.",
        ],
      },
      {
        title: "Combien de temps nous les conservons",
        body: [
          "Compte, adresses et panier : tant que le compte existe. Un panier abandonné est supprimé automatiquement au bout d'une durée réglable (30 jours par défaut).",
          "Commandes, factures et pièces comptables : conservées après la suppression du compte, avec l'adresse effacée et sans donnée de contact, pour respecter les obligations légales et comptables et protéger les vendeurs et acheteurs en cas de litige.",
          "Journal de sécurité : conservé, sans contenu personnel inutile.",
        ],
      },
      {
        title: "Vos droits",
        body: [
          "Accès : dans votre compte sur le site (Mon compte), « Télécharger mes données » fournit vos données au format JSON.",
          "Suppression : vous pouvez supprimer votre compte depuis l'application (Profil, Supprimer mon compte) ou sur le site (Mon compte). La procédure détaillée, y compris sans connexion, est sur la page « Suppression du compte ».",
          "Pour toute autre demande (rectification, opposition) ou question sur cette politique, utilisez la page d'aide du site une fois connecté, ou l'adresse de contact indiquée ci-dessous.",
        ],
      },
      {
        title: "Sécurité et enfants",
        body: [
          "Les échanges sont chiffrés (HTTPS). Sur mobile, votre session est conservée dans le coffre sécurisé du téléphone. Les droits d'accès sont limités par rôle et les comptes privilégiés exigent une double authentification.",
          "Mentouji s'adresse aux adultes : le service n'est pas destiné aux personnes de moins de 18 ans.",
        ],
      },
      {
        title: "Modifications",
        body: [
          "Nous publierons ici toute modification de cette politique avec sa date de mise à jour. Les changements importants seront signalés dans l'application.",
        ],
      },
    ],
  },
  ar: {
    title: "سياسة الخصوصية",
    updated: "آخر تحديث: 14 ديسمبر 2026",
    intro:
      "منتوجي سوق إلكتروني تنشره شركة EURL Pandora Box، ويربط بين المشترين والمنتجين والمؤسسات في الجزائر. توضّح هذه الصفحة البيانات الشخصية التي نعالجها في الموقع وفي تطبيقَي منتوجي (للمشتري) ومنتوجي برو (للبائع)، وسبب ذلك، ومدة الاحتفاظ بها، وكيفية ممارسة حقوقك.",
    sections: [
      {
        title: "البيانات التي نعالجها",
        body: [
          "الحساب: عنوان البريد الإلكتروني، وكلمة المرور (لا تُخزَّن أبدًا بشكل مقروء، وتُدار عبر خدمة المصادقة)، والاسم المعروض، واللغة المختارة (الفرنسية أو العربية).",
          "التوصيل: عناوينك المسجّلة (اسم المستلم، الشارع، البلدية، الولاية).",
          "المشتريات: سلّتك وطلباتك وبنودها، وإثباتات الدفع التي تختار إرفاقها، وطلبات الإرجاع.",
          "التواصل: تقييمات المنتجات ورسائل طلبات المساعدة.",
          "الحسابات المهنية (البائعون والمؤسسات): معلومات المؤسسة، والوثائق الداعمة المودعة في مساحة خاصة، وبطاقات المتاجر وصور المنتجات.",
          "سجل الأمان: تُسجَّل الإجراءات الحساسة (دخول الحسابات ذات الصلاحيات، وتعديل الإعدادات، وتصدير البيانات أو مسحها) مع تاريخها، لأغراض الأمان والإثبات عند النزاع.",
          "لا نستخدم الإعلانات ولا التتبّع الإعلاني ولا أدوات تحليل جمهور خارجية. لا يصل التطبيق إلى موقعك أو جهات اتصالك أو الميكروفون. تطلب تطبيقات البائعين الوصول إلى الصور أو الكاميرا فقط عند إضافة صورة منتج.",
        ],
      },
      {
        title: "لماذا نستخدمها",
        body: [
          "لإنشاء حسابك وتأمينه، ومعالجة طلباتك وتوصيلها، وتمكين البائع من تحضيرها، والرد على طلباتك، وإدارة الإرجاع والنزاعات، والوفاء بالتزاماتنا القانونية والمحاسبية.",
          "لا تحصّل منتوجي المدفوعات: تدفع للبائع مباشرة بالطريقة التي يقترحها (عند التسليم، أو CIB أو الذهبية، أو بريدي موب، أو تحويل).",
        ],
      },
      {
        title: "من يطّلع على بياناتك",
        body: [
          "يتلقى البائع فقط ما يلزم للطلب (المنتجات واسم المستلم وعنوان التوصيل). ولا يرى المستخدمون الآخرون عنوانك ولا بريدك الإلكتروني أبدًا.",
          "لا يصل إلى البيانات إلا الأشخاص المخوَّلون في فريق منتوجي بحسب أدوارهم، وتُسجَّل عمليات وصولهم.",
          "لا نبيع بياناتك. تُستضاف على بنية الناشر ومزوّديه التقنيين (الاستضافة وقاعدة البيانات) لغرض تشغيل الخدمة فقط.",
        ],
      },
      {
        title: "مدة الاحتفاظ بها",
        body: [
          "الحساب والعناوين والسلة: ما دام الحساب قائمًا. تُحذف السلة المتروكة تلقائيًا بعد مدة قابلة للضبط (30 يومًا افتراضيًا).",
          "الطلبات والفواتير والمستندات المحاسبية: تُحفظ بعد حذف الحساب مع مسح العنوان ودون أي بيانات اتصال، احترامًا للالتزامات القانونية والمحاسبية وحماية للبائعين والمشترين عند النزاع.",
          "سجل الأمان: يُحفظ دون محتوى شخصي غير ضروري.",
        ],
      },
      {
        title: "حقوقك",
        body: [
          "الاطلاع: في حسابك على الموقع (حسابي)، يتيح «تنزيل بياناتي» الحصول على بياناتك بصيغة JSON.",
          "الحذف: يمكنك حذف حسابك من التطبيق (الملف الشخصي، حذف حسابي) أو من الموقع (حسابي). الإجراء المفصّل، بما فيه دون تسجيل الدخول، في صفحة «حذف الحساب».",
          "لأي طلب آخر (تصحيح، اعتراض) أو سؤال عن هذه السياسة، استعمل صفحة المساعدة في الموقع بعد تسجيل الدخول، أو عنوان التواصل المذكور أدناه.",
        ],
      },
      {
        title: "الأمان والقاصرون",
        body: [
          "التبادلات مشفّرة (HTTPS). على الهاتف تُحفظ جلستك في المخزن الآمن للجهاز. الصلاحيات محدودة بحسب الدور، وتتطلب الحسابات ذات الصلاحيات مصادقة ثنائية.",
          "منتوجي موجّه للبالغين: الخدمة غير مخصصة لمن هم دون 18 سنة.",
        ],
      },
      {
        title: "التعديلات",
        body: [
          "سننشر هنا أي تعديل على هذه السياسة مع تاريخ تحديثها، وسنُشعر في التطبيق بالتغييرات المهمة.",
        ],
      },
    ],
  },
};
