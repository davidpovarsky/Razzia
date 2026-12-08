import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Check, Layers, MousePointer2, Timer } from "lucide-react"
import { Dialog } from "@razzia/extensions/platform-ui"
import { getTimelineKindOptions } from "@razzia/extensions/editor"
import type { TimelineItemKind } from "@razzia/extensions/core"
import Button from "@razzia/web/components/Button"
import Input from "@razzia/web/components/Input"
import Switch from "@razzia/web/components/Switch"
import ToggleGroup from "@razzia/web/components/ToggleGroup"
import { StudioSelect } from "./studio-select"
import { StudioThemeThumbnail } from "./studio-theme-thumbnail"
import { useStudioCatalogueSource } from "./studio-preview-source"
import { useStudioNextUi } from "./studio-next-ui"

function CatalogueContent() {
  const { i18n, t } = useTranslation()
  const he = i18n.language.startsWith("he")
  const catalogue = useStudioCatalogueSource()
  const { setCatalogueOpen } = useStudioNextUi()
  const [tab, setTab] = useState<"screens" | "controls">("screens")
  const [selected, setSelected] = useState(0)
  const [phase, setPhase] = useState("voting")
  const [title, setTitle] = useState(
    he ? "רגעים גדולים מתחילים כאן" : "Great moments start here",
  )
  const [duration, setDuration] = useState("20")
  const [enabled, setEnabled] = useState(true)
  const [sampleKind, setSampleKind] = useState("quiz")
  const [count, setCount] = useState(0)
  const options = getTimelineKindOptions(t)
  const card = catalogue.source.cards[selected]
  const labelForKind = (kind: TimelineItemKind) =>
    options.find((option) => option.value === kind)?.label ?? kind
  const selectedLabel = labelForKind(card.kind)
  const invalid =
    !Number.isInteger(Number(duration)) ||
    Number(duration) < 5 ||
    Number(duration) > 3600
  const q = card.kind === "quiz" || card.kind === "survey"

  return (
    <Dialog
      title={he ? "קטלוג הסטודיו" : "Studio catalogue"}
      description={
        he
          ? "כל המסכים ורכיבי הממשק במקום אחד. התצוגות משתמשות בערכת הנושא של המופע שלך."
          : "Every screen and interface control, together. Live previews use your show's current theme."
      }
      open
      onOpenChange={setCatalogueOpen}
      closeLabel={t("common:close")}
      className="studio-next-catalogue"
      data-testid="studio-next-catalogue"
    >
      <ToggleGroup
        value={tab}
        onChange={setTab}
        aria-label={he ? "תוכן הקטלוג" : "Catalogue content"}
        dir={i18n.dir()}
        items={[
          {
            value: "screens",
            label: he ? "מסכים חיים" : "Live screens",
            icon: Layers,
          },
          {
            value: "controls",
            label: he ? "רכיבי הממשק" : "Interface controls",
            icon: MousePointer2,
          },
        ]}
      />
      {tab === "screens" ? (
        <div className="studio-next-catalogue-screens">
          <div className="studio-next-catalogue-heading">
            <div>
              <h3>{selectedLabel}</h3>
              <p>
                {he
                  ? "רכיבים חיים · נתוני הדגמה"
                  : "Live components · Sample content"}
              </p>
            </div>
            {q && (
              <ToggleGroup
                value={phase}
                onChange={setPhase}
                aria-label={he ? "שלב השאלה" : "Question phase"}
                dir={i18n.dir()}
                items={[
                  { value: "question", label: he ? "שאלה" : "Question" },
                  { value: "voting", label: he ? "תשובות" : "Answers" },
                  { value: "results", label: he ? "תוצאות" : "Results" },
                ]}
              />
            )}
          </div>
          <div
            className="studio-next-catalogue-stage"
            aria-label={selectedLabel}
          >
            <StudioThemeThumbnail
              source={catalogue.source}
              authoredKey={card.key}
              kind={card.kind}
              locale={catalogue.locale}
              themeRegistry={catalogue.themeRegistry}
              appearance={catalogue.appearance}
              appearances={catalogue.appearances}
              packageContext={catalogue.packageContext}
              admission={catalogue.admission}
              phase={q ? phase : undefined}
              title={selectedLabel}
            />
          </div>
          <div className="studio-next-catalogue-grid">
            {catalogue.source.cards.map((sample, index) => (
              <div
                key={sample.key}
                className="studio-next-catalogue-tile"
                data-selected={selected === index}
              >
                <div
                  className="studio-next-catalogue-tile-preview"
                  aria-hidden="true"
                  inert
                >
                  <StudioThemeThumbnail
                    source={catalogue.source}
                    authoredKey={sample.key}
                    kind={sample.kind}
                    locale={catalogue.locale}
                    themeRegistry={catalogue.themeRegistry}
                    appearance={catalogue.appearance}
                    appearances={catalogue.appearances}
                    packageContext={catalogue.packageContext}
                    admission={catalogue.admission}
                    title={labelForKind(sample.kind)}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="studio-next-catalogue-tile-select"
                  aria-pressed={selected === index}
                  onClick={() => setSelected(index)}
                >
                  {labelForKind(sample.kind)}
                  {selected === index && <Check size={14} aria-hidden="true" />}
                </Button>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="studio-next-control-grid">
          <section className="studio-next-sample-card">
            <h3>{he ? "פעולות ברורות" : "Clear actions"}</h3>
            <p>
              {he
                ? "פעולה ראשית, פעולה משנית ומצב לא זמין."
                : "Primary, secondary and unavailable states."}
            </p>
            <div className="studio-next-sample-actions">
              <Button
                type="button"
                size="sm"
                className="ux-editor-primary"
                onClick={() => setCount((value) => value + 1)}
              >
                {he ? "פעולה ראשית" : "Primary action"}
              </Button>
              <Button
                type="button"
                size="sm"
                className="ux-editor-secondary"
                onClick={() => setCount(0)}
              >
                {he ? "איפוס" : "Reset"}
              </Button>
              <Button
                type="button"
                size="sm"
                className="ux-editor-secondary"
                disabled
              >
                {he ? "לא זמין" : "Unavailable"}
              </Button>
            </div>
            <output aria-live="polite">
              {he ? "מספר הפעלות" : "Actions taken"}: {count}
            </output>
          </section>
          <section className="studio-next-sample-card">
            <h3>{he ? "שדות תוכן" : "Content fields"}</h3>
            <label className="studio-next-sample-field">
              <span>{he ? "כותרת" : "Title"}</span>
              <Input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                variant="sm"
                dir="auto"
              />
            </label>
            <label className="studio-next-sample-field">
              <span>
                <Timer size={14} aria-hidden="true" />
                {he ? "משך זמן בשניות" : "Duration in seconds"}
              </span>
              <Input
                type="number"
                value={duration}
                onChange={(event) => setDuration(event.target.value)}
                min={5}
                max={3600}
                variant="sm"
                aria-invalid={invalid}
                aria-describedby={
                  invalid ? "studio-next-catalogue-duration-error" : undefined
                }
              />
            </label>
            {invalid && (
              <p
                id="studio-next-catalogue-duration-error"
                className="studio-next-field-error"
                role="status"
              >
                {he
                  ? "יש לבחור מספר שלם בין 5 ל־3600."
                  : "Enter a whole number between 5 and 3600."}
              </p>
            )}
          </section>
          <section className="studio-next-sample-card">
            <h3>{he ? "בחירה והפעלה" : "Selection and toggles"}</h3>
            <StudioSelect
              value={sampleKind}
              onChange={setSampleKind}
              ariaLabel={he ? "סוג המסך" : "Screen type"}
              items={options}
            />
            <label className="studio-next-sample-switch">
              <span>{he ? "הצגת הטיימר" : "Show timer"}</span>
              <Switch checked={enabled} onCheckedChange={setEnabled} />
            </label>
            <p>
              {enabled
                ? he
                  ? "הטיימר מוצג"
                  : "Timer visible"
                : he
                  ? "הטיימר מוסתר"
                  : "Timer hidden"}
            </p>
          </section>
          <section className="studio-next-sample-card">
            <h3>{he ? "שפה חזותית אחת" : "One visual language"}</h3>
            <div className="studio-next-colour-samples" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
            </div>
            <p>
              {he
                ? "רקעים בהירים, טקסט חד, סגול לפעולות ומסגרת עדינה לבחירה. רכיבי המשחק שומרים על השפה של הערכה שלהם."
                : "Light surfaces, crisp type, violet actions and a restrained selection outline. Game components retain their theme."}
            </p>
            <span className="studio-next-sample-status">
              <Check size={14} aria-hidden="true" />
              {he ? "נשמר" : "Saved"}
            </span>
          </section>
        </div>
      )}
    </Dialog>
  )
}

export function StudioNextCatalogue() {
  const { catalogueOpen } = useStudioNextUi()

  return catalogueOpen ? <CatalogueContent /> : null
}
