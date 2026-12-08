import {
  PRESENTATION_LOCALES,
  normalizePresentationLocale,
  type PresentationLocaleId,
} from "@razzia/extensions/core"
import Card from "@razzia/web/components/Card"
import ConfigField from "@razzia/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigField"
import { Languages } from "lucide-react"
import { useTranslation } from "react-i18next"
import { StudioSelect } from "./studio-select"

export function StudioPresentationLanguage({
  value,
  onChange,
}: {
  value?: PresentationLocaleId
  onChange: (value: PresentationLocaleId | undefined) => void
}) {
  const { t } = useTranslation()
  const label = t("extensions:studio.settings.presentationLanguage")
  const items = [
    {
      value: "automatic",
      label: t("extensions:studio.settings.presentationLanguageAutomatic"),
    },
    ...PRESENTATION_LOCALES.map((locale) => ({
      value: locale,
      label: t(`common:language.${locale}`),
    })),
  ]

  return (
    <Card className="flex w-full max-w-none flex-col p-6 md:p-8">
      <ConfigField>
        <ConfigField.Label
          icon={<Languages className="text-primary size-4" />}
          label={label}
        />
        <ConfigField.Description>
          {t("extensions:studio.settings.presentationLanguageDescription")}
        </ConfigField.Description>
        <StudioSelect
          ariaLabel={label}
          dataTestId="studio-presentation-language"
          value={value ?? "automatic"}
          onChange={(next) => {
            if (next === "automatic") {
              onChange(undefined)

              return
            }

            const locale = normalizePresentationLocale(next)

            if (locale) {
              onChange(locale)
            }
          }}
          items={items}
        />
      </ConfigField>
    </Card>
  )
}
