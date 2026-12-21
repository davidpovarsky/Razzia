import Card from "@razzia/web/components/Card"
import Button from "@razzia/web/components/Button"
import {
  AccountBilling,
  useBillingEnabled,
} from "@razzia/web/features/manager/billing"
import LanguageSwitcher from "@razzia/web/components/LanguageSwitcher"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import ConfigManageQuizz from "@razzia/web/features/manager/components/configurations/ConfigManageQuizz"
import ConfigResults from "@razzia/web/features/manager/components/configurations/ConfigResults"
import ConfigSelectQuizz from "@razzia/web/features/manager/components/configurations/ConfigSelectQuizz"
import ConfigTabButton from "@razzia/web/features/manager/components/configurations/ConfigTabButton"
import { managerLogout } from "@razzia/web/features/manager/queries"
import { markExplicitLogout, setToken } from "@razzia/web/lib/session"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { LogOut, CreditCard } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

const tabs = [
  {
    nameKey: "manager:tabs.play",
    component: ConfigSelectQuizz,
  },
  {
    nameKey: "manager:tabs.quizz",
    component: ConfigManageQuizz,
  },
  {
    nameKey: "manager:tabs.results",
    component: ConfigResults,
  },
]

const Configurations = () => {
  const billingEnabled = useBillingEnabled()
  const [selectedTab, setSelectedTab] = useState(() =>
    new URLSearchParams(window.location.search).has("packageUpload") ? 1 : 0,
  )
  const { resetManager } = useManagerStore()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const TabComponent =
    billingEnabled && selectedTab === 3
      ? AccountBilling
      : (tabs[selectedTab] ?? tabs[0]).component

  const handleSelect = (index: number) => () => {
    setSelectedTab(index)
  }

  const { mutate: logout } = useMutation({
    mutationFn: managerLogout,
    onSettled: (session) => {
      markExplicitLogout()

      if (session) {
        setToken(session.token)
      }

      queryClient.clear()
      resetManager()
      navigate({ to: "/manager" })
    },
  })

  return (
    <Card className="max-h-128 w-full max-w-md">
      <div className="mb-4 flex items-center justify-between">
        <p className="text-lg font-semibold">
          {t("manager:configurationsTitle")}
        </p>
        <div className="flex items-center gap-2">
          {billingEnabled && (
            <Button
              size="sm"
              onClick={() => setSelectedTab(selectedTab === 3 ? 0 : 3)}
              title={t("extensions:billing.tab")}
              aria-label={t("extensions:billing.tab")}
              aria-pressed={selectedTab === 3}
            >
              <CreditCard className="size-4" />
            </Button>
          )}
          <LanguageSwitcher />
          <button
            className="text-muted-foreground hover:bg-accent hover:text-accent-foreground rounded-sm p-1.5"
            onClick={() => logout()}
            title={t("manager:logout")}
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
      <div className="bg-muted flex shrink-0 overflow-hidden rounded-lg">
        {tabs.map((tab, index) => (
          <ConfigTabButton
            key={tab.nameKey}
            active={index === selectedTab}
            onClick={handleSelect(index)}
          >
            {t(tab.nameKey)}
          </ConfigTabButton>
        ))}
      </div>
      <hr className="text-muted my-4 border" />
      <div className="flex min-h-0 flex-1 flex-col">
        <TabComponent />
      </div>
    </Card>
  )
}

export default Configurations
