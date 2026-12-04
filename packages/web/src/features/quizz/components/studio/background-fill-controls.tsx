import {
  backgroundFillImage,
  type BackgroundFill,
} from "@razzia/extensions/core"
import Button from "@razzia/web/components/Button"
import { useId } from "react"
import { useTranslation } from "react-i18next"

export function BackgroundFillControls({
  value,
  canReset,
  onChange,
}: {
  value?: BackgroundFill
  canReset: boolean
  onChange: (next: BackgroundFill | undefined) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const first =
    value?.kind === "solid" ? value.color : (value?.from ?? "#16234c")

  return (
    <fieldset
      className="border-accent grid gap-3 rounded-lg border p-3"
      data-testid="background-fill-controls"
    >
      <legend className="px-1 text-xs font-semibold">
        {t("extensions:backgroundFill.title")}
      </legend>
      <label htmlFor={`${id}-kind`} className="text-xs">
        {t("extensions:backgroundFill.type")}
      </label>
      <select
        id={`${id}-kind`}
        data-testid="background-fill-kind"
        value={value?.kind ?? "none"}
        className="bg-accent text-accent-foreground min-h-10 w-full rounded-md px-2 text-sm"
        onChange={(event) => {
          const kind = event.target.value

          if (kind === "solid") {
            onChange({ kind, color: first })

            return
          }

          if (kind === "linear-gradient") {
            onChange({ kind, from: first, to: "#713c8f", angle: 135 })

            return
          }

          onChange(undefined)
        }}
      >
        <option value="none">
          {t("extensions:backgroundFill.imageOrTheme")}
        </option>
        <option value="solid">{t("extensions:backgroundFill.solid")}</option>
        <option value="linear-gradient">
          {t("extensions:backgroundFill.gradient")}
        </option>
      </select>
      {value && (
        <>
          <label
            htmlFor={`${id}-first`}
            className="flex items-center justify-between gap-2 text-xs"
          >
            <span>
              {t(
                value.kind === "solid"
                  ? "extensions:backgroundFill.color"
                  : "extensions:backgroundFill.firstColor",
              )}
            </span>
            <span dir="ltr">{first}</span>
          </label>
          <input
            id={`${id}-first`}
            data-testid="background-fill-first"
            type="color"
            value={first}
            className="min-h-10 w-full cursor-pointer"
            onChange={(event) =>
              onChange(
                value.kind === "solid"
                  ? { ...value, color: event.target.value }
                  : { ...value, from: event.target.value },
              )
            }
          />
          {value.kind === "linear-gradient" && (
            <>
              <label
                htmlFor={`${id}-second`}
                className="flex items-center justify-between gap-2 text-xs"
              >
                <span>{t("extensions:backgroundFill.secondColor")}</span>
                <span dir="ltr">{value.to}</span>
              </label>
              <input
                id={`${id}-second`}
                data-testid="background-fill-second"
                type="color"
                value={value.to}
                className="min-h-10 w-full cursor-pointer"
                onChange={(event) =>
                  onChange({ ...value, to: event.target.value })
                }
              />
              <label
                htmlFor={`${id}-angle`}
                className="flex justify-between gap-2 text-xs"
              >
                <span>{t("extensions:backgroundFill.angle")}</span>
                <output dir="ltr">{value.angle}°</output>
              </label>
              <input
                id={`${id}-angle`}
                data-testid="background-fill-angle"
                type="range"
                min={0}
                max={360}
                step={1}
                value={value.angle}
                className="accent-primary w-full"
                onChange={(event) =>
                  onChange({ ...value, angle: Number(event.target.value) })
                }
              />
            </>
          )}
          <div
            aria-hidden="true"
            className="h-14 rounded-md"
            data-testid="background-fill-swatch"
            style={{ backgroundImage: backgroundFillImage(value) }}
          />
        </>
      )}
      {canReset && (
        <Button
          type="button"
          size="sm"
          data-testid="background-fill-reset"
          onClick={() => onChange(undefined)}
        >
          {t("extensions:backgroundFill.reset")}
        </Button>
      )}
    </fieldset>
  )
}
