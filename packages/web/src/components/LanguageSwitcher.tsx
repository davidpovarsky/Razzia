import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@razzia/web/components/Select"
import { Globe } from "lucide-react"
import { useTranslation } from "react-i18next"
import { twMerge } from "tailwind-merge"

const LANGUAGES = [
  { code: "de", label: "common:language.de" },
  { code: "en", label: "common:language.en" },
  { code: "es", label: "common:language.es" },
  { code: "fr", label: "common:language.fr" },
  { code: "he", label: "common:language.he" },
  { code: "it", label: "common:language.it" },
  { code: "ja", label: "common:language.ja" },
  { code: "pl", label: "common:language.pl" },
  { code: "tr", label: "common:language.tr" },
  { code: "vi", label: "common:language.vi" },
]

interface Props {
  triggerClassName?: string
  iconClassName?: string
}

const LanguageSwitcher = ({ triggerClassName, iconClassName }: Props = {}) => {
  const { t, i18n } = useTranslation()
  const normalizedLanguage = (i18n.resolvedLanguage ?? i18n.language).slice(
    0,
    2,
  )

  return (
    <Select
      value={normalizedLanguage}
      onValueChange={(lang) => i18n.changeLanguage(lang)}
    >
      <SelectTrigger
        aria-label={t("common:changeLanguage")}
        hideChevron
        className={twMerge(
          "text-accent-foreground w-auto gap-1.5 border px-2 py-1.5",
          triggerClassName,
        )}
      >
        <Globe
          className={twMerge("text-muted-foreground size-4", iconClassName)}
        />
        <SelectValue>{normalizedLanguage.toUpperCase()}</SelectValue>
      </SelectTrigger>
      <SelectContent className="w-auto min-w-32">
        {LANGUAGES.map((l) => (
          <SelectItem key={l.code} value={l.code}>
            <bdi>{t(l.label)}</bdi>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export default LanguageSwitcher
