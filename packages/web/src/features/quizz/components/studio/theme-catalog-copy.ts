const en = {
  description:
    "Choose a design, preview the show, then use it in a new or existing game.",
  search: "Search themes",
  all: "All designs",
  included: "Included themes",
  installed: "Installed themes",
  empty: "No themes found",
  emptyHint: "Try another search or filter.",
  useTheme: "Use this theme",
  useTitle: "Use {{name}}",
  chooseGame: "Choose a game",
  chooseGameHint:
    "Your questions, media and round designs stay in place. Review the change in the editor before saving.",
  createGame: "Create a new game",
  applied: "Theme applied. Save your game to keep the change.",
  selectionUnavailable:
    "This theme version is no longer available. Choose an available design below.",
  pendingDescription:
    "Apply {{name}} to this game, then save to keep the change.",
  sampleQuestion: "How will your question look?",
  previewHint: "Explore the design across the show.",
} as const

type Copy = { [Key in keyof typeof en]: string }
const translations: Record<string, Copy> = {
  en,
  he: {
    description: "בחרו עיצוב, צפו במופע לדוגמה והשתמשו בו במשחק חדש או קיים.",
    search: "חיפוש ערכות עיצוב",
    all: "כל העיצובים",
    included: "ערכות מובנות",
    installed: "ערכות מותקנות",
    empty: "לא נמצאו ערכות עיצוב",
    emptyHint: "נסו חיפוש או סינון אחר.",
    useTheme: "שימוש בערכה",
    useTitle: "שימוש ב־{{name}}",
    chooseGame: "בחירת משחק",
    chooseGameHint:
      "השאלות, המדיה ועיצובי הסבבים נשמרים. בדקו את השינוי בעורך לפני השמירה.",
    createGame: "יצירת משחק חדש",
    applied: "הערכה הוחלה. שמרו את המשחק כדי לשמור את השינוי.",
    selectionUnavailable:
      "גרסת הערכה הזאת אינה זמינה עוד. בחרו עיצוב זמין למטה.",
    pendingDescription: "החילו את {{name}} על המשחק ושמרו כדי לשמור את השינוי.",
    sampleQuestion: "כך תיראה השאלה שלכם",
    previewHint: "גלו את העיצוב לאורך המופע.",
  },
  fr: {
    description:
      "Choisissez un style, prévisualisez le spectacle, puis utilisez-le dans un jeu nouveau ou existant.",
    search: "Rechercher un thème",
    all: "Tous les styles",
    included: "Thèmes inclus",
    installed: "Thèmes installés",
    empty: "Aucun thème trouvé",
    emptyHint: "Essayez une autre recherche ou un autre filtre.",
    useTheme: "Utiliser ce thème",
    useTitle: "Utiliser {{name}}",
    chooseGame: "Choisir un jeu",
    chooseGameHint:
      "Vos questions, médias et styles de manches sont conservés. Vérifiez le changement dans l’éditeur avant d’enregistrer.",
    createGame: "Créer un nouveau jeu",
    applied: "Thème appliqué. Enregistrez le jeu pour conserver le changement.",
    selectionUnavailable:
      "Cette version du thème n’est plus disponible. Choisissez un style disponible ci-dessous.",
    pendingDescription:
      "Appliquez {{name}} à ce jeu, puis enregistrez le changement.",
    sampleQuestion: "À quoi ressemblera votre question ?",
    previewHint: "Découvrez le style tout au long du spectacle.",
  },
  de: {
    description:
      "Wähle ein Design, sieh dir die Show an und verwende es in einem neuen oder vorhandenen Spiel.",
    search: "Designs suchen",
    all: "Alle Designs",
    included: "Enthaltene Designs",
    installed: "Installierte Designs",
    empty: "Keine Designs gefunden",
    emptyHint: "Versuche eine andere Suche oder einen anderen Filter.",
    useTheme: "Dieses Design verwenden",
    useTitle: "{{name}} verwenden",
    chooseGame: "Spiel auswählen",
    chooseGameHint:
      "Fragen, Medien und Rundendesigns bleiben erhalten. Prüfe die Änderung im Editor vor dem Speichern.",
    createGame: "Neues Spiel erstellen",
    applied:
      "Design angewendet. Speichere das Spiel, um die Änderung zu behalten.",
    selectionUnavailable:
      "Diese Designversion ist nicht mehr verfügbar. Wähle unten ein verfügbares Design.",
    pendingDescription:
      "Wende {{name}} auf dieses Spiel an und speichere die Änderung.",
    sampleQuestion: "Wie wird deine Frage aussehen?",
    previewHint: "Entdecke das Design in allen Teilen der Show.",
  },
  es: {
    description:
      "Elige un diseño, previsualiza el espectáculo y úsalo en un juego nuevo o existente.",
    search: "Buscar temas",
    all: "Todos los diseños",
    included: "Temas incluidos",
    installed: "Temas instalados",
    empty: "No se encontraron temas",
    emptyHint: "Prueba otra búsqueda u otro filtro.",
    useTheme: "Usar este tema",
    useTitle: "Usar {{name}}",
    chooseGame: "Elegir un juego",
    chooseGameHint:
      "Se conservan tus preguntas, archivos multimedia y diseños de ronda. Revisa el cambio en el editor antes de guardar.",
    createGame: "Crear un juego nuevo",
    applied: "Tema aplicado. Guarda el juego para conservar el cambio.",
    selectionUnavailable:
      "Esta versión del tema ya no está disponible. Elige un diseño disponible a continuación.",
    pendingDescription: "Aplica {{name}} a este juego y guarda el cambio.",
    sampleQuestion: "¿Cómo se verá tu pregunta?",
    previewHint: "Explora el diseño a lo largo del espectáculo.",
  },
  it: {
    description:
      "Scegli un design, guarda l’anteprima dello spettacolo e usalo in un gioco nuovo o esistente.",
    search: "Cerca temi",
    all: "Tutti i design",
    included: "Temi inclusi",
    installed: "Temi installati",
    empty: "Nessun tema trovato",
    emptyHint: "Prova un’altra ricerca o un altro filtro.",
    useTheme: "Usa questo tema",
    useTitle: "Usa {{name}}",
    chooseGame: "Scegli un gioco",
    chooseGameHint:
      "Domande, contenuti multimediali e design dei round vengono conservati. Controlla la modifica nell’editor prima di salvare.",
    createGame: "Crea un nuovo gioco",
    applied: "Tema applicato. Salva il gioco per mantenere la modifica.",
    selectionUnavailable:
      "Questa versione del tema non è più disponibile. Scegli un design disponibile qui sotto.",
    pendingDescription: "Applica {{name}} a questo gioco e salva la modifica.",
    sampleQuestion: "Come apparirà la tua domanda?",
    previewHint: "Esplora il design nelle varie parti dello spettacolo.",
  },
  ja: {
    description:
      "デザインを選び、ショーをプレビューして、新しいゲームや既存のゲームに使用できます。",
    search: "テーマを検索",
    all: "すべてのデザイン",
    included: "標準テーマ",
    installed: "インストール済みテーマ",
    empty: "テーマが見つかりません",
    emptyHint: "別のキーワードやフィルターをお試しください。",
    useTheme: "このテーマを使用",
    useTitle: "{{name}}を使用",
    chooseGame: "ゲームを選択",
    chooseGameHint:
      "質問、メディア、ラウンドごとのデザインは保持されます。保存する前にエディターで変更を確認してください。",
    createGame: "新しいゲームを作成",
    applied:
      "テーマを適用しました。変更を保持するにはゲームを保存してください。",
    selectionUnavailable:
      "このテーマのバージョンは利用できなくなりました。以下から利用可能なデザインを選んでください。",
    pendingDescription: "このゲームに{{name}}を適用し、変更を保存します。",
    sampleQuestion: "質問はどのように表示されますか？",
    previewHint: "ショー全体のデザインを確認できます。",
  },
  tr: {
    description:
      "Bir tasarım seçin, gösteriyi önizleyin ve yeni ya da mevcut bir oyunda kullanın.",
    search: "Tema ara",
    all: "Tüm tasarımlar",
    included: "Dahil edilen temalar",
    installed: "Yüklü temalar",
    empty: "Tema bulunamadı",
    emptyHint: "Başka bir arama veya filtre deneyin.",
    useTheme: "Bu temayı kullan",
    useTitle: "{{name}} kullan",
    chooseGame: "Oyun seç",
    chooseGameHint:
      "Sorularınız, medyanız ve tur tasarımlarınız korunur. Kaydetmeden önce değişikliği düzenleyicide kontrol edin.",
    createGame: "Yeni oyun oluştur",
    applied: "Tema uygulandı. Değişikliği korumak için oyunu kaydedin.",
    selectionUnavailable:
      "Bu tema sürümü artık kullanılamıyor. Aşağıdan kullanılabilir bir tasarım seçin.",
    pendingDescription:
      "Bu oyuna {{name}} temasını uygulayın ve değişikliği kaydedin.",
    sampleQuestion: "Sorunuz nasıl görünecek?",
    previewHint: "Gösterinin tüm bölümlerindeki tasarımı keşfedin.",
  },
  vi: {
    description:
      "Chọn thiết kế, xem trước chương trình rồi sử dụng cho trò chơi mới hoặc có sẵn.",
    search: "Tìm chủ đề",
    all: "Tất cả thiết kế",
    included: "Chủ đề có sẵn",
    installed: "Chủ đề đã cài",
    empty: "Không tìm thấy chủ đề",
    emptyHint: "Thử từ khóa hoặc bộ lọc khác.",
    useTheme: "Dùng chủ đề này",
    useTitle: "Dùng {{name}}",
    chooseGame: "Chọn trò chơi",
    chooseGameHint:
      "Câu hỏi, nội dung đa phương tiện và thiết kế từng vòng được giữ lại. Kiểm tra thay đổi trong trình chỉnh sửa trước khi lưu.",
    createGame: "Tạo trò chơi mới",
    applied: "Đã áp dụng chủ đề. Hãy lưu trò chơi để giữ thay đổi.",
    selectionUnavailable:
      "Phiên bản chủ đề này không còn khả dụng. Hãy chọn thiết kế có sẵn bên dưới.",
    pendingDescription: "Áp dụng {{name}} cho trò chơi này rồi lưu thay đổi.",
    sampleQuestion: "Câu hỏi của bạn sẽ trông như thế nào?",
    previewHint: "Khám phá thiết kế xuyên suốt chương trình.",
  },
}

const controls = {
  en: {
    opening: "Opening",
    question: "Question",
    results: "Answer results",
    interlude: "Interlude",
    leaderboard: "Leaderboard",
    winner: "Winner",
    closing: "Closing",
    play: "Play",
    pause: "Pause",
    applyFailed: "The theme could not be applied. Please try again.",
  },
  he: {
    opening: "פתיחה",
    question: "שאלה",
    results: "תוצאות התשובות",
    interlude: "מעבר",
    leaderboard: "טבלת דירוג",
    winner: "מנצח",
    closing: "סיום",
    play: "הפעלה",
    pause: "השהיה",
    applyFailed: "לא ניתן היה להחיל את העיצוב. נסו שוב.",
  },
  fr: {
    opening: "Ouverture",
    question: "Question",
    results: "Résultats des réponses",
    interlude: "Intermède",
    leaderboard: "Classement",
    winner: "Gagnant",
    closing: "Clôture",
    play: "Lire",
    pause: "Pause",
    applyFailed: "Le thème n’a pas pu être appliqué. Veuillez réessayer.",
  },
  de: {
    opening: "Eröffnung",
    question: "Frage",
    results: "Antwortergebnisse",
    interlude: "Zwischenspiel",
    leaderboard: "Rangliste",
    winner: "Sieger",
    closing: "Abschluss",
    play: "Abspielen",
    pause: "Pause",
    applyFailed:
      "Das Design konnte nicht angewendet werden. Bitte erneut versuchen.",
  },
  es: {
    opening: "Apertura",
    question: "Pregunta",
    results: "Resultados de respuestas",
    interlude: "Intermedio",
    leaderboard: "Clasificación",
    winner: "Ganador",
    closing: "Cierre",
    play: "Reproducir",
    pause: "Pausa",
    applyFailed: "No se pudo aplicar el tema. Inténtalo de nuevo.",
  },
  it: {
    opening: "Apertura",
    question: "Domanda",
    results: "Risultati delle risposte",
    interlude: "Intermezzo",
    leaderboard: "Classifica",
    winner: "Vincitore",
    closing: "Chiusura",
    play: "Riproduci",
    pause: "Pausa",
    applyFailed: "Impossibile applicare il tema. Riprova.",
  },
  ja: {
    opening: "オープニング",
    question: "問題",
    results: "回答結果",
    interlude: "幕間",
    leaderboard: "ランキング",
    winner: "優勝者",
    closing: "エンディング",
    play: "再生",
    pause: "一時停止",
    applyFailed: "テーマを適用できませんでした。もう一度お試しください。",
  },
  tr: {
    opening: "Açılış",
    question: "Soru",
    results: "Yanıt sonuçları",
    interlude: "Ara",
    leaderboard: "Sıralama",
    winner: "Kazanan",
    closing: "Kapanış",
    play: "Oynat",
    pause: "Duraklat",
    applyFailed: "Tema uygulanamadı. Lütfen yeniden deneyin.",
  },
  vi: {
    opening: "Mở đầu",
    question: "Câu hỏi",
    results: "Kết quả trả lời",
    interlude: "Chuyển cảnh",
    leaderboard: "Bảng xếp hạng",
    winner: "Người thắng",
    closing: "Kết thúc",
    play: "Phát",
    pause: "Tạm dừng",
    applyFailed: "Không thể áp dụng chủ đề. Vui lòng thử lại.",
  },
} as const

type ControlKey = keyof typeof controls.en
const controlsByLocale: Partial<Record<string, Record<ControlKey, string>>> =
  controls

export function themeCatalogText(
  language: string,
  key: keyof typeof en | ControlKey,
  values: Record<string, string> = {},
): string {
  const [locale] = language.split("-")
  const messages = {
    ...(translations[locale] ?? en),
    ...(controlsByLocale[locale] ?? controls.en),
  }

  return Object.entries(values).reduce(
    (text, [name, value]) => text.replaceAll(`{{${name}}}`, () => value),
    messages[key],
  )
}
