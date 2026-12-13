const english = {
  badge: "Personalize before hosting",
  summary:
    "A school staff game to make your own, with the original Out of Office design.",
  details:
    "Includes 16 complete questions and 18 school-specific questions to personalize.",
  media: "Four questions need your own approved photos or handwriting images.",
  timing: "Length depends on your edits",
  action: "Use this template",
  heading: "Make Staff Party your own",
  guidance:
    "Personalize or remove the school-specific questions, confirm their answers and add your images before hosting.",
  load: "Review template",
  reviewAgain: "Review template again",
  loading: "Loading the template…",
  failed: "The template could not be loaded. Please try again.",
  nativeFlow:
    "Review the questions and design, then add the template to My Games.",
  keepTheme:
    "Select the game and its Staff design. If this exact design version is already installed, select only the game to reuse it.",
}

type StaffTemplateCopy = Record<keyof typeof english, string>

const translations: Record<string, StaffTemplateCopy> = {
  en: english,
  he: {
    badge: "להתאמה אישית לפני המשחק",
    summary:
      "משחק לצוות בית הספר שתוכלו להתאים לעצמכם, עם העיצוב המקורי של Out of Office.",
    details: "כולל 16 שאלות מוכנות ו־18 שאלות על בית הספר להתאמה אישית.",
    media: "ארבע שאלות דורשות תמונות או צילומי כתב יד משלכם ובאישורכם.",
    timing: "משך המשחק תלוי בעריכה שלכם",
    action: "שימוש בתבנית",
    heading: "מתאימים את Staff Party לצוות שלכם",
    guidance:
      "לפני המשחק, התאימו או הסירו את השאלות על בית הספר, אשרו את התשובות והוסיפו את התמונות שלכם.",
    load: "בדיקת התבנית",
    reviewAgain: "בדיקת התבנית מחדש",
    loading: "טוענים את התבנית…",
    failed: "לא ניתן לטעון את התבנית. נסו שוב.",
    nativeFlow: "בדקו את השאלות ואת העיצוב, ואז הוסיפו את התבנית למשחקים שלי.",
    keepTheme:
      "בחרו במשחק ובעיצוב Staff שלו. אם אותה גרסת עיצוב כבר מותקנת, בחרו במשחק בלבד כדי להשתמש בה.",
  },
  fr: {
    badge: "À personnaliser avant de jouer",
    summary:
      "Un jeu pour l’équipe de votre école à personnaliser, avec le design original Out of Office.",
    details:
      "Comprend 16 questions complètes et 18 questions sur votre école à personnaliser.",
    media:
      "Quatre questions nécessitent vos propres photos ou images d’écriture approuvées.",
    timing: "La durée dépend de vos modifications",
    action: "Utiliser ce modèle",
    heading: "Personnalisez votre Staff Party",
    guidance:
      "Avant de jouer, personnalisez ou supprimez les questions sur votre école, vérifiez leurs réponses et ajoutez vos images.",
    load: "Vérifier le modèle",
    reviewAgain: "Vérifier à nouveau le modèle",
    loading: "Chargement du modèle…",
    failed: "Le modèle n’a pas pu être chargé. Veuillez réessayer.",
    nativeFlow:
      "Vérifiez les questions et le design, puis ajoutez le modèle à Mes jeux.",
    keepTheme:
      "Sélectionnez le jeu et son design Staff. Si cette version du design est déjà installée, sélectionnez uniquement le jeu pour la réutiliser.",
  },
  de: {
    badge: "Vor dem Spielen anpassen",
    summary:
      "Ein Spiel für Ihr Schulteam zum Anpassen, mit dem Originaldesign von Out of Office.",
    details:
      "Enthält 16 vollständige Fragen und 18 Fragen zu Ihrer Schule zum Anpassen.",
    media:
      "Vier Fragen benötigen eigene freigegebene Fotos oder Bilder von Handschrift.",
    timing: "Die Dauer hängt von Ihren Änderungen ab",
    action: "Diese Vorlage verwenden",
    heading: "Gestalten Sie Ihre Staff Party",
    guidance:
      "Passen Sie die schulbezogenen Fragen vor dem Spielen an oder entfernen Sie sie, bestätigen Sie die Antworten und ergänzen Sie Ihre Bilder.",
    load: "Vorlage prüfen",
    reviewAgain: "Vorlage erneut prüfen",
    loading: "Vorlage wird geladen…",
    failed:
      "Die Vorlage konnte nicht geladen werden. Bitte versuchen Sie es erneut.",
    nativeFlow:
      "Prüfen Sie die Fragen und das Design und fügen Sie die Vorlage dann zu Meine Spiele hinzu.",
    keepTheme:
      "Wählen Sie das Spiel und sein Staff-Design aus. Ist genau diese Designversion bereits installiert, wählen Sie nur das Spiel aus, um sie erneut zu verwenden.",
  },
  es: {
    badge: "Personaliza antes de jugar",
    summary:
      "Un juego para el personal de tu escuela que puedes personalizar, con el diseño original de Out of Office.",
    details:
      "Incluye 16 preguntas completas y 18 preguntas sobre tu escuela para personalizar.",
    media:
      "Cuatro preguntas necesitan tus propias fotos o imágenes de escritura autorizadas.",
    timing: "La duración depende de tus cambios",
    action: "Usar esta plantilla",
    heading: "Personaliza tu Staff Party",
    guidance:
      "Antes de jugar, personaliza o elimina las preguntas sobre tu escuela, confirma las respuestas y añade tus imágenes.",
    load: "Revisar plantilla",
    reviewAgain: "Volver a revisar la plantilla",
    loading: "Cargando la plantilla…",
    failed: "No se ha podido cargar la plantilla. Inténtalo de nuevo.",
    nativeFlow:
      "Revisa las preguntas y el diseño y añade la plantilla a Mis juegos.",
    keepTheme:
      "Selecciona el juego y su diseño Staff. Si ya tienes instalada esta misma versión del diseño, selecciona solo el juego para reutilizarla.",
  },
  it: {
    badge: "Personalizza prima di giocare",
    summary:
      "Un gioco per il personale della tua scuola da personalizzare, con il design originale Out of Office.",
    details:
      "Include 16 domande complete e 18 domande sulla tua scuola da personalizzare.",
    media:
      "Quattro domande richiedono foto o immagini di scrittura approvate da te.",
    timing: "La durata dipende dalle tue modifiche",
    action: "Usa questo modello",
    heading: "Personalizza il tuo Staff Party",
    guidance:
      "Prima di giocare, personalizza o rimuovi le domande sulla scuola, conferma le risposte e aggiungi le tue immagini.",
    load: "Controlla il modello",
    reviewAgain: "Controlla di nuovo il modello",
    loading: "Caricamento del modello…",
    failed: "Impossibile caricare il modello. Riprova.",
    nativeFlow:
      "Controlla le domande e il design, poi aggiungi il modello a I miei giochi.",
    keepTheme:
      "Seleziona il gioco e il suo design Staff. Se questa stessa versione del design è già installata, seleziona solo il gioco per riutilizzarla.",
  },
  ja: {
    badge: "開催前にカスタマイズ",
    summary:
      "Out of Officeのオリジナルデザインで、学校の職員向けゲームを自分たちに合わせて作れます。",
    details: "完成済みの16問と、学校に合わせて編集する18問が含まれています。",
    media:
      "4問には、使用許可を得た写真または手書き文字の画像を追加してください。",
    timing: "所要時間は編集内容によって変わります",
    action: "このテンプレートを使う",
    heading: "Staff Partyをカスタマイズ",
    guidance:
      "開催前に学校固有の質問を編集または削除し、正解を確認して画像を追加してください。",
    load: "テンプレートを確認",
    reviewAgain: "テンプレートをもう一度確認",
    loading: "テンプレートを読み込み中…",
    failed: "テンプレートを読み込めませんでした。もう一度お試しください。",
    nativeFlow:
      "質問とデザインを確認してから、テンプレートをマイゲームに追加してください。",
    keepTheme:
      "ゲームとStaffデザインを選択してください。同じバージョンのデザインがすでにインストールされている場合は、ゲームだけを選択すると再利用できます。",
  },
  tr: {
    badge: "Oynamadan önce kişiselleştirin",
    summary:
      "Özgün Out of Office tasarımıyla okul personeliniz için kişiselleştirebileceğiniz bir oyun.",
    details:
      "16 tamamlanmış soru ve okulunuza göre kişiselleştirilecek 18 soru içerir.",
    media:
      "Dört soru için kullanım izni olan kendi fotoğraflarınızı veya el yazısı görsellerinizi ekleyin.",
    timing: "Süre yaptığınız düzenlemelere bağlıdır",
    action: "Bu şablonu kullan",
    heading: "Staff Party’yi kendinize uyarlayın",
    guidance:
      "Oynamadan önce okula özgü soruları kişiselleştirin veya kaldırın, yanıtları doğrulayın ve görsellerinizi ekleyin.",
    load: "Şablonu incele",
    reviewAgain: "Şablonu yeniden incele",
    loading: "Şablon yükleniyor…",
    failed: "Şablon yüklenemedi. Lütfen tekrar deneyin.",
    nativeFlow:
      "Soruları ve tasarımı inceleyin, ardından şablonu Oyunlarım’a ekleyin.",
    keepTheme:
      "Oyunu ve Staff tasarımını seçin. Tasarımın aynı sürümü zaten yüklüyse yeniden kullanmak için yalnızca oyunu seçin.",
  },
  vi: {
    badge: "Tùy chỉnh trước khi chơi",
    summary:
      "Trò chơi dành cho nhân viên trường học để bạn tùy chỉnh, với thiết kế Out of Office nguyên bản.",
    details: "Gồm 16 câu hỏi hoàn chỉnh và 18 câu hỏi về trường cần tùy chỉnh.",
    media:
      "Bốn câu hỏi cần ảnh hoặc hình chữ viết tay của bạn đã được phép sử dụng.",
    timing: "Thời lượng tùy thuộc vào nội dung bạn chỉnh sửa",
    action: "Dùng mẫu này",
    heading: "Tùy chỉnh Staff Party của bạn",
    guidance:
      "Trước khi chơi, hãy tùy chỉnh hoặc xóa các câu hỏi riêng về trường, xác nhận đáp án và thêm hình ảnh.",
    load: "Xem lại mẫu",
    reviewAgain: "Xem lại mẫu lần nữa",
    loading: "Đang tải mẫu…",
    failed: "Không tải được mẫu. Vui lòng thử lại.",
    nativeFlow:
      "Kiểm tra các câu hỏi và thiết kế, rồi thêm mẫu vào Trò chơi của tôi.",
    keepTheme:
      "Chọn trò chơi và thiết kế Staff đi kèm. Nếu đúng phiên bản thiết kế này đã được cài đặt, chỉ chọn trò chơi để dùng lại thiết kế đó.",
  },
}

export function staffTemplateCopy(language: string): StaffTemplateCopy {
  return translations[language.split("-")[0]] ?? english
}
