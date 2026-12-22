import storyMedia from "./story-media.json" with { type: "json" }
import { openingCoverLayoutSchema } from "./opening-cover-schema"
import perfectPairAssets from "./perfect-pair-assets.json" with { type: "json" }
import { PERFECT_PAIR_THEME_VERSION } from "./perfect-pair-theme"
import celebrationContent from "../show-library/celebration-game-content.json" with { type: "json" }
import throughTheYearsAssets from "./through-the-years-assets.json" with { type: "json" }
import { isThroughTheYearsTheme } from "./through-the-years"
import { aroundTheWorldExpedition } from "./around-the-world"
import {
  numberQuestCoverArt,
  numberQuestTemplateThemeVersion,
} from "./number-quest-cover-art"
import screens from "./story-screens.json" with { type: "json" }
import officeArt from "./office-art.json" with { type: "json" }
import classicManifest from "./classic.manifest.json" with { type: "json" }
import originalAudioAssets from "./original-audio-assets.json" with { type: "json" }
import galleryAssets from "./gallery-assets.json" with { type: "json" }
import {
  CELEBRATION_COVER_VERSION,
  celebrationCover,
} from "./celebration-cover-art"
import {
  showThemeDefinitionSchema,
  type ShowThemeDefinition,
} from "./definition"

interface GalleryThemeStyle {
  id: string
  catalogueId: string
  backdrop?: string
  musicFamily?: string
  useClassicArtwork?: boolean
  names: readonly string[]
  descriptions: readonly string[]
  background: string
  mid: string
  accent: string
  secondary: string
}

// Names and short descriptions are authored for all supported editor locales.
const defaultLabels = [
  "Default",
  "Par défaut",
  "Standard",
  "Predeterminado",
  "Predefinito",
  "標準",
  "Varsayılan",
  "Mặc định",
  "ברירת מחדל",
]
const silentLabels = [
  "Silent",
  "Silencieux",
  "Stumm",
  "Silencio",
  "Silenzioso",
  "無音",
  "Sessiz",
  "Im lặng",
  "ללא קול",
]

const styles: readonly GalleryThemeStyle[] = [
  {
    id: "school-files",
    catalogueId: "school-files",
    backdrop: "classroom",
    background: "#102e58",
    mid: "#245a83",
    accent: "#9ae9fd",
    secondary: "#aedafb",
    names: [
      "School Files",
      "School Files",
      "School Files",
      "School Files",
      "School Files",
      "School Files",
      "School Files",
      "School Files",
      "תיקי בית הספר",
    ],
    descriptions: [
      "A fun, school-inspired design for class quizzes, reunions and educational events.",
      "A fun, school-inspired design for class quizzes, reunions and educational events.",
      "A fun, school-inspired design for class quizzes, reunions and educational events.",
      "A fun, school-inspired design for class quizzes, reunions and educational events.",
      "A fun, school-inspired design for class quizzes, reunions and educational events.",
      "A fun, school-inspired design for class quizzes, reunions and educational events.",
      "A fun, school-inspired design for class quizzes, reunions and educational events.",
      "A fun, school-inspired design for class quizzes, reunions and educational events.",
      "עיצוב כיתתי משעשע לחידונים, מפגשי מחזור ואירועי לימוד.",
    ],
  },
  {
    id: "number-quest",
    catalogueId: "number-quest",
    backdrop: "number-quest",
    background: "#131a43",
    mid: "#314c7a",
    accent: "#bcff59",
    secondary: "#8bd9ff",
    names: [
      "Number Quest",
      "Number Quest",
      "Number Quest",
      "Number Quest",
      "Number Quest",
      "Number Quest",
      "Number Quest",
      "Number Quest",
      "מסע המספרים",
    ],
    descriptions: [
      "Maths challenges, mental arithmetic and number puzzles.",
      "Maths challenges, mental arithmetic and number puzzles.",
      "Maths challenges, mental arithmetic and number puzzles.",
      "Maths challenges, mental arithmetic and number puzzles.",
      "Maths challenges, mental arithmetic and number puzzles.",
      "Maths challenges, mental arithmetic and number puzzles.",
      "Maths challenges, mental arithmetic and number puzzles.",
      "Maths challenges, mental arithmetic and number puzzles.",
      "אתגרי מתמטיקה, חשבון בעל פה וחידות מספרים.",
    ],
    musicFamily: "neon-arcade",
  },
  {
    id: "time-travellers",
    catalogueId: "time-travellers",
    backdrop: "time-travellers",
    background: "#392836",
    mid: "#704150",
    accent: "#ffd78d",
    secondary: "#f3ac9e",
    names: [
      "Time Travellers",
      "Time Travellers",
      "Time Travellers",
      "Time Travellers",
      "Time Travellers",
      "Time Travellers",
      "Time Travellers",
      "Time Travellers",
      "נוסעים בזמן",
    ],
    descriptions: [
      "Explore history through fascinating people, discoveries and events.",
      "Explore history through fascinating people, discoveries and events.",
      "Explore history through fascinating people, discoveries and events.",
      "Explore history through fascinating people, discoveries and events.",
      "Explore history through fascinating people, discoveries and events.",
      "Explore history through fascinating people, discoveries and events.",
      "Explore history through fascinating people, discoveries and events.",
      "Explore history through fascinating people, discoveries and events.",
      "גלו את ההיסטוריה דרך אנשים, תגליות ואירועים מרתקים.",
    ],
    musicFamily: "royal-quiz",
  },
  {
    id: "around-the-world",
    catalogueId: "around-the-world",
    backdrop: "around-the-world",
    background: "#0e374a",
    mid: "#38635f",
    accent: "#8bf7da",
    secondary: "#8fcdf2",
    names: [
      "Around the World",
      "Around the World",
      "Around the World",
      "Around the World",
      "Around the World",
      "Around the World",
      "Around the World",
      "Around the World",
      "מסביב לעולם",
    ],
    descriptions: [
      "Discover countries, cities, landmarks and cultures.",
      "Discover countries, cities, landmarks and cultures.",
      "Discover countries, cities, landmarks and cultures.",
      "Discover countries, cities, landmarks and cultures.",
      "Discover countries, cities, landmarks and cultures.",
      "Discover countries, cities, landmarks and cultures.",
      "Discover countries, cities, landmarks and cultures.",
      "Discover countries, cities, landmarks and cultures.",
      "גלו ארצות, ערים, אתרים ותרבויות.",
    ],
    musicFamily: "magic-storybook",
  },
  {
    id: "tadazz-electric-social",
    catalogueId: "crowd",
    background: "#18133c",
    mid: "#702d9a",
    accent: "#57e9ff",
    secondary: "#ef9fc3",
    names: [
      "Electric Social",
      "Rencontre électrique",
      "Electric Social",
      "Encuentro eléctrico",
      "Incontro elettrico",
      "エレクトリック・ソーシャル",
      "Elektrik Sosyali",
      "Kết nối rực rỡ",
      "מפגש מחשמל",
    ],
    descriptions: [
      "Vibrant rings and cyan light for lively group conversations.",
      "Des anneaux vibrants et une lumière cyan pour les échanges en groupe.",
      "Leuchtende Ringe und Cyanlicht für lebendige Gruppenrunden.",
      "Aros vibrantes y luz cian para conversaciones en grupo.",
      "Anelli vivaci e luce ciano per conversazioni di gruppo.",
      "鮮やかなリングとシアンの光でグループの会話を彩ります。",
      "Canlı grup sohbetleri için parlak halkalar ve camgöbeği ışık.",
      "Vòng tròn và ánh sáng xanh cho cuộc trò chuyện sôi nổi.",
      "טבעות צבעוניות ואור טורקיז למפגשים מלאי שיחה.",
    ],
  },
  {
    id: "tadazz-midnight-club",
    catalogueId: "quiz",
    background: "#071827",
    mid: "#143a58",
    accent: "#e8be69",
    secondary: "#94c9d6",
    names: [
      "Midnight Club",
      "Club de minuit",
      "Mitternachtsclub",
      "Club de medianoche",
      "Club di mezzanotte",
      "ミッドナイト・クラブ",
      "Gece Yarısı Kulübü",
      "Câu lạc bộ nửa đêm",
      "מועדון חצות",
    ],
    descriptions: [
      "Navy, brushed gold and Art Deco arches for a refined quiz night.",
      "Bleu marine, or et arches Art déco pour une soirée quiz élégante.",
      "Marineblau, Gold und Art-déco-Bögen für einen stilvollen Quizabend.",
      "Azul marino, oro y arcos art déco para un concurso elegante.",
      "Blu navy, oro e archi Art Déco per un quiz raffinato.",
      "ネイビー、ゴールド、アールデコのアーチで上品なクイズの夜を。",
      "Zarif bir bilgi yarışması için lacivert, altın ve Art Deco kemerler.",
      "Xanh hải quân, vàng và vòm Art Deco cho đêm đố vui thanh lịch.",
      "כחול עמוק, זהב וקשתות אר דקו לערב חידון אלגנטי.",
    ],
  },
  {
    id: "tadazz-storybook-grove",
    catalogueId: "story",
    background: "#12372b",
    mid: "#3a6553",
    accent: "#f4c983",
    secondary: "#a6d3a8",
    names: [
      "Storybook Grove",
      "Bosquet des histoires",
      "Märchenhain",
      "Bosque de cuentos",
      "Boschetto delle storie",
      "物語の森",
      "Masal Korusu",
      "Khu rừng cổ tích",
      "חורשת הסיפורים",
    ],
    descriptions: [
      "Forest greens, warm stars and gentle leaves for young storytellers.",
      "Verts forestiers, étoiles et feuillages pour les jeunes conteurs.",
      "Waldgrün, warme Sterne und sanfte Blätter für junge Erzähler.",
      "Verdes, estrellas cálidas y hojas para pequeños narradores.",
      "Verdi del bosco, stelle e foglie per giovani narratori.",
      "森の緑、温かな星、やさしい葉が物語を引き立てます。",
      "Küçük hikâyeciler için orman yeşili, sıcak yıldızlar ve yapraklar.",
      "Màu xanh rừng, sao ấm áp và lá dịu dàng cho người kể chuyện nhỏ.",
      "ירוק יער, כוכבים חמימים ועלים עדינים למספרי סיפורים צעירים.",
    ],
  },
  {
    id: "tadazz-colour-pop",
    catalogueId: "picture",
    background: "#132563",
    mid: "#3d4ba6",
    accent: "#ffaf8d",
    secondary: "#8edbdc",
    names: [
      "Colour Pop",
      "Éclat de couleurs",
      "Farbenfreude",
      "Explosión de color",
      "Esplosione di colore",
      "カラーポップ",
      "Renk Patlaması",
      "Sắc màu bật sáng",
      "חגיגת צבע",
    ],
    descriptions: [
      "Cobalt tiles, coral accents and original illustrated picture cards.",
      "Carreaux cobalt, touches corail et cartes illustrées originales.",
      "Kobaltblaue Formen, Koralle und originale Bildkarten.",
      "Formas cobalto, detalles coral y tarjetas ilustradas originales.",
      "Forme cobalto, accenti corallo e carte illustrate originali.",
      "コバルト色のタイル、コーラルのアクセント、オリジナルの絵札。",
      "Kobalt şekiller, mercan vurgular ve özgün resimli kartlar.",
      "Ô xanh coban, điểm nhấn san hô và thẻ tranh nguyên bản.",
      "צורות בכחול קובלט, נגיעות אלמוג וכרטיסי איור מקוריים.",
    ],
  },
  {
    id: "tadazz-curiosity-lab",
    catalogueId: "truth",
    background: "#093b3e",
    mid: "#17645d",
    accent: "#c5ef88",
    secondary: "#82d5c9",
    names: [
      "Curiosity Lab",
      "Laboratoire de curiosité",
      "Neugierlabor",
      "Laboratorio de curiosidad",
      "Laboratorio della curiosità",
      "好奇心ラボ",
      "Merak Laboratuvarı",
      "Phòng thí nghiệm tò mò",
      "מעבדת הסקרנות",
    ],
    descriptions: [
      "Botanical teal and lime geometry for discoveries and quick facts.",
      "Turquoise et géométrie citron vert pour les découvertes.",
      "Petrol und limettengrüne Geometrie für Fakten und Entdeckungen.",
      "Verde azulado y geometría lima para descubrir nuevos datos.",
      "Verde petrolio e geometrie lime per nuove scoperte.",
      "ティールとライムの幾何学模様で新しい発見を。",
      "Keşifler için petrol yeşili ve limon yeşili geometriler.",
      "Xanh ngọc và hình học xanh chanh cho khám phá mới.",
      "טורקיז ירקרק וגאומטריה בצבע ליים לגילויים ועובדות.",
    ],
  },
  {
    id: "tadazz-golden-hour",
    catalogueId: "finale",
    background: "#2c1738",
    mid: "#65404e",
    accent: "#f5c96b",
    secondary: "#e7c2d4",
    names: [
      "Golden Hour",
      "Heure dorée",
      "Goldene Stunde",
      "Hora dorada",
      "Ora dorata",
      "ゴールデンアワー",
      "Altın Saat",
      "Giờ vàng",
      "שעת הזהב",
    ],
    descriptions: [
      "Plum velvet, golden rays and fine stars for a memorable finale.",
      "Prune, rayons dorés et étoiles pour une finale mémorable.",
      "Pflaumentöne, goldene Strahlen und Sterne für ein großes Finale.",
      "Ciruela, rayos dorados y estrellas para una final memorable.",
      "Prugna, raggi dorati e stelle per un finale memorabile.",
      "プラム色、金色の光、繊細な星がフィナーレを彩ります。",
      "Unutulmaz bir final için mürdüm, altın ışıklar ve yıldızlar.",
      "Tím mận, tia vàng và sao cho màn kết đáng nhớ.",
      "קטיפה בגוון שזיף, קרני זהב וכוכבים לרגע סיום חגיגי.",
    ],
  },
  {
    id: "tadazz-family-fiesta",
    catalogueId: "family",
    background: "#3d2435",
    mid: "#774957",
    accent: "#ffbf91",
    secondary: "#c8dcaf",
    names: [
      "Family Fiesta",
      "Fête en famille",
      "Familienfest",
      "Fiesta familiar",
      "Festa in famiglia",
      "ファミリー・フィエスタ",
      "Aile Şenliği",
      "Ngày hội gia đình",
      "חגיגה משפחתית",
    ],
    descriptions: [
      "Warm terracotta, soft sage and paper confetti for every generation.",
      "Terre cuite, sauge et confettis pour toutes les générations.",
      "Warmes Terrakotta, Salbeigrün und Konfetti für alle Generationen.",
      "Terracota, salvia y confeti para todas las generaciones.",
      "Terracotta, salvia e coriandoli per tutte le generazioni.",
      "温かなテラコッタ、セージ、紙吹雪で世代をつなぎます。",
      "Her kuşak için sıcak terakota, adaçayı ve konfeti.",
      "Màu đất ấm, xanh xô thơm và hoa giấy cho mọi thế hệ.",
      "טרקוטה חמימה, ירוק מרווה וקונפטי לכל הדורות.",
    ],
  },
  {
    id: "tadazz-discovery-lab",
    catalogueId: "classroom",
    background: "#102e58",
    mid: "#245a83",
    accent: "#8bdced",
    secondary: "#f6d78a",
    names: [
      "Discovery Lab",
      "Laboratoire des découvertes",
      "Entdeckerlabor",
      "Laboratorio de descubrimientos",
      "Laboratorio delle scoperte",
      "発見ラボ",
      "Keşif Laboratuvarı",
      "Phòng khám phá",
      "מעבדת התגליות",
    ],
    descriptions: [
      "Ink blue, sky accents and orbital shapes for curious classrooms.",
      "Bleu encre, ciel et orbites pour les classes curieuses.",
      "Tintenblau, Himmelstöne und Umlaufbahnen für neugierige Klassen.",
      "Azul tinta, cielo y órbitas para aulas curiosas.",
      "Blu inchiostro, cielo e orbite per classi curiose.",
      "インクブルー、空色、軌道の形で教室の好奇心を育てます。",
      "Meraklı sınıflar için mürekkep mavisi, gök tonları ve yörüngeler.",
      "Xanh mực, xanh trời và quỹ đạo cho lớp học ham khám phá.",
      "כחול דיו, תכלת ומסלולי כוכבים לכיתות סקרניות.",
    ],
  },
  {
    id: "tadazz-team-together",
    catalogueId: "team",
    background: "#102e35",
    mid: "#27616a",
    accent: "#ffad98",
    secondary: "#9bd9d5",
    names: [
      "Team Together",
      "Équipe unie",
      "Gemeinsam im Team",
      "Equipo unido",
      "Squadra unita",
      "チーム・トゥギャザー",
      "Birlikte Takım",
      "Cùng một đội",
      "צוות ביחד",
    ],
    descriptions: [
      "Professional petrol, soft coral and connected shapes for teams.",
      "Pétrole, corail et formes reliées pour les équipes.",
      "Petrol, sanftes Korallrot und verbundene Formen für Teams.",
      "Petróleo, coral suave y formas conectadas para equipos.",
      "Petrolio, corallo tenue e forme connesse per le squadre.",
      "落ち着いたティール、コーラル、つながる形がチームを表現します。",
      "Takımlar için petrol, yumuşak mercan ve bağlantılı şekiller.",
      "Xanh trầm, san hô dịu và hình kết nối dành cho đội nhóm.",
      "טורקיז עמוק, אלמוג עדין וצורות מחוברות לצוותים וארגונים.",
    ],
  },
]

const celebrationNames: Record<string, string> = {
  "perfect-pair": "הזוג המושלם",
  "birthday-spotlight": "יום הולדת באור הזרקורים",
  "through-the-years": "לאורך השנים",
  "the-big-12": "בת מצווה — 12!",
}

function makeGalleryTheme(style: GalleryThemeStyle): ShowThemeDefinition {
  const theme = showThemeDefinitionSchema.parse(classicManifest)
  const rename = (value: string) =>
    value.replace(/^tadazz-classic\./u, `${style.id}.`)
  theme.id = style.id
  theme.kind = style.useClassicArtwork ? "code-backed" : "declarative"
  theme.nameKey = `gallery:${style.catalogueId}.name`
  theme.descriptionKey = `gallery:${style.catalogueId}.description`
  theme.provenance =
    style.id in celebrationNames
      ? "Tadazz celebration design preview based on the written Asana brief."
      : "Original Tadazz public gallery theme, authored 19 November 2026. Source-controlled geometric artwork and existing trusted native stage; available to every account."
  const localize = (index: number) => ({
    [theme.nameKey]: style.names[index],
    [theme.descriptionKey]: style.descriptions[index],
    "extensions:themes.default": defaultLabels[index],
    "extensions:themes.silent": silentLabels[index],
  })
  theme.localizations = {
    en: localize(0),
    fr: localize(1),
    de: localize(2),
    es: localize(3),
    it: localize(4),
    ja: localize(5),
    tr: localize(6),
    vi: localize(7),
    he: localize(8),
  }

  if (!style.useClassicArtwork) {
    theme.tokens = {
      ...theme.tokens,
      background: style.background,
      foreground: "#fff9ef",
      accent: style.accent,
      fontId: "rubik",
      imageSizing: "square-contain",
      palette: {
        night: style.background,
        purple: style.mid,
        violet: style.mid,
        pink: style.secondary,
        blue: style.secondary,
        royal: style.mid,
        lime: style.accent,
        gold: style.accent,
        cream: "#fff9ef",
        ink: style.background,
      },
    }
  }

  const backdrop = style.backdrop ?? style.catalogueId
  const extras = [...galleryAssets, ...officeArt].filter(
    (asset) =>
      (style.useClassicArtwork
        ? asset.name === "story-builder-poster"
        : asset.name === `${backdrop}-backdrop`) ||
      (style.id === "the-big-12" && asset.name === "the-big-12-poster") ||
      (style.catalogueId === "picture" &&
        asset.name.startsWith("picture-") &&
        asset.name !== "picture-backdrop") ||
      (style.id in celebrationNames &&
        (asset.name.startsWith(`${style.id}-example-`) ||
          (style.id === "birthday-spotlight" &&
            asset.name.startsWith("the-big-12-example-child-")))),
  )
  let provenance =
    "Original vector geometry authored for Tadazz and rendered with Chromium on the Linux server on 19 November 2026. SVG sources and renderer are in extensions/site-assets/gallery. No external artwork."

  if (style.id === "staff-party") {
    provenance =
      "Original Out of Office artwork from the bundled Staff Party design."
  } else if (style.id in celebrationNames) {
    provenance =
      "Text-free Tadazz celebration concept artwork generated for visual review."
  }

  theme.assets.push(
    ...extras.map((asset) => ({
      id: `gallery-${asset.name}`,
      url: asset.url,
      kind: "image" as const,
      sha256: asset.sha256,
      bytes: asset.bytes,
      rights: "owner-authorized" as const,
      provenance,
      preload: "slot" as const,
    })),
  )
  const backdropId = `gallery-${backdrop}-backdrop`

  if (style.useClassicArtwork) {
    theme.posterAssetId = "gallery-story-builder-poster"
  } else {
    theme.posterAssetId =
      style.id === "the-big-12" ? "gallery-the-big-12-poster" : backdropId
    theme.adapterAssets.questionBackdrop = backdropId
    theme.adapterAssets.showBackdrop = backdropId
  }

  for (const slot of Object.values(theme.slots)) {
    slot.defaultVariantId = rename(slot.defaultVariantId)
    for (const variant of slot.variants) {
      variant.id = rename(variant.id)

      if (!style.useClassicArtwork) {
        variant.backgroundAssetId = backdropId
      }
    }
  }
  for (const event of Object.values(theme.audioEvents)) {
    event.defaultVariantId = rename(event.defaultVariantId)
    for (const variant of event.variants) {
      variant.id = rename(variant.id)
    }
  }
  for (const cue of Object.values(theme.choreographyCues)) {
    cue.variantId = rename(cue.variantId)
  }

  const music = originalAudioAssets.find(
    (asset) =>
      asset.family === style.musicFamily && asset.name === "voting-bed",
  )
  const voting = theme.audioEvents.answersMusic
  const defaultVoting = voting.variants.find(
    (variant) => variant.id === voting.defaultVariantId,
  )

  if (music && defaultVoting) {
    const id = `${style.id}.voting-bed`
    theme.assets.push({
      id,
      url: music.url,
      kind: "audio",
      sha256: music.sha256,
      bytes: music.bytes,
      rights: "owner-authorized",
      provenance: "Existing Tadazz original theme voting music.",
      preload: "slot",
    })
    defaultVoting.assetId = id
  }

  return showThemeDefinitionSchema.parse(theme)
}

/** Built once from reviewed source; copied into each account/room registry. */
const storyName = "Story Builder"
const storyDescription =
  "An interactive storytelling experience where the audience decides what happens next."
const storyBuilderTheme = makeGalleryTheme({
  id: "story-builder",
  catalogueId: "story-builder",
  useClassicArtwork: true,
  names: [...Array<string>(8).fill(storyName), "בונים סיפור"],
  descriptions: [
    ...Array<string>(8).fill(storyDescription),
    "חוויה שבה הקהל בוחר מה יקרה בהמשך הסיפור.",
  ],
  background: classicManifest.tokens.background,
  mid: classicManifest.tokens.palette.purple,
  accent: classicManifest.tokens.accent,
  secondary: classicManifest.tokens.palette.gold,
})

const legacyCelebrations = celebrationContent.map((game) =>
  makeGalleryTheme({
    ...game.theme,
    id: game.id,
    catalogueId: game.id,
    names: [...Array<string>(8).fill(game.title), celebrationNames[game.id]],
    descriptions: Array<string>(9).fill(game.description),
  }),
)

const celebrationCoverThemes = legacyCelebrations.map((previous) => {
  const cover = celebrationCover(previous.id)

  if (!cover) {
    throw new Error(`Missing celebration cover: ${previous.id}`)
  }

  const theme = structuredClone(previous)
  theme.version = CELEBRATION_COVER_VERSION
  const assetId = `${theme.id}.approved.cover`
  theme.assets.push({
    id: assetId,
    url: cover.url,
    kind: "image",
    sha256: cover.sha256,
    bytes: cover.bytes,
    rights: "owner-authorized",
    provenance: `Original generated photo-free celebration title artwork. Source SHA-256: ${
      cover.source_sha256
    }`,
    preload: "slot",
  })
  theme.posterAssetId = assetId
  const openingAssetId = `${theme.id}.approved.opening`
  theme.assets.push({
    id: openingAssetId,
    url: cover.opening.url,
    kind: "image",
    sha256: cover.opening.sha256,
    bytes: cover.opening.bytes,
    rights: "owner-authorized",
    provenance: `Title-free derivative of the original approved cover, retaining live editable titles. Original poster SHA-256: ${
      cover.opening.original_poster_sha256
    }`,
    preload: "slot",
  })
  for (const variant of theme.slots.opening.variants) {
    variant.backgroundAssetId = openingAssetId
    variant.openingCover = openingCoverLayoutSchema.parse(cover.opening.layout)
  }

  if (isThroughTheYearsTheme(theme)) {
    theme.assets.push(
      ...throughTheYearsAssets.map((asset) => ({
        ...asset,
        kind: asset.kind === "video" ? ("video" as const) : ("image" as const),
        rights: "owner-authorized" as const,
        provenance:
          "Through the Years supplied animation and artwork, December 20 2026",
        preload: "slot" as const,
      })),
    )
    const backgrounds = {
      lobby: "lobby-delta",
      question: "gameplay",
      answerCards: "gameplay",
      voting: "gameplay",
      voteLock: "gameplay",
      resultsReveal: "gameplay",
    } as const
    for (const slot of Object.keys(
      backgrounds,
    ) as (keyof typeof backgrounds)[]) {
      const definition = theme.slots[slot]
      const variant = definition.variants.find(
        ({ id }) => id === definition.defaultVariantId,
      )

      if (variant) {
        variant.backgroundAssetId = `through-the-years.anniversary.${backgrounds[slot]}`
      }
    }
  }

  return showThemeDefinitionSchema.parse(theme)
})

const perfectPairTheme = (() => {
  const previous = celebrationCoverThemes.find((theme) => theme.id === "perfect-pair")
  if (!previous) {
    throw new Error("Missing Perfect Pair cover theme")
  }

  const theme = structuredClone(previous)
  theme.version = PERFECT_PAIR_THEME_VERSION
  theme.assets.push(
    ...perfectPairAssets.map((asset) => ({
      ...asset,
      kind: asset.kind === "video" ? ("video" as const) : ("image" as const),
      rights: "owner-authorized" as const,
      preload: "slot" as const,
    })),
  )
  const gameplay = "perfect-pair.gameplay-emerald"
  theme.adapterAssets.questionBackdrop = gameplay
  theme.adapterAssets.showBackdrop = gameplay
  for (const [id, slot] of Object.entries(theme.slots)) {
    if (id === "opening") {
      continue
    }
    for (const variant of slot.variants) {
      variant.backgroundAssetId = id === "lobby" ? "perfect-pair.join-emerald" : gameplay
    }
  }

  return showThemeDefinitionSchema.parse(theme)
})()

const galleryThemes = styles.map(makeGalleryTheme)

// A new immutable revision updates the cover without rewriting existing pins.
const numberQuestCoverTheme = (() => {
  const previous = galleryThemes.find(
    (theme) => theme.id === numberQuestCoverArt.id,
  )

  if (!previous) {
    throw new Error("Missing original Number Quest theme")
  }

  const theme = structuredClone(previous)
  const assetId = "number-quest.original.cover"
  theme.version = numberQuestCoverArt.version
  theme.assets.push({
    id: assetId,
    url: numberQuestCoverArt.url,
    kind: "image",
    sha256: numberQuestCoverArt.sha256,
    bytes: numberQuestCoverArt.bytes,
    rights: "owner-authorized",
    provenance: `Goldy's original Number Quest cover composition with native Tadazz branding. Source SHA-256: ${
      numberQuestCoverArt.source_sha256
    }`,
    preload: "slot",
  })
  theme.posterAssetId = assetId

  return showThemeDefinitionSchema.parse(theme)
})()

const numberQuestTemplateTheme = showThemeDefinitionSchema.parse({
  ...numberQuestCoverTheme,
  version: numberQuestTemplateThemeVersion,
  assets: [
    ...numberQuestCoverTheme.assets,
    ...galleryAssets
      .filter(({ name }) => name.startsWith("number-quest-cube-net-"))
      .map(({ name, url, sha256, bytes }) => ({
        id: `gallery-${name}`,
        url,
        sha256,
        bytes,
        kind: "image",
        rights: "owner-authorized",
        provenance:
          "Owner-approved square coordinates from Tadazz task 1221203054241892. Source: number-quest-cube-nets.json.",
        preload: "slot",
      })),
  ],
})

const staffTheme = makeGalleryTheme({
  id: "staff-party",
  catalogueId: "staff-party",
  names: [...Array<string>(8).fill("Out of Office!"), "מסיבת צוות"],
  descriptions: [
    ...Array<string>(8).fill(
      "A school staff quiz with staffroom humour and school memories.",
    ),
    "חידון לצוות בית הספר עם הומור מחדר המורים וזיכרונות משותפים.",
  ],
  background: "#182d39",
  mid: "#26485b",
  accent: "#ffd457",
  secondary: "#d93728",
})
staffTheme.provenance =
  "Original Out of Office! artwork and Staff Party template, adapted for the native editable stage."
function requireGalleryAsset<T>(asset: T | undefined): T {
  if (!asset) {
    throw new Error("Missing registered gallery artwork or theme")
  }

  return asset
}

const staffPoster = requireGalleryAsset(
  officeArt.find((a) => a.name === "staff-party-poster"),
)
staffTheme.assets.push({
  id: "staff-party.poster",
  url: staffPoster.url,
  sha256: staffPoster.sha256,
  bytes: staffPoster.bytes,
  kind: "image",
  rights: "owner-authorized",
  provenance:
    "Original Staff Party Out of Office! cover from the editable template.",
  preload: "slot",
})
staffTheme.posterAssetId = "staff-party.poster"
const timeTheme = structuredClone(
  requireGalleryAsset(galleryThemes.find((x) => x.id === "time-travellers")),
)
const timePoster = requireGalleryAsset(
  officeArt.find((x) => x.name === "time-travellers-original"),
)
timeTheme.version = "1.1.0"
timeTheme.assets.push({
  id: "time-travellers.poster",
  url: timePoster.url,
  sha256: timePoster.sha256,
  bytes: timePoster.bytes,
  kind: "image",
  rights: "owner-authorized",
  provenance:
    "Unmodified Time Travellers original time-machine poster, package 1.0.0.",
  preload: "slot",
})
timeTheme.posterAssetId = "time-travellers.poster"
const worldTheme = structuredClone(
  requireGalleryAsset(galleryThemes.find((x) => x.id === "around-the-world")),
)
const worldPoster = requireGalleryAsset(
  officeArt.find((x) => x.name === "around-the-world-original"),
)
worldTheme.version = "1.1.0"
worldTheme.assets.push({
  id: "around-the-world.poster",
  url: worldPoster.url,
  sha256: worldPoster.sha256,
  bytes: worldPoster.bytes,
  kind: "image",
  rights: "owner-authorized",
  provenance:
    "Original full-size Around the World globe and landmarks artwork provided by Goldy on 13 December 2026.",
  preload: "slot",
})
worldTheme.posterAssetId = "around-the-world.poster"
const worldExpeditionTheme = showThemeDefinitionSchema.parse(
  aroundTheWorldExpedition(worldTheme),
)
const storyCoverTheme = structuredClone(storyBuilderTheme)
storyCoverTheme.version = "1.1.0"
const storyPoster = requireGalleryAsset(
  officeArt.find((a) => a.name === "story-builder-original"),
)
storyCoverTheme.assets.push({
  id: "story-builder.poster",
  url: storyPoster.url,
  sha256: storyPoster.sha256,
  bytes: storyPoster.bytes,
  kind: "image",
  rights: "owner-authorized",
  provenance:
    "Creating Worlds original individual answer illustrations verified against both saved rounds, revisions 14 and 15. Round 1, Q1/A2 Working Girl, Q2/A4 Mysterious Stranger, Q3/A2 Victorian Era, Q4/A2 A Shocking Confession. No category sheets or event branding.",
  preload: "slot",
})
storyCoverTheme.posterAssetId = "story-builder.poster"

const storyBookTheme = structuredClone(storyBuilderTheme)
storyBookTheme.version = "1.2.0"

for (const [i, screen] of screens.entries()) {
  storyBookTheme.assets.push({
    ...screen,
    id: `story.screen-${i + 1}`,
    kind: "image",
    rights: "owner-authorized",
    provenance:
      "Owner approved Creating Worlds standalone artwork, December 13 2026",
    preload: "slot",
  })
}

storyBookTheme.posterAssetId = "story.screen-1"

const photoStory = structuredClone(storyBookTheme)
photoStory.version = "1.3.0"
for (const asset of storyMedia) {
  photoStory.assets.push({
    ...asset,
    kind: asset.url.endsWith(".mp4") ? "video" : "image",
    rights: "owner-authorized",
    provenance: "Story Builder supplied handover, December 19 2026",
    preload: "slot",
  })
}
photoStory.posterAssetId = "story.cover"

export const bundledGalleryThemes = Object.freeze([
  ...galleryThemes,
  numberQuestCoverTheme,
  numberQuestTemplateTheme,
  timeTheme,
  worldTheme,
  worldExpeditionTheme,
  ...legacyCelebrations,
  ...celebrationCoverThemes,
  perfectPairTheme,
  storyBuilderTheme,
  storyCoverTheme,
  storyBookTheme,
  photoStory,
  staffTheme,
])
