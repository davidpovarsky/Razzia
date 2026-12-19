import { validateLegalPolicies } from "./legal-policies"

// Factual Activity notice in the two supported interface languages. The full
// English policy and the localized consent panel share these same disclosures.
export const activityPrivacyNotice = {
  en: {
    heading: "Activity measurement and your choices — 19 December 2026",
    paragraphs: [
      "Tadazz records minimized account and client access, editing and game-room activity, participant counts, telephone connection outcomes, verified payment outcomes and technical errors to operate, secure and troubleshoot the service. These records can include event times and outcomes, account, client, game and room identifiers, provider and line labels, and payment amounts and currencies. Access is restricted to authorized administrators within their permitted scope.",
      "For games in your activity history, authorized administrators can see the source template when known. When they open the report, it also reads the current saved title, design, question counts by type and scene count from your games. These saved details are not stored in activity records or included in activity CSV exports. The report does not show question text, answers, media, notes or player lists.",
      "Optional browsing measurement starts only after you choose Allow optional measurement. It records coarse page labels, device and browser categories, referring website origins without the full address, approved campaign labels, preview and checkout-opening observations, and an editor-inactivity estimate after 15 minutes without interaction and without an observed save or launch. A consented visit can be linked to your signed-in account or client session. Session and call identifiers use keyed pseudonyms; these records are not anonymous.",
      "When trusted connection information is available, a local lookup can provide an approximate country. The activity record stores the country, not the raw IP address; missing or untrusted information stays unknown. Country, a session or a page opening does not identify the person using a device. Activity measurement does not retain question text, images, keystrokes, call recordings, full caller numbers, payment-card details, raw passwords, access codes or authentication tokens. It does not use fingerprinting, session replay or cross-site tracking. A recorded telephone playback request does not establish that someone heard the audio.",
      "After permission, a first-party HttpOnly cookie named tadazz_activity_session can identify the optional measurement session for up to 30 minutes from its creation. No optional measurement cookie, event identifier or event queue is created before permission. A separate local browser preference remembers only your allow or decline choice until you change it or clear site data; it is not an analytics identifier.",
      "The default retention is 90 days for minimized activity and access-audit records, and up to 365 days for daily counts without account, client or session identifiers. These periods can be configured according to operational need. Retention runs at service startup and hourly, so removal is not instantaneous at the cutoff. Saved content, account and purchase records, support information and operational backups remain subject to their separate purposes and the retention section of this policy.",
      "You can decline with Essential only. To withdraw later, open Privacy preferences on the site or in the Studio sidebar and choose Turn off optional measurement. This immediately stops new optional observations and discards unsent events. The browser asks the server to delete the optional cookie; if that request cannot complete, the panel reports the problem and the cookie remains subject to its normal expiry. Withdrawal does not erase records already collected or the operational records needed for the service. Contact hello@tadazz.com for access, deletion or other privacy requests; the existing rights and retention sections also apply.",
    ],
  },
  he: {
    heading: "מדידת פעילות והבחירה שלכם — 19 בדצמבר 2026",
    paragraphs: [
      "Tadazz מתעדת מידע מצומצם על גישה לחשבונות וללקוחות, עריכה ופעילות בחדרי משחק, מספרי משתתפים, תוצאות חיבורי טלפון, תוצאות תשלום מאומתות ותקלות טכניות, לצורך הפעלת השירות, אבטחתו ואבחון תקלות. הרשומות עשויות לכלול זמני אירועים ותוצאות, מזהי חשבון, לקוח, משחק וחדר, תוויות ספק וקו, וסכומי תשלום ומטבעות. הגישה מוגבלת למנהלים מורשים ובהתאם להיקף ההרשאה שלהם.",
      "מנהלי מערכת מורשים יכולים לראות מהי תבנית המקור של משחקים בהיסטוריית הפעילות שלכם, אם היא ידועה. בעת פתיחת הדוח המערכת קוראת גם את הכותרת, העיצוב, מספר השאלות לפי סוג ומספר הסצנות מהגרסה השמורה כעת. פרטים אלה מהגרסה השמורה אינם נשמרים ברשומות הפעילות ואינם נכללים בייצוא הפעילות לקובצי CSV. הדוח אינו מציג את תוכן השאלות, התשובות, המדיה, ההערות או רשימות השחקנים.",
      "מדידת גלישה אופציונלית מתחילה רק לאחר בחירה באישור מדידה אופציונלית. היא מתעדת סוגי עמודים כלליים, קטגוריות מכשיר ודפדפן, אתרי הפניה ללא הכתובת המלאה, תוויות קמפיין מאושרות, תצפיות על תצוגה מקדימה ופתיחת מסך תשלום, והערכה של חוסר פעילות בעורך לאחר 15 דקות ללא פעולה וללא שמירה או הפעלה שנצפו. ביקור שנמדד בהסכמה עשוי להיות מקושר לחשבון המחובר או לסשן הלקוח שלכם. מזהי סשנים ושיחות מוחלפים במזהים המחושבים באמצעות מפתח סודי; הרשומות אינן אנונימיות.",
      "כשזמין מידע מחיבור מהימן, חיפוש מקומי עשוי לספק מדינה משוערת. רשומת הפעילות שומרת את המדינה ולא את כתובת ה-IP הגולמית; מידע חסר או לא מהימן נשאר לא ידוע. מדינה, סשן או פתיחת עמוד אינם מזהים את האדם שמשתמש במכשיר. מדידת הפעילות אינה שומרת תוכן שאלות, תמונות, הקשות, הקלטות שיחה, מספרי מתקשרים מלאים, פרטי כרטיס תשלום, סיסמאות גולמיות, קודי גישה או אסימוני אימות. היא אינה משתמשת בטביעת אצבע דיגיטלית, בשחזור סשנים או במעקב בין אתרים. תיעוד של בקשת השמעה בטלפון אינו מעיד שמישהו שמע את השמע.",
      "לאחר אישור, עוגיית צד ראשון מסוג HttpOnly בשם tadazz_activity_session יכולה לזהות את סשן המדידה האופציונלית למשך עד 30 דקות ממועד יצירתה. לפני האישור לא נוצרים עוגיית מדידה אופציונלית, מזהה אירוע או תור אירועים. העדפה מקומית נפרדת בדפדפן זוכרת רק את הבחירה לאשר או לדחות, עד לשינויה או לניקוי נתוני האתר; היא אינה מזהה אנליטי.",
      "ברירת המחדל היא שמירה למשך 90 ימים של רשומות פעילות ויומן גישה מצומצמים, ועד 365 ימים של ספירות יומיות ללא מזהי חשבון, לקוח או סשן. ניתן להתאים תקופות אלה לצורך תפעולי. פעולת המחיקה לפי תקופת השמירה רצה באתחול השירות ומדי שעה, ולכן המחיקה אינה מיידית ברגע ההגעה למועד. תוכן שמור, רשומות חשבון ורכישה, מידע לתמיכה וגיבויים תפעוליים כפופים למטרותיהם הנפרדות ולסעיף השמירה במדיניות זו.",
      "אפשר לדחות באמצעות ״חיוני בלבד״. לביטול מאוחר יותר, פתחו את ״העדפות פרטיות״ באתר או בסרגל הצד של Studio ובחרו ״כיבוי מדידה אופציונלית״. הפעולה מפסיקה מיד תצפיות אופציונליות חדשות ומשליכה אירועים שטרם נשלחו. הדפדפן מבקש מהשרת למחוק את העוגייה האופציונלית; אם הבקשה אינה מצליחה, החלונית מציגה את הבעיה והעוגייה עדיין כפופה לתפוגתה הרגילה. הביטול אינו מוחק רשומות שכבר נאספו או רשומות תפעוליות הנדרשות לשירות. לבקשות גישה, מחיקה או פניות פרטיות אחרות, פנו ל-hello@tadazz.com; גם סעיפי הזכויות והשמירה הקיימים במדיניות חלים.",
    ],
  },
}

// Original seller/terms/refunds copy was approved on 2026-11-26T22:42:28Z in
// the payment setup chat. The factual Activity amendment is separately covered
// by the owner's implementation authorization for task 1221154715625729.
const approvedPolicyBundle: unknown = {
  status: "approved",
  version: "2026-12-04-activity-1",
  effectiveDate: "2026-12-04",
  approvedAt: "2026-12-04T07:13:40Z",
  approvedBy:
    "Owner-authorized factual Activity implementation: Asana 1221154715625729, conversation conv-8202013c303143fdb365b1d47184b411; original approved provisions preserved",
  locale: "en",
  seller: {
    name: "Golda Sterling trading as Tadazz",
    address: "102 Fairview Road, London, N15 6TP, United Kingdom",
    contactEmail: "hello@tadazz.com",
  },
  documents: {
    terms: {
      title: "Terms and conditions",
      sections: [
        {
          id: "service",
          heading: "Tadazz and these terms",
          paragraphs: [
            "Tadazz is operated by Golda Sterling trading as Tadazz, at the address above. These terms cover your access to our software for preparing and hosting interactive quizzes and gameshows.",
            "Where you purchase through Paddle, Paddle is the authorised reseller and its Buyer Terms govern the payment transaction. These terms govern the Tadazz software and service. Mandatory consumer rights take priority over any inconsistent term.",
            "Purchases through Creem are resold by Creem (Armitage Labs OÜ), which handles payment, invoices and applicable sales tax. Creem's Buyer Terms at https://www.creem.io/buyer-terms govern that transaction. Tadazz supplies the software and support. Contact hello@tadazz.com for refund requests; approved refunds are processed through Creem. Mandatory consumer rights remain unaffected.",
          ],
        },
        {
          id: "accounts",
          heading: "Accounts and event responsibility",
          paragraphs: [
            "Provide accurate account information, keep your sign-in details private and contact hello@tadazz.com if you suspect unauthorised access. You must have authority to enter this agreement and to organise the event for which you use Tadazz.",
            "You are responsible for the questions, answers, images, audio, video and participant information you submit. Use material you own or have permission to use, and provide participants with appropriate information and obtain permissions where required, including where an event involves children.",
          ],
        },
        {
          id: "licences",
          heading: "Licences and participant limits",
          paragraphs: [
            "Each offer identifies its price, participant limit and licence duration. The licence and purchase confirmation determine what you receive. An event licence covers one saved game for the validity period shown at purchase. Rehearsals, restarts and repeated live sessions of that same game are included.",
            "A one-time payment does not create an automatically renewing subscription. A fixed-duration licence, if offered, ends at the expiry shown for that purchase. An unassigned event licence must be assigned to one saved game within its stated validity period.",
            "Participant limits apply to distinct participant identities in a game, including supported participation methods. Telephone participation is unlimited for valid event licences, subject to participant capacity and platform availability. Third-party telephone or network charges are not a Tadazz licence payment.",
          ],
        },
        {
          id: "payment",
          heading: "Payment and access",
          paragraphs: [
            "Prices are displayed on the pricing page and the final payable total, including applicable tax, is confirmed by the payment provider named at checkout before payment. Access is provisioned when the payment is confirmed by the payment provider.",
            "You can review your own licences in your account. Contact hello@tadazz.com with your purchase reference if paid access is missing. Do not send full card details to Tadazz.",
          ],
        },
        {
          id: "use",
          heading: "Permitted use and your content",
          paragraphs: [
            "Use Tadazz lawfully. Do not infringe another person's rights, interfere with the service, attempt unauthorised access or use the platform for fraud. Your licence gives you access to the features and allowances purchased; it does not transfer ownership of Tadazz.",
            "You retain your rights in your own content and authorise us to store, process and display it as needed to provide the service and your events. Notices and licences for open-source components continue to apply to those components.",
          ],
        },
        {
          id: "availability",
          heading: "Preparing and running a show",
          paragraphs: [
            "Prepare and preview your show before your event and check the devices, display, audio and connection you intend to use. Availability may be affected by maintenance, faults or third-party networks; continuous or error-free service is not guaranteed.",
            "If a material service fault prevents delivery of a purchased feature, contact us so we can investigate and offer an appropriate remedy. This may include correction, replacement access or a refund where required. Nothing in these terms excludes a right or liability that cannot lawfully be excluded.",
          ],
        },
        {
          id: "contact",
          heading: "Changes, disputes and contact",
          paragraphs: [
            "We may update these terms for future use and will identify the current version and effective date. Changes do not retrospectively remove rights attached to a completed purchase.",
            "English law governs these service terms, subject to mandatory protections that apply where a consumer lives. This does not prevent a consumer from using a court or remedy available under mandatory law. Contact hello@tadazz.com about the service; Paddle handles payment enquiries through the details in your receipt.",
          ],
        },
      ],
    },
    privacy: {
      title: "Privacy policy",
      sections: [
        {
          id: "responsibility",
          heading: "Who is responsible",
          paragraphs: [
            "Golda Sterling trading as Tadazz is responsible for the account, service and support information described in this policy. Our contact address and email are shown above.",
            "An event organiser decides what participant information and content to submit and how to use a show. For questions about an organiser's event or participant list, contact that organiser as well as Tadazz where appropriate.",
          ],
        },
        {
          id: "information",
          heading: "Information we process",
          paragraphs: [
            "Account information includes your email, authentication records and account status. We store password-verification information rather than a readable account password.",
            "Service information includes the quizzes and media you upload, game and room identifiers, participant names or identifiers, responses, scores and results. Where an organiser enables telephone participation or imports a contact list, this may also include participant telephone information.",
            "We process messages sent through the contact form or support mailbox, purchase and licence references, and technical records needed to operate and secure the service, such as network, browser, session and error information. The payment provider named at checkout processes payment details; Tadazz does not receive or store complete payment-card details.",
          ],
        },
        {
          id: "purposes",
          heading: "Why information is used",
          paragraphs: [
            "We use account and service information to create and authenticate accounts, save content, host events, reconnect participants, display results and provide purchased access. Where applicable, this processing is necessary to perform our contract with the account holder.",
            "We use support and technical information to respond to requests, diagnose faults, secure accounts and prevent misuse. We rely on our legitimate interests in operating a reliable and secure service, taking account of affected people's interests. We also keep information where necessary to meet legal obligations or establish or defend legal claims.",
          ],
        },
        {
          id: "providers",
          heading: "Providers and processing locations",
          paragraphs: [
            "The current application and its account, game and media storage are hosted on Oracle Cloud infrastructure in the United Kingdom (London region). Resend delivers account and contact-form email, and our business mailbox uses Apple iCloud Mail.",
            "These email providers and Paddle may process information outside the United Kingdom under their applicable service and data-protection arrangements. Resend's Data Processing Addendum describes its contractual transfer safeguards, including its UK addendum: https://resend.com/legal/dpa. Apple's privacy information is at https://www.apple.com/legal/privacy/.",
            "Paddle acts as the reseller for payment transactions and explains its own payment-data processing at https://www.paddle.com/legal/privacy. Contact hello@tadazz.com for information about a particular provider or transfer relevant to your data.",
            "For Creem purchases, Creem processes payment data and shares purchase references needed to deliver your licence. Creem's privacy notice describes its processing and transfers: https://www.creem.io/privacy. Checkout storage is also covered by that notice.",
          ],
        },
        {
          id: "retention",
          heading: "Retention and deletion",
          paragraphs: [
            "We retain account information, saved shows and media for the time needed to provide the associated account and service, handle support and meet applicable legal obligations. You can delete content using the available controls or contact us about closing an account or deleting personal information.",
            "For support, security, billing and dispute records, retention depends on the purpose, the relevant legal obligations and whether a request, incident or claim remains unresolved. Copies in operational backups may remain until those backups are replaced or deleted. We do not promise a fixed automatic deletion period that the service does not implement.",
          ],
        },
        {
          id: "browser",
          heading: "Cookies and browser storage",
          paragraphs: [
            "The application uses browser storage for sign-in and reconnect information, language preferences, checkout continuity and local recovery of unsaved editing work. Local drafts are separate from a saved server copy and may remain until replaced, removed by the application or cleared through your browser.",
            "Clearing site data can sign you out and remove locally stored preferences or unsaved work. Cookies or storage used by an opened Paddle checkout are also described in Paddle's privacy information.",
          ],
        },
        {
          id: "rights",
          heading: "Your choices and rights",
          paragraphs: [
            "Depending on the applicable law, you may request access, correction, deletion, restriction or portability of your personal information. Where processing relies on consent, you may withdraw it. We may need to verify your identity and consider the rights of other people before responding.",
            "You have the right to object to processing based on legitimate interests, including for reasons relating to your particular situation. Contact hello@tadazz.com to exercise this right or another privacy right.",
            "You may complain to the UK Information Commissioner's Office at https://ico.org.uk/ or to another competent regulator. Providing the information necessary to operate an account or event is required for those features; without it, we may be unable to provide them.",
          ],
        },
        {
          id: "activity-measurement",
          heading: activityPrivacyNotice.en.heading,
          paragraphs: activityPrivacyNotice.en.paragraphs,
        },
        {
          id: "updates",
          heading: "Updates and contact",
          paragraphs: [
            "We will identify the effective date of the published policy and update it when the service's relevant data practices change. For a privacy enquiry, use hello@tadazz.com and avoid including unnecessary sensitive information.",
          ],
        },
      ],
    },
    refunds: {
      title: "Refund and cancellation policy",
      sections: [
        {
          id: "requests",
          heading: "Requesting a refund",
          paragraphs: [
            "For a question about a charge or a refund request, contact hello@tadazz.com with your order reference, the email used to purchase and a brief explanation. Do not send full payment-card details.",
            "For a payment completed through Paddle, you can also use the support link in your receipt or visit https://paddle.net. Paddle's Buyer Terms and Refund Policy apply to its payment transactions.",
          ],
        },
        {
          id: "eligibility",
          heading: "When a refund is available",
          paragraphs: [
            "Except where required by applicable law or Paddle's applicable Buyer Terms and Refund Policy, purchases of Tadazz digital software licences are non-refundable. We may consider a discretionary refund case by case, taking account of the reason for the request and any use of the purchased licence.",
            "This policy does not remove statutory cancellation or withdrawal rights, or remedies for a product or service that is faulty, not as described or not supplied. A consumer may have a 14-day withdrawal right for an eligible purchase. We do not assume that immediate availability alone removes that right; any exception must meet the applicable legal requirements.",
          ],
        },
        {
          id: "faults",
          heading: "Service faults and replacement access",
          paragraphs: [
            "If a material fault prevents you from using a purchased feature, contact us promptly so we can investigate. We may correct the fault or provide replacement access for another event. Replacement access does not remove a right to a refund or another remedy required by law or Paddle's terms.",
          ],
        },
        {
          id: "periods",
          heading: "Single-game and fixed-duration licences",
          paragraphs: [
            "One-time game and fixed-duration licence purchases do not renew automatically. A fixed-duration licence ends when its stated period expires, so it does not require cancellation to prevent another payment.",
            "If a separately identified renewing subscription is offered in future, its billing period and cancellation terms must be shown before purchase. A Paddle subscription can be cancelled through its customer portal or Paddle support, with cancellation normally taking effect at the end of the paid period.",
          ],
        },
        {
          id: "processing",
          heading: "Processing and licence effects",
          paragraphs: [
            "An approved refund is normally returned through the payment provider named in your receipt to the original payment method where possible. Processing time depends on the payment method and the rules applicable to the request; statutory withdrawal timing takes priority.",
            "A refunded or charged-back purchase may no longer provide rights to start new games. We do not delete your saved show merely because you request a refund. Your mandatory consumer rights and Paddle's applicable Refund Policy take priority over inconsistent wording in this policy.",
          ],
        },
      ],
    },
  },
}

export const publishedLegalPolicies =
  validateLegalPolicies(approvedPolicyBundle).published
