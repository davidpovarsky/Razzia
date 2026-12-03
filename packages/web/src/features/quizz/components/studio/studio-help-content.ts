import type { TimelineItemKind } from "@razzia/extensions/core"

export const HELP_TOPIC_IDS = [
  "title",
  "timeline",
  "add",
  "canvas",
  "question",
  "answers",
  "timer",
  "media",
  "appearance",
  "layers",
  "design",
  "audio",
  "settings",
  "participants",
  "save",
  "preview",
  "launch",
  "history",
] as const

export type StudioHelpTopicId = (typeof HELP_TOPIC_IDS)[number]

type TopicCopy = Record<StudioHelpTopicId, readonly [string, string]>
type ScreenCopy = Record<TimelineItemKind, string>

export interface StudioHelpCopy {
  help: string
  start: string
  inspect: string
  inspectHint: string
  topics: string
  screenTypes: string
  next: string
  back: string
  close: string
  done: string
  restart: string
  pickAnother: string
  unavailable: string
  progress: (current: number, total: number) => string
  topic: TopicCopy
  screens: ScreenCopy
}

const en: StudioHelpCopy = {
  help: "Editor help",
  start: "Take a tour",
  inspect: "Explain a control",
  inspectHint:
    "Choose a control to see what it does. You can also use Tab, then Enter.",
  topics: "Help topics",
  screenTypes: "Screen types",
  next: "Next",
  back: "Back",
  close: "Close help",
  done: "Finish",
  restart: "Restart tour",
  pickAnother: "Choose another control",
  unavailable:
    "This control is not visible here. Select a relevant screen, or open its panel, then return to this topic.",
  progress: (n, total) => `${n} of ${total}`,
  topic: {
    title: [
      "Game title",
      "Give your game a recognisable name. Save records the title together with your questions, screens and settings.",
    ],
    timeline: [
      "Your screen sequence",
      "Select a card to edit it. Drag cards to change their order; with the keyboard, focus a card, press Space, use the arrow keys, then Space again. Each card also has duplicate and delete actions.",
    ],
    add: [
      "Add a screen",
      "Choose a screen type, then press + to add it. The type chooser alone does not add a screen. Press + again to add another of the same type.",
    ],
    canvas: [
      "Live stage",
      "This is your selected screen in its theme. Click a title, answer, timer or image to reveal its editing controls. Double-click editable text to change it on the stage.",
    ],
    question: [
      "Screen content",
      "Edit the selected question or scene here. The fields follow its screen type. Changing the type may require confirmation when existing content would be replaced.",
    ],
    answers: [
      "Answers",
      "Add 2–5 answer options. Mark the correct answer for a quiz; a poll has no correct answer. Each answer can show text, an image or both. The × removes that answer.",
    ],
    timer: [
      "Timing",
      "For a question, set how long players have to answer, or switch off the time limit. Scenes have their own duration and advance settings; these control when the show continues.",
    ],
    media: [
      "Images, video and audio",
      "Open the media section to select or upload media for this screen. Answer images are selected in each answer card. Add descriptive alternative text for image answers.",
    ],
    appearance: [
      "Element appearance",
      "Select an element on the stage, then adjust its available design properties. Check the scope before applying a style to several screens. Reset restores the theme's values.",
    ],
    layers: [
      "Screen elements",
      "Use this list to select a title, answer, timer or other available element without finding it on the stage. The matching editor opens for the selected element.",
    ],
    design: [
      "Game design",
      "Choose a theme to change how the game looks. Your authored content stays with the game. Use the theme's available controls for supported visual changes.",
    ],
    audio: [
      "Sound",
      "Choose a built-in or saved sound pack in Settings. It supplies default music and effects for the whole game. Individual screen settings can override these defaults. Press a sound's play button to listen to a preview.",
    ],
    settings: [
      "Game settings",
      "Set shared defaults, scoring and result behaviour here. Screen-specific settings remain in the selected screen's editor. Save after changing the game settings.",
    ],
    participants: [
      "Participants",
      "Manage registered players, their phone details and teams. Review how participants may join before preparing the live show.",
    ],
    save: [
      "Save",
      "Save stores your current changes. Check the saved status before leaving the editor. If saving reports an error or a conflict, resolve it before closing the game.",
    ],
    preview: [
      "Play a preview",
      "Play lets you rehearse the game and its screen sequence. Return to editing when finished. Preview does not start a live room for participants.",
    ],
    launch: [
      "Prepare a live show",
      "Save your game, then open Launch to review readiness and prepare a live show. The tour only explains this control; it does not start a room.",
    ],
    history: [
      "Undo and redo",
      "Open More to undo or redo recent edits. You can also use Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z while editing. These shortcuts do not change content during help.",
    ],
  },
  screens: {
    quiz: "A question with correct answers and scoring.",
    survey: "A poll for opinions or preferences, with no correct answer.",
    opening: "An authored introduction to your game or a new section.",
    closing: "A final message or closing media for your show.",
    media: "A screen focused on an image, video or audio clip.",
    animation:
      "A visual interlude using an animation preset or supported animation asset.",
    transition: "A short title or message between sections.",
    countdown: "A countdown before the next part of the show.",
    leaderboard: "A ranking of players by their scores.",
    interimResults: "An intermediate results screen within the show.",
    answerRecap:
      "A recap of answers from earlier questions, using the selected recap mode.",
  },
}

const he: StudioHelpCopy = {
  help: "הדרכה לעורך",
  start: "סיור מודרך",
  inspect: "הסבר על רכיב",
  inspectHint:
    "בחרו רכיב כדי להבין מה הוא עושה. אפשר גם לעבור עם Tab וללחוץ Enter.",
  topics: "נושאי עזרה",
  screenTypes: "סוגי מסכים",
  next: "הבא",
  back: "הקודם",
  close: "סגירת ההדרכה",
  done: "סיום",
  restart: "התחלת הסיור מחדש",
  pickAnother: "בחירת רכיב נוסף",
  unavailable:
    "הרכיב אינו מוצג כאן. בחרו מסך מתאים או פתחו את החלונית שלו, ואז חזרו לנושא הזה.",
  progress: (n, total) => `${n} מתוך ${total}`,
  topic: {
    title: [
      "שם המשחק",
      "תנו למשחק שם שקל לזהות. השמירה שומרת את השם יחד עם השאלות, המסכים וההגדרות.",
    ],
    timeline: [
      "סדר המסכים",
      "בחרו כרטיס כדי לערוך אותו. גררו כרטיסים לשינוי הסדר. במקלדת: מקדו כרטיס, לחצו רווח, הזיזו בחצים ולחצו שוב רווח. לכל כרטיס יש גם פעולות שכפול ומחיקה.",
    ],
    add: [
      "הוספת מסך",
      "בחרו סוג מסך ואז לחצו על + להוספה. בחירת הסוג לבדה אינה מוסיפה מסך. לחיצה נוספת על + מוסיפה עוד מסך מאותו סוג.",
    ],
    canvas: [
      "הבמה החיה",
      "כאן מופיע המסך הנבחר בעיצוב של ערכת הנושא. לחצו על כותרת, תשובה, טיימר או תמונה כדי להגיע לשדות העריכה שלו. לחיצה כפולה על טקסט הניתן לעריכה מאפשרת לערוך אותו על הבמה.",
    ],
    question: [
      "תוכן המסך",
      "כאן עורכים את השאלה או הסצנה שנבחרה. השדות משתנים לפי סוג המסך. החלפת סוג עשויה לדרוש אישור אם היא מחליפה תוכן קיים.",
    ],
    answers: [
      "תשובות",
      "הוסיפו 2–5 תשובות. בחידון מסמנים תשובה נכונה; בסקר אין תשובה נכונה. כל תשובה יכולה להציג טקסט, תמונה או את שניהם. × מוחק את התשובה שלצידו.",
    ],
    timer: [
      "תזמון",
      "בשאלה קובעים כמה זמן יינתן למענה, או מבטלים את הגבלת הזמן. לסצנות יש משך ומצב מעבר משלהן, הקובעים מתי המופע ממשיך.",
    ],
    media: [
      "תמונות, וידאו ואודיו",
      "פתחו את אזור המדיה כדי לבחור או להעלות מדיה למסך. תמונות לתשובות בוחרים בכרטיס התשובה עצמו. בתשובת תמונה הוסיפו גם תיאור חלופי ברור.",
    ],
    appearance: [
      "עיצוב רכיב",
      "בחרו רכיב על הבמה כדי לשנות את מאפייני העיצוב הזמינים שלו. בדקו את היקף השינוי לפני החלה על כמה מסכים. איפוס מחזיר את ערכי ערכת הנושא.",
    ],
    layers: [
      "רכיבי המסך",
      "הרשימה מאפשרת לבחור כותרת, תשובה, טיימר או רכיב זמין אחר גם בלי למצוא אותו על הבמה. אזור העריכה המתאים נפתח עבור הרכיב שנבחר.",
    ],
    design: [
      "עיצוב המשחק",
      "בחרו ערכת נושא לשינוי מראה המשחק. התוכן שיצרתם נשאר במשחק. אפשר להשתמש בפקדים הזמינים של הערכה להתאמות שהיא תומכת בהן.",
    ],
    audio: [
      "סאונד",
      "בחרו חבילת צלילים מובנית או שמורה בלשונית ההגדרות. היא קובעת מוזיקה ואפקטים כברירת מחדל לכל המשחק. הגדרות של מסך מסוים יכולות להחליף את ברירות המחדל. להאזנה לדוגמה, לחצו על כפתור ההשמעה של הצליל.",
    ],
    settings: [
      "הגדרות המשחק",
      "כאן מגדירים ברירות מחדל משותפות, ניקוד והתנהגות תוצאות. הגדרות למסך מסוים נמצאות בעורך של אותו מסך. שמרו לאחר שינוי ההגדרות.",
    ],
    participants: [
      "משתתפים",
      "נהלו את רשימת המשתתפים הרשומים, פרטי הטלפון והקבוצות. בדקו את אופן ההצטרפות לפני הכנת המופע החי.",
    ],
    save: [
      "שמירה",
      "שמירה מעדכנת את המשחק בשינויים שביצעתם. בדקו שמופיע מצב שמור לפני היציאה. אם מופיעים שגיאה או קונפליקט, פתרו אותם לפני סגירת המשחק.",
    ],
    preview: [
      "ניגון תצוגה מקדימה",
      "כפתור הניגון מאפשר לבדוק את המשחק ואת רצף המסכים. בסיום חוזרים לעריכה. התצוגה המקדימה אינה פותחת חדר חי למשתתפים.",
    ],
    launch: [
      "הכנת מופע חי",
      "שמרו את המשחק ואז פתחו את הפעלה כדי לבדוק מוכנות ולהכין מופע חי. ההדרכה רק מסבירה את הכפתור ואינה פותחת חדר.",
    ],
    history: [
      "ביטול וביצוע מחדש",
      "בתפריט עוד אפשר לבטל או לבצע מחדש עריכות אחרונות. בעריכה אפשר גם להשתמש ב־Ctrl/Cmd+Z וב־Ctrl/Cmd+Shift+Z. במהלך ההדרכה קיצורים אלו אינם משנים תוכן.",
    ],
  },
  screens: {
    quiz: "שאלה עם תשובות נכונות וניקוד.",
    survey: "סקר דעות או העדפות, ללא תשובה נכונה.",
    opening: "פתיחה שערכתם למשחק או לחלק חדש במופע.",
    closing: "הודעת סיום או מדיה לסיום המופע.",
    media: "מסך שמציג תמונה, סרטון או קטע אודיו.",
    animation: "קטע חזותי עם אפקט אנימציה או קובץ אנימציה נתמך.",
    transition: "כותרת או הודעה קצרה בין חלקים.",
    countdown: "ספירה לאחור לקראת החלק הבא במופע.",
    leaderboard: "דירוג המשתתפים לפי הניקוד שלהם.",
    interimResults: "מסך תוצאות ביניים במהלך המופע.",
    answerRecap: "סיכום תשובות משאלות קודמות, לפי מצב הסיכום שנבחר.",
  },
}

// Kept together with the guide so every shipped locale has the same topics.
const translated: Partial<Record<string, Omit<StudioHelpCopy, "progress">>> = {
  fr: {
    help: "Aide de l’éditeur",
    start: "Visite guidée",
    inspect: "Expliquer une commande",
    inspectHint:
      "Choisissez une commande pour comprendre son rôle. Vous pouvez utiliser Tab puis Entrée.",
    topics: "Rubriques d’aide",
    screenTypes: "Types d’écran",
    next: "Suivant",
    back: "Précédent",
    close: "Fermer l’aide",
    done: "Terminer",
    restart: "Recommencer la visite",
    pickAnother: "Choisir une autre commande",
    unavailable:
      "Cette commande n’est pas visible ici. Sélectionnez un écran adapté ou ouvrez son panneau, puis revenez à cette rubrique.",
    topic: {
      title: [
        "Titre du jeu",
        "Donnez un nom reconnaissable au jeu. Enregistrer conserve le titre avec les questions, les écrans et les réglages.",
      ],
      timeline: [
        "Ordre des écrans",
        "Sélectionnez une carte pour la modifier. Faites-la glisser pour changer l’ordre. Au clavier : Espace, flèches, puis Espace. Chaque carte permet aussi la duplication et la suppression.",
      ],
      add: [
        "Ajouter un écran",
        "Choisissez un type puis appuyez sur +. Choisir le type seul n’ajoute rien. Appuyez de nouveau sur + pour ajouter le même type.",
      ],
      canvas: [
        "Scène en direct",
        "L’écran sélectionné apparaît avec son thème. Cliquez sur un titre, une réponse, un minuteur ou une image pour ouvrir ses réglages. Double-cliquez sur un texte modifiable pour l’éditer.",
      ],
      question: [
        "Contenu de l’écran",
        "Modifiez la question ou la scène sélectionnée. Les champs dépendent du type. Un changement qui remplace du contenu peut demander confirmation.",
      ],
      answers: [
        "Réponses",
        "Ajoutez 2 à 5 réponses. Indiquez la bonne réponse pour un quiz ; un sondage n’en a pas. Chaque réponse peut afficher texte, image ou les deux. × supprime cette réponse.",
      ],
      timer: [
        "Durée",
        "Réglez le temps de réponse ou désactivez la limite. Les scènes ont leur propre durée et leur mode de passage à la suite.",
      ],
      media: [
        "Images, vidéo et audio",
        "Ouvrez les médias pour choisir ou importer un fichier. Les images des réponses se règlent dans chaque réponse. Ajoutez un texte alternatif descriptif.",
      ],
      appearance: [
        "Apparence d’un élément",
        "Sélectionnez un élément pour modifier ses propriétés disponibles. Vérifiez la portée avant d’appliquer à plusieurs écrans. Réinitialiser rétablit les valeurs du thème.",
      ],
      layers: [
        "Éléments de l’écran",
        "Sélectionnez ici un titre, une réponse, un minuteur ou un autre élément disponible. Son panneau d’édition s’ouvre.",
      ],
      design: [
        "Design du jeu",
        "Choisissez un thème pour changer l’apparence. Le contenu du jeu est conservé. Les commandes du thème permettent les ajustements pris en charge.",
      ],
      audio: [
        "Son",
        "Choisissez un pack sonore intégré ou enregistré dans les réglages. Il définit la musique et les effets par défaut pour tout le jeu. Les réglages de chaque écran peuvent remplacer ces valeurs. Appuyez sur le bouton de lecture d’un son pour écouter un extrait.",
      ],
      settings: [
        "Réglages du jeu",
        "Définissez les valeurs communes, les scores et les résultats. Les réglages d’un écran restent dans son éditeur. Enregistrez vos modifications.",
      ],
      participants: [
        "Participants",
        "Gérez les joueurs inscrits, leurs téléphones et les équipes. Vérifiez les modes de participation avant de préparer la session.",
      ],
      save: [
        "Enregistrer",
        "Enregistrez vos modifications et vérifiez l’état avant de quitter. Résolvez les erreurs ou conflits de sauvegarde avant de fermer le jeu.",
      ],
      preview: [
        "Lire un aperçu",
        "Répétez le jeu et l’ordre des écrans, puis revenez à l’édition. L’aperçu ne crée pas de salle pour les participants.",
      ],
      launch: [
        "Préparer la session",
        "Enregistrez puis ouvrez Lancer pour vérifier les préparatifs. Cette visite explique la commande sans ouvrir de salle.",
      ],
      history: [
        "Annuler et rétablir",
        "Le menu Plus permet d’annuler ou rétablir. En édition : Ctrl/Cmd+Z et Ctrl/Cmd+Maj+Z. L’aide bloque ces modifications.",
      ],
    },
    screens: {
      quiz: "Question avec bonnes réponses et points.",
      survey: "Sondage d’opinion, sans bonne réponse.",
      opening: "Introduction créée pour le jeu ou une nouvelle partie.",
      closing: "Message ou média de fin.",
      media: "Écran consacré à une image, une vidéo ou un son.",
      animation:
        "Interlude avec animation prédéfinie ou fichier pris en charge.",
      transition: "Titre ou message court entre deux parties.",
      countdown: "Compte à rebours avant la suite.",
      leaderboard: "Classement des joueurs par score.",
      interimResults: "Résultats intermédiaires pendant le spectacle.",
      answerRecap:
        "Récapitulatif des réponses précédentes selon le mode choisi.",
    },
  },
  de: {
    help: "Editor-Hilfe",
    start: "Geführter Rundgang",
    inspect: "Bedienelement erklären",
    inspectHint:
      "Wählen Sie ein Bedienelement für eine Erklärung. Auch Tab und anschließend Enter sind möglich.",
    topics: "Hilfethemen",
    screenTypes: "Bildschirmtypen",
    next: "Weiter",
    back: "Zurück",
    close: "Hilfe schließen",
    done: "Fertig",
    restart: "Rundgang neu starten",
    pickAnother: "Anderes Element wählen",
    unavailable:
      "Dieses Element ist hier nicht sichtbar. Wählen Sie einen passenden Bildschirm oder öffnen Sie sein Bedienfeld und kehren Sie zurück.",
    topic: {
      title: [
        "Spieltitel",
        "Geben Sie dem Spiel einen erkennbaren Namen. Speichern sichert Titel, Fragen, Bildschirme und Einstellungen.",
      ],
      timeline: [
        "Bildschirmreihenfolge",
        "Wählen Sie eine Karte zum Bearbeiten. Ziehen ändert die Reihenfolge. Mit Tastatur: Leertaste, Pfeiltasten, erneut Leertaste. Karten lassen sich auch duplizieren und löschen.",
      ],
      add: [
        "Bildschirm hinzufügen",
        "Wählen Sie einen Typ und drücken Sie +. Die Typauswahl allein fügt nichts hinzu. Ein weiteres + fügt denselben Typ erneut hinzu.",
      ],
      canvas: [
        "Live-Bühne",
        "Hier erscheint der gewählte Bildschirm im Thema. Klicken Sie Titel, Antwort, Timer oder Bild für die Bearbeitung an. Bearbeitbaren Text ändern Sie per Doppelklick.",
      ],
      question: [
        "Bildschirminhalt",
        "Bearbeiten Sie die gewählte Frage oder Szene. Die Felder hängen vom Typ ab. Ein Typwechsel mit Inhaltsersetzung kann eine Bestätigung erfordern.",
      ],
      answers: [
        "Antworten",
        "Fügen Sie 2–5 Antworten hinzu. Beim Quiz markieren Sie richtige Antworten; Umfragen haben keine. Antworten können Text, Bild oder beides zeigen. × löscht die jeweilige Antwort.",
      ],
      timer: [
        "Zeit",
        "Legen Sie die Antwortzeit fest oder deaktivieren Sie das Zeitlimit. Szenen haben eine eigene Dauer und eigene Übergangseinstellungen.",
      ],
      media: [
        "Bilder, Video und Audio",
        "Wählen oder laden Sie Medien im Medienbereich. Antwortbilder wählen Sie in der Antwortkarte. Ergänzen Sie einen beschreibenden Alternativtext.",
      ],
      appearance: [
        "Elementgestaltung",
        "Wählen Sie ein Bühnenelement für verfügbare Gestaltungsoptionen. Prüfen Sie den Geltungsbereich vor Änderungen an mehreren Bildschirmen. Zurücksetzen stellt Themenwerte wieder her.",
      ],
      layers: [
        "Bildschirmelemente",
        "Wählen Sie hier Titel, Antwort, Timer oder andere verfügbare Elemente. Der passende Bearbeitungsbereich wird geöffnet.",
      ],
      design: [
        "Spielgestaltung",
        "Ein Thema ändert das Aussehen; Ihre Inhalte bleiben erhalten. Die Themenregler bieten unterstützte Anpassungen.",
      ],
      audio: [
        "Ton",
        "Wählen Sie in den Einstellungen ein integriertes oder gespeichertes Soundpaket. Es legt Musik und Effekte für das gesamte Spiel fest. Einzelne Bildschirme können diese Standardwerte überschreiben. Drücken Sie die Wiedergabetaste eines Sounds, um ihn anzuhören.",
      ],
      settings: [
        "Spieleinstellungen",
        "Legen Sie gemeinsame Standards, Punkte und Ergebnisverhalten fest. Bildschirmbezogene Einstellungen bleiben im jeweiligen Editor. Speichern Sie anschließend.",
      ],
      participants: [
        "Teilnehmende",
        "Verwalten Sie registrierte Spieler, Telefonnummern und Teams. Prüfen Sie die Teilnahmewege vor dem Start.",
      ],
      save: [
        "Speichern",
        "Speichern Sie Änderungen und prüfen Sie den Status vor dem Verlassen. Beheben Sie Speicherfehler oder Konflikte vor dem Schließen.",
      ],
      preview: [
        "Vorschau abspielen",
        "Proben Sie das Spiel samt Reihenfolge und kehren Sie zur Bearbeitung zurück. Die Vorschau startet keinen Live-Raum.",
      ],
      launch: [
        "Live-Show vorbereiten",
        "Speichern Sie und öffnen Sie Starten, um die Bereitschaft zu prüfen. Der Rundgang erklärt nur und öffnet keinen Raum.",
      ],
      history: [
        "Rückgängig und wiederholen",
        "Im Menü Mehr können Sie Bearbeitungen rückgängig machen und wiederholen. Tastatur: Strg/Cmd+Z und Strg/Cmd+Umschalt+Z. Während der Hilfe werden Änderungen blockiert.",
      ],
    },
    screens: {
      quiz: "Frage mit richtigen Antworten und Punkten.",
      survey: "Meinungsumfrage ohne richtige Antwort.",
      opening: "Eigene Einführung in das Spiel oder einen Abschnitt.",
      closing: "Abschlussnachricht oder abschließende Medien.",
      media: "Bildschirm für ein Bild, Video oder einen Audioclip.",
      animation: "Visuelles Zwischenspiel mit unterstützter Animation.",
      transition: "Kurzer Titel oder Hinweis zwischen Abschnitten.",
      countdown: "Countdown vor dem nächsten Teil.",
      leaderboard: "Rangliste nach Punkten.",
      interimResults: "Zwischenergebnisse während der Show.",
      answerRecap: "Rückblick auf frühere Antworten im gewählten Modus.",
    },
  },
  es: {
    help: "Ayuda del editor",
    start: "Visita guiada",
    inspect: "Explicar un control",
    inspectHint:
      "Elige un control para saber qué hace. También puedes usar Tab y después Intro.",
    topics: "Temas de ayuda",
    screenTypes: "Tipos de pantalla",
    next: "Siguiente",
    back: "Anterior",
    close: "Cerrar ayuda",
    done: "Terminar",
    restart: "Reiniciar visita",
    pickAnother: "Elegir otro control",
    unavailable:
      "Este control no está visible. Selecciona una pantalla adecuada o abre su panel y vuelve a este tema.",
    topic: {
      title: [
        "Título del juego",
        "Pon un nombre reconocible al juego. Guardar conserva el título junto con preguntas, pantallas y ajustes.",
      ],
      timeline: [
        "Orden de pantallas",
        "Selecciona una tarjeta para editarla. Arrástrala para cambiar el orden. Con teclado: Espacio, flechas y de nuevo Espacio. También puedes duplicarla o eliminarla.",
      ],
      add: [
        "Añadir pantalla",
        "Elige un tipo y pulsa +. Elegir el tipo no añade una pantalla. Pulsa + otra vez para añadir otra del mismo tipo.",
      ],
      canvas: [
        "Escenario en vivo",
        "La pantalla seleccionada usa su tema. Pulsa un título, respuesta, temporizador o imagen para abrir sus controles. Haz doble clic en texto editable para cambiarlo.",
      ],
      question: [
        "Contenido de pantalla",
        "Edita la pregunta o escena seleccionada. Los campos dependen del tipo. Cambiar de tipo puede pedir confirmación si sustituye contenido.",
      ],
      answers: [
        "Respuestas",
        "Añade entre 2 y 5 respuestas. Marca la correcta en un cuestionario; una encuesta no tiene respuesta correcta. Usa texto, imagen o ambos. × elimina esa respuesta.",
      ],
      timer: [
        "Tiempo",
        "Configura el tiempo de respuesta o desactiva el límite. Las escenas tienen sus propios ajustes de duración y avance.",
      ],
      media: [
        "Imágenes, vídeo y audio",
        "Elige o sube archivos en la sección multimedia. Las imágenes de respuestas se eligen en cada tarjeta. Añade texto alternativo descriptivo.",
      ],
      appearance: [
        "Diseño del elemento",
        "Selecciona un elemento para ajustar sus propiedades disponibles. Comprueba el alcance antes de aplicar a varias pantallas. Restablecer recupera los valores del tema.",
      ],
      layers: [
        "Elementos de pantalla",
        "Selecciona un título, respuesta, temporizador u otro elemento disponible desde esta lista. Se abre su editor correspondiente.",
      ],
      design: [
        "Diseño del juego",
        "Elige un tema para cambiar el aspecto. El contenido se conserva. Usa los controles del tema para los ajustes admitidos.",
      ],
      audio: [
        "Sonido",
        "Elige un paquete de sonido integrado o guardado en Ajustes. Define la música y los efectos predeterminados de todo el juego. Los ajustes de cada pantalla pueden reemplazar estos valores. Pulsa el botón de reproducción de un sonido para escucharlo.",
      ],
      settings: [
        "Ajustes del juego",
        "Configura valores comunes, puntuación y resultados. Los ajustes de cada pantalla están en su editor. Guarda los cambios.",
      ],
      participants: [
        "Participantes",
        "Gestiona jugadores registrados, teléfonos y equipos. Revisa cómo pueden unirse antes de preparar la sesión.",
      ],
      save: [
        "Guardar",
        "Guarda los cambios y comprueba el estado antes de salir. Resuelve errores o conflictos de guardado antes de cerrar el juego.",
      ],
      preview: [
        "Reproducir vista previa",
        "Ensaya el juego y su secuencia; después vuelve a editar. La vista previa no abre una sala en vivo.",
      ],
      launch: [
        "Preparar sesión en vivo",
        "Guarda el juego y abre Iniciar para revisar su preparación. La visita solo explica el control, sin abrir salas.",
      ],
      history: [
        "Deshacer y rehacer",
        "Usa el menú Más para deshacer o rehacer. Atajos: Ctrl/Cmd+Z y Ctrl/Cmd+Mayús+Z. La ayuda bloquea estos cambios.",
      ],
    },
    screens: {
      quiz: "Pregunta con respuestas correctas y puntos.",
      survey: "Encuesta de opinión sin respuesta correcta.",
      opening: "Introducción creada para el juego o una sección.",
      closing: "Mensaje o contenido multimedia de cierre.",
      media: "Pantalla centrada en imagen, vídeo o audio.",
      animation: "Intermedio visual con una animación compatible.",
      transition: "Título o mensaje breve entre secciones.",
      countdown: "Cuenta atrás antes de la siguiente parte.",
      leaderboard: "Clasificación por puntuaciones.",
      interimResults: "Resultados intermedios durante la sesión.",
      answerRecap: "Resumen de respuestas anteriores según el modo elegido.",
    },
  },
  it: {
    help: "Aiuto dell’editor",
    start: "Tour guidato",
    inspect: "Spiega un controllo",
    inspectHint:
      "Scegli un controllo per sapere cosa fa. Puoi anche usare Tab e poi Invio.",
    topics: "Argomenti di aiuto",
    screenTypes: "Tipi di schermata",
    next: "Avanti",
    back: "Indietro",
    close: "Chiudi aiuto",
    done: "Fine",
    restart: "Ricomincia il tour",
    pickAnother: "Scegli un altro controllo",
    unavailable:
      "Il controllo non è visibile qui. Seleziona una schermata adatta o apri il suo pannello, poi torna a questo argomento.",
    topic: {
      title: [
        "Titolo del gioco",
        "Dai al gioco un nome riconoscibile. Salva conserva titolo, domande, schermate e impostazioni.",
      ],
      timeline: [
        "Ordine delle schermate",
        "Seleziona una scheda per modificarla. Trascinala per cambiare ordine. Con tastiera: Spazio, frecce, poi Spazio. Ogni scheda può essere duplicata o eliminata.",
      ],
      add: [
        "Aggiungi schermata",
        "Scegli un tipo e premi +. Scegliere il tipo non aggiunge nulla. Premi ancora + per aggiungere lo stesso tipo.",
      ],
      canvas: [
        "Palco dal vivo",
        "La schermata scelta usa il suo tema. Clicca titolo, risposta, timer o immagine per aprire i controlli. Il doppio clic modifica il testo quando disponibile.",
      ],
      question: [
        "Contenuto della schermata",
        "Modifica la domanda o scena selezionata. I campi dipendono dal tipo. Cambiare tipo può richiedere conferma se sostituisce contenuti.",
      ],
      answers: [
        "Risposte",
        "Aggiungi 2–5 risposte. Nel quiz indica quella corretta; un sondaggio non ne ha. Usa testo, immagini o entrambi. × elimina la risposta corrispondente.",
      ],
      timer: [
        "Tempi",
        "Imposta il tempo di risposta oppure disattiva il limite. Le scene hanno durata e modalità di avanzamento proprie.",
      ],
      media: [
        "Immagini, video e audio",
        "Scegli o carica file nella sezione multimediale. Le immagini delle risposte si scelgono nelle rispettive schede. Aggiungi testo alternativo descrittivo.",
      ],
      appearance: [
        "Aspetto dell’elemento",
        "Seleziona un elemento per regolarne le proprietà disponibili. Controlla l’ambito prima di applicarle a più schermate. Ripristina recupera i valori del tema.",
      ],
      layers: [
        "Elementi della schermata",
        "Scegli qui un titolo, risposta, timer o altro elemento disponibile. Si apre il relativo editor.",
      ],
      design: [
        "Design del gioco",
        "Scegli un tema per cambiare aspetto. I contenuti restano nel gioco. I controlli del tema consentono le modifiche supportate.",
      ],
      audio: [
        "Audio",
        "Scegli un pacchetto audio integrato o salvato nelle impostazioni. Definisce musica ed effetti predefiniti per tutto il gioco. Le impostazioni delle singole schermate possono sostituire questi valori. Premi il pulsante di riproduzione di un suono per ascoltarne un’anteprima.",
      ],
      settings: [
        "Impostazioni del gioco",
        "Imposta valori comuni, punteggi e risultati. Le opzioni delle singole schermate restano nei rispettivi editor. Salva le modifiche.",
      ],
      participants: [
        "Partecipanti",
        "Gestisci giocatori registrati, telefoni e squadre. Controlla come possono partecipare prima di preparare la sessione.",
      ],
      save: [
        "Salva",
        "Salva le modifiche e controlla lo stato prima di uscire. Risolvi errori o conflitti prima di chiudere il gioco.",
      ],
      preview: [
        "Riproduci anteprima",
        "Prova il gioco e la sequenza, poi torna all’editor. L’anteprima non apre una sala dal vivo.",
      ],
      launch: [
        "Prepara lo spettacolo",
        "Salva e apri Avvia per verificare che tutto sia pronto. Il tour spiega il controllo senza aprire una sala.",
      ],
      history: [
        "Annulla e ripeti",
        "Apri Altro per annullare o ripetere. Scorciatoie: Ctrl/Cmd+Z e Ctrl/Cmd+Maiusc+Z. Durante l’aiuto queste modifiche sono bloccate.",
      ],
    },
    screens: {
      quiz: "Domanda con risposte corrette e punti.",
      survey: "Sondaggio senza risposta corretta.",
      opening: "Introduzione creata per il gioco o una sezione.",
      closing: "Messaggio o contenuti finali.",
      media: "Schermata per un’immagine, video o audio.",
      animation: "Intermezzo con un’animazione supportata.",
      transition: "Titolo o breve messaggio tra sezioni.",
      countdown: "Conto alla rovescia prima della parte successiva.",
      leaderboard: "Classifica dei giocatori per punteggio.",
      interimResults: "Risultati intermedi nello spettacolo.",
      answerRecap: "Riepilogo delle risposte precedenti nella modalità scelta.",
    },
  },
  ja: {
    help: "エディターのヘルプ",
    start: "ガイドを開始",
    inspect: "操作の説明を見る",
    inspectHint:
      "説明を見たい操作を選んでください。Tab キーで移動し、Enter で選択することもできます。",
    topics: "ヘルプの項目",
    screenTypes: "画面の種類",
    next: "次へ",
    back: "戻る",
    close: "ヘルプを閉じる",
    done: "終了",
    restart: "最初から見る",
    pickAnother: "別の操作を選ぶ",
    unavailable:
      "この操作は現在表示されていません。対応する画面やパネルを開いてから、この項目に戻ってください。",
    topic: {
      title: [
        "ゲーム名",
        "見分けやすい名前を付けます。保存すると、名前、質問、画面、設定が記録されます。",
      ],
      timeline: [
        "画面の順番",
        "カードを選ぶと編集できます。ドラッグで並べ替えます。キーボードでは Space、矢印、もう一度 Space の順です。カードの複製や削除もできます。",
      ],
      add: [
        "画面を追加",
        "種類を選んで + を押します。種類の選択だけでは追加されません。再び + を押すと同じ種類を追加します。",
      ],
      canvas: [
        "ライブステージ",
        "選んだ画面がテーマ付きで表示されます。タイトル、回答、タイマー、画像を選ぶと編集項目が開きます。編集可能な文字はダブルクリックでも変更できます。",
      ],
      question: [
        "画面の内容",
        "選択した質問やシーンを編集します。項目は画面の種類によって異なります。種類の変更で内容が置き換わる場合は確認が必要です。",
      ],
      answers: [
        "回答",
        "回答を 2～5 個追加します。クイズでは正解を選び、アンケートには正解がありません。文字、画像、両方を表示できます。× はその回答を削除します。",
      ],
      timer: [
        "時間",
        "回答時間を設定するか、制限を解除します。シーンには独自の表示時間と進行設定があります。",
      ],
      media: [
        "画像・動画・音声",
        "メディア欄でファイルを選択またはアップロードします。回答の画像は各回答カードで設定し、説明する代替テキストも追加します。",
      ],
      appearance: [
        "要素のデザイン",
        "ステージの要素を選んで、利用可能なデザインを調整します。複数の画面に適用する前に範囲を確認してください。リセットでテーマの値に戻ります。",
      ],
      layers: [
        "画面の要素",
        "一覧からタイトル、回答、タイマーなどを選ぶと、対応する編集欄が開きます。",
      ],
      design: [
        "ゲームのデザイン",
        "テーマを選ぶと見た目が変わります。作成した内容は保持されます。テーマで対応している設定を調整できます。",
      ],
      audio: [
        "サウンド",
        "設定で内蔵または保存済みのサウンドパックを選びます。ゲーム全体の音楽と効果音の既定値が設定されます。各画面の設定でこれらの既定値を変更できます。試聴するには、その音の再生ボタンを押してください。",
      ],
      settings: [
        "ゲームの設定",
        "共通の既定値、得点、結果表示を設定します。画面ごとの設定は各画面の編集欄にあります。変更後は保存してください。",
      ],
      participants: [
        "参加者",
        "登録した参加者、電話番号、チームを管理します。ライブの準備前に参加方法を確認してください。",
      ],
      save: [
        "保存",
        "変更を保存し、終了前に保存状態を確認します。エラーや競合がある場合は解決してから閉じてください。",
      ],
      preview: [
        "プレビューを再生",
        "ゲームと画面の流れを確認し、終わったら編集に戻ります。プレビューでは参加者用のライブ会場は開きません。",
      ],
      launch: [
        "ライブの準備",
        "保存してから開始画面を開き、準備状況を確認します。このガイドは操作を説明するだけで、会場を開きません。",
      ],
      history: [
        "元に戻す・やり直す",
        "その他のメニューから編集を元に戻せます。編集時のショートカットは Ctrl/Cmd+Z と Ctrl/Cmd+Shift+Z です。ヘルプ中は変更されません。",
      ],
    },
    screens: {
      quiz: "正解と得点がある質問。",
      survey: "正解のない意見や好みのアンケート。",
      opening: "ゲームや新しい章の導入。",
      closing: "終了のメッセージやメディア。",
      media: "画像、動画、音声を中心にした画面。",
      animation: "対応するアニメーションを使う演出。",
      transition: "章の間に入れる短いタイトルやメッセージ。",
      countdown: "次の場面までのカウントダウン。",
      leaderboard: "得点順の参加者ランキング。",
      interimResults: "途中の結果を表示する画面。",
      answerRecap: "選んだモードで以前の回答を振り返る画面。",
    },
  },
  tr: {
    help: "Düzenleyici yardımı",
    start: "Rehberli tur",
    inspect: "Bir denetimi açıkla",
    inspectHint:
      "Ne yaptığını öğrenmek için bir denetim seçin. Tab ve ardından Enter da kullanabilirsiniz.",
    topics: "Yardım konuları",
    screenTypes: "Ekran türleri",
    next: "İleri",
    back: "Geri",
    close: "Yardımı kapat",
    done: "Bitir",
    restart: "Turu yeniden başlat",
    pickAnother: "Başka denetim seç",
    unavailable:
      "Bu denetim burada görünmüyor. Uygun ekranı seçin veya panelini açıp bu konuya dönün.",
    topic: {
      title: [
        "Oyun başlığı",
        "Oyuna tanınabilir bir ad verin. Kaydet; başlığı, soruları, ekranları ve ayarları saklar.",
      ],
      timeline: [
        "Ekran sırası",
        "Düzenlemek için kart seçin. Sıralamak için sürükleyin. Klavyede: Boşluk, oklar, tekrar Boşluk. Kartlar çoğaltılabilir ve silinebilir.",
      ],
      add: [
        "Ekran ekle",
        "Bir tür seçip + düğmesine basın. Tür seçmek tek başına ekran eklemez. Tekrar + aynı türden başka ekran ekler.",
      ],
      canvas: [
        "Canlı sahne",
        "Seçilen ekran kendi temasıyla görünür. Başlık, yanıt, sayaç veya resme tıklayarak düzenleme denetimlerini açın. Düzenlenebilir metni çift tıklayarak değiştirebilirsiniz.",
      ],
      question: [
        "Ekran içeriği",
        "Seçilen soruyu veya sahneyi düzenleyin. Alanlar türe göre değişir. İçeriği değiştiren tür geçişi onay isteyebilir.",
      ],
      answers: [
        "Yanıtlar",
        "2–5 yanıt ekleyin. Testte doğru yanıtı işaretleyin; ankette doğru yanıt yoktur. Metin, resim veya ikisini kullanın. × ilgili yanıtı siler.",
      ],
      timer: [
        "Süre",
        "Yanıtlama süresini ayarlayın veya sınırı kapatın. Sahnelerin kendi süresi ve ilerleme ayarları vardır.",
      ],
      media: [
        "Resim, video ve ses",
        "Medya bölümünde dosya seçin veya yükleyin. Yanıt resimleri ilgili kartta seçilir. Açıklayıcı alternatif metin ekleyin.",
      ],
      appearance: [
        "Öğe görünümü",
        "Kullanılabilir tasarım özellikleri için bir sahne öğesi seçin. Birden çok ekrana uygulamadan önce kapsamı kontrol edin. Sıfırla, tema değerlerini geri getirir.",
      ],
      layers: [
        "Ekran öğeleri",
        "Bu listeden başlık, yanıt, sayaç veya diğer öğeleri seçin. İlgili düzenleyici açılır.",
      ],
      design: [
        "Oyun tasarımı",
        "Görünümü değiştirmek için tema seçin. İçeriğiniz korunur. Temanın desteklediği ayarları kullanabilirsiniz.",
      ],
      audio: [
        "Ses",
        "Ayarlarda yerleşik veya kayıtlı bir ses paketi seçin. Paket, tüm oyun için varsayılan müzik ve efektleri belirler. Her ekranın ayarları bu varsayılanları değiştirebilir. Önizlemeyi dinlemek için sesin oynat düğmesine basın.",
      ],
      settings: [
        "Oyun ayarları",
        "Ortak varsayılanları, puanlamayı ve sonuç davranışını belirleyin. Ekrana özel ayarlar kendi düzenleyicisindedir. Değişiklikleri kaydedin.",
      ],
      participants: [
        "Katılımcılar",
        "Kayıtlı oyuncuları, telefon bilgilerini ve takımları yönetin. Canlı oturumdan önce katılım yollarını kontrol edin.",
      ],
      save: [
        "Kaydet",
        "Değişiklikleri kaydedip çıkmadan önce durumu kontrol edin. Kaydetme hatalarını veya çakışmaları kapatmadan çözün.",
      ],
      preview: [
        "Önizleme oynat",
        "Oyunu ve ekran sırasını prova edip düzenlemeye dönün. Önizleme canlı katılımcı odası açmaz.",
      ],
      launch: [
        "Canlı gösteriyi hazırla",
        "Kaydedip Başlat bölümünden hazırlığı kontrol edin. Tur sadece denetimi açıklar; oda açmaz.",
      ],
      history: [
        "Geri al ve yinele",
        "Daha fazla menüsünden geri alın veya yineleyin. Kısayollar: Ctrl/Cmd+Z ve Ctrl/Cmd+Shift+Z. Yardım sırasında değişiklikler engellenir.",
      ],
    },
    screens: {
      quiz: "Doğru yanıtlı ve puanlı soru.",
      survey: "Doğru yanıtı olmayan görüş anketi.",
      opening: "Oyun veya bölüm için hazırlanmış giriş.",
      closing: "Kapanış mesajı veya medyası.",
      media: "Resim, video veya sese odaklanan ekran.",
      animation: "Desteklenen animasyonla görsel ara.",
      transition: "Bölümler arasında kısa başlık veya mesaj.",
      countdown: "Sonraki bölüme geri sayım.",
      leaderboard: "Puanlara göre oyuncu sıralaması.",
      interimResults: "Gösteri içindeki ara sonuçlar.",
      answerRecap: "Seçilen moda göre önceki yanıtların özeti.",
    },
  },
  vi: {
    help: "Trợ giúp trình biên tập",
    start: "Bắt đầu hướng dẫn",
    inspect: "Giải thích một nút",
    inspectHint:
      "Chọn một điều khiển để xem công dụng. Bạn cũng có thể dùng Tab rồi Enter.",
    topics: "Chủ đề trợ giúp",
    screenTypes: "Loại màn hình",
    next: "Tiếp",
    back: "Trước",
    close: "Đóng trợ giúp",
    done: "Hoàn tất",
    restart: "Hướng dẫn lại",
    pickAnother: "Chọn điều khiển khác",
    unavailable:
      "Điều khiển này chưa hiển thị. Hãy chọn màn hình phù hợp hoặc mở bảng tương ứng rồi quay lại chủ đề này.",
    topic: {
      title: [
        "Tên trò chơi",
        "Đặt tên dễ nhận biết. Lưu sẽ ghi lại tên cùng câu hỏi, màn hình và cài đặt.",
      ],
      timeline: [
        "Thứ tự màn hình",
        "Chọn thẻ để sửa. Kéo thẻ để đổi thứ tự. Với bàn phím: Space, phím mũi tên rồi Space lần nữa. Mỗi thẻ cũng có sao chép và xóa.",
      ],
      add: [
        "Thêm màn hình",
        "Chọn loại rồi nhấn +. Chỉ chọn loại sẽ không thêm màn hình. Nhấn + lần nữa để thêm cùng loại.",
      ],
      canvas: [
        "Sân khấu trực tiếp",
        "Màn hình được chọn hiển thị theo giao diện của nó. Nhấn tiêu đề, đáp án, đồng hồ hoặc ảnh để mở phần chỉnh sửa. Nhấp đúp văn bản có thể sửa để thay đổi.",
      ],
      question: [
        "Nội dung màn hình",
        "Sửa câu hỏi hoặc cảnh đang chọn. Các trường phụ thuộc vào loại màn hình. Đổi loại có thể cần xác nhận nếu thay thế nội dung.",
      ],
      answers: [
        "Đáp án",
        "Thêm 2–5 đáp án. Đánh dấu đáp án đúng cho câu đố; khảo sát không có đáp án đúng. Dùng chữ, ảnh hoặc cả hai. × xóa đáp án tương ứng.",
      ],
      timer: [
        "Thời gian",
        "Đặt thời gian trả lời hoặc tắt giới hạn. Các cảnh có thời lượng và chế độ chuyển tiếp riêng.",
      ],
      media: [
        "Ảnh, video và âm thanh",
        "Chọn hoặc tải tệp trong mục phương tiện. Ảnh đáp án được chọn trong từng thẻ. Thêm văn bản thay thế mô tả ảnh.",
      ],
      appearance: [
        "Thiết kế thành phần",
        "Chọn thành phần trên sân khấu để chỉnh thuộc tính hiện có. Kiểm tra phạm vi trước khi áp dụng cho nhiều màn hình. Đặt lại khôi phục giá trị của giao diện.",
      ],
      layers: [
        "Thành phần màn hình",
        "Chọn tiêu đề, đáp án, đồng hồ hoặc thành phần khác trong danh sách để mở phần chỉnh sửa tương ứng.",
      ],
      design: [
        "Thiết kế trò chơi",
        "Chọn giao diện để đổi hình thức. Nội dung đã soạn vẫn được giữ. Dùng các điều khiển được giao diện hỗ trợ.",
      ],
      audio: [
        "Âm thanh",
        "Chọn gói âm thanh có sẵn hoặc đã lưu trong Cài đặt. Gói đặt nhạc và hiệu ứng mặc định cho toàn bộ trò chơi. Cài đặt của từng màn hình có thể thay các giá trị mặc định này. Nhấn nút phát của âm thanh để nghe thử.",
      ],
      settings: [
        "Cài đặt trò chơi",
        "Đặt mặc định chung, cách tính điểm và kết quả. Cài đặt riêng của màn hình nằm trong phần biên tập màn hình đó. Hãy lưu thay đổi.",
      ],
      participants: [
        "Người tham gia",
        "Quản lý người chơi đã đăng ký, số điện thoại và đội. Kiểm tra cách tham gia trước khi chuẩn bị buổi chơi.",
      ],
      save: [
        "Lưu",
        "Lưu thay đổi và kiểm tra trạng thái trước khi rời đi. Giải quyết lỗi hoặc xung đột lưu trước khi đóng trò chơi.",
      ],
      preview: [
        "Phát xem trước",
        "Thử trò chơi và thứ tự màn hình rồi quay lại biên tập. Xem trước không mở phòng trực tiếp cho người chơi.",
      ],
      launch: [
        "Chuẩn bị buổi chơi",
        "Lưu rồi mở Bắt đầu để kiểm tra mức sẵn sàng. Hướng dẫn chỉ giải thích và không mở phòng.",
      ],
      history: [
        "Hoàn tác và làm lại",
        "Mở Thêm để hoàn tác hoặc làm lại. Phím tắt: Ctrl/Cmd+Z và Ctrl/Cmd+Shift+Z. Trợ giúp chặn các thay đổi này.",
      ],
    },
    screens: {
      quiz: "Câu hỏi có đáp án đúng và điểm.",
      survey: "Khảo sát ý kiến không có đáp án đúng.",
      opening: "Phần mở đầu đã soạn cho trò chơi hoặc chương mới.",
      closing: "Thông điệp hoặc phương tiện kết thúc.",
      media: "Màn hình tập trung vào ảnh, video hoặc âm thanh.",
      animation: "Đoạn chuyển cảnh bằng hoạt ảnh được hỗ trợ.",
      transition: "Tiêu đề hoặc thông điệp ngắn giữa các phần.",
      countdown: "Đếm ngược đến phần tiếp theo.",
      leaderboard: "Xếp hạng người chơi theo điểm.",
      interimResults: "Kết quả tạm thời trong buổi chơi.",
      answerRecap: "Tóm tắt đáp án trước đó theo chế độ đã chọn.",
    },
  },
}

export function getStudioHelpCopy(language: string): StudioHelpCopy {
  const [locale] = language.toLowerCase().split(/[-_]/u)

  if (locale === "he") {
    return he
  }

  const copy = translated[locale]

  if (!copy) {
    return en
  }

  return { ...copy, progress: (n, total) => `${n} / ${total}` }
}
