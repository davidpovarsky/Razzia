import type { BackgroundTreatment } from "@razzia/extensions/core"
import Button from "@razzia/web/components/Button"
import { useId } from "react"
import { useTranslation } from "react-i18next"

export function BackgroundTreatmentControls({
  value,
  canReset,
  onChange,
}: {
  value?: BackgroundTreatment
  canReset: boolean
  onChange: (next: BackgroundTreatment | undefined) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const brightness = value?.brightness ?? 1
  const blur = value?.blurPx ?? 0

  return (
    <fieldset
      className="border-accent grid gap-3 rounded-lg border p-3"
      data-testid="background-treatment-controls"
    >
      <legend className="px-1 text-xs font-semibold">
        {t("extensions:backgroundTreatment.title")}
      </legend>
      <div className="grid gap-1">
        <label
          htmlFor={`${id}-brightness`}
          className="flex justify-between gap-2 text-xs"
        >
          <span>{t("extensions:backgroundTreatment.brightness")}</span>
          <output dir="ltr">{Math.round(brightness * 100)}%</output>
        </label>
        <input
          id={`${id}-brightness`}
          data-testid="background-brightness"
          type="range"
          min={0.25}
          max={1.5}
          step={0.05}
          value={brightness}
          className="accent-primary w-full"
          onChange={(event) =>
            onChange({ ...value, brightness: Number(event.target.value) })
          }
        />
      </div>
      <div className="grid gap-1">
        <label
          htmlFor={`${id}-blur`}
          className="flex justify-between gap-2 text-xs"
        >
          <span>{t("extensions:backgroundTreatment.blur")}</span>
          <output dir="ltr">{blur} px</output>
        </label>
        <input
          id={`${id}-blur`}
          data-testid="background-blur"
          type="range"
          min={0}
          max={20}
          step={1}
          value={blur}
          className="accent-primary w-full"
          onChange={(event) =>
            onChange({ ...value, blurPx: Number(event.target.value) })
          }
        />
      </div>
      <label
        htmlFor={`${id}-contrast`}
        className="flex items-center gap-2 text-xs"
      >
        <input
          id={`${id}-contrast`}
          data-testid="background-auto-contrast"
          type="checkbox"
          checked={value?.autoContrast ?? false}
          aria-describedby={`${id}-contrast-description`}
          onChange={(event) =>
            onChange({ ...value, autoContrast: event.target.checked })
          }
        />
        <span>{t("extensions:backgroundTreatment.automaticContrast")}</span>
      </label>
      <p
        id={`${id}-contrast-description`}
        className="text-muted-foreground text-xs"
      >
        {t("extensions:backgroundTreatment.automaticDescription")}
      </p>
      {canReset && (
        <Button
          type="button"
          size="sm"
          onClick={() => onChange(undefined)}
          data-testid="background-treatment-reset"
        >
          {t("extensions:backgroundTreatment.reset")}
        </Button>
      )}
    </fieldset>
  )
}
