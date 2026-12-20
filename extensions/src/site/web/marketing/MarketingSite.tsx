import marketing from "../../../../site-assets/marketing.css?inline"
import { SiteLink } from "../shared/SiteLink"
import {
  asset,
  catalogue,
  catalogueCountLabel,
  Cover,
  type Game,
} from "./Catalogue"
import { corrections } from "../../themes/corrections"
import { sitePlatformStyle } from "../../themes/platform"
import { ContactForm } from "./ContactForm"
import { ActivityPrivacyPreference } from "../activity/ActivityPrivacy"
import { noteCreateGameRequested } from "../activity/browser-telemetry"
import { Pricing } from "./Pricing"
import { LegalPolicyLinks, LegalPolicyPage } from "./LegalPolicies"
import { ConnectedServicesPage, SupportPage } from "./ConnectedServices"
import { resolveLegalPolicy } from "./legal-policies"
import { publishedLegalPolicies } from "./legal-policies.public"
import { GreatGuessOffDemo } from "./GreatGuessOffDemo"
import { HomepageShowPreview } from "./HomepageShowPreview"
import { HomepageRecentGames } from "./HomepageRecentGames"
import { CatalogueGameDemo } from "./CatalogueGameDemo"
import catalogueStyles from "./catalogue.css?inline"
import marketingLayoutStyles from "./marketing-layout.css?inline"
import homepageRecentGamesStyles from "./homepage-recent-games.css?inline"
import {
  hasManagerSession,
  installCatalogueCopy,
  SiteApiError,
} from "../../adapters/client"
import guessOffStyles from "./great-guessoff.css?inline"
import { SiteButton } from "../shared/SiteButton"
import { useEffect, useState, useMemo, useRef } from "react"
import { createPublicPreviewProvider } from "../../components/game-preview/public-provider"
import { GamePreviewSurface } from "../../components/game-preview/game-preview-surface"
import { useRouter, useRouterState } from "@tanstack/react-router"
import { siteText as t } from "../../locales"
import { useTranslation } from "react-i18next"
import { ReadyMadeGames, type ReadyMadeReturn } from "./ReadyMadeGames"
import {
  gameExperience,
  gameExperienceFilter,
  gameExperienceLabels,
  type GameExperienceFilter,
} from "./game-experience"
import { HowToPlay } from "./HowToPlay"
import { OccasionCards } from "./OccasionCards"
import { InlineGamePreviewBoundary } from "../../components/game-preview/boundary"
import { SESSION_ROLES } from "@razzia/common/constants"
import { getRole } from "@razzia/web/lib/session"
import { ReferenceCanvas } from "../shared/ReferenceCanvas"
import { BorderBeam } from "../../components/MagicBorderBeam"
import { ArrowRight, Check, Play, Menu, UserRound } from "lucide-react"

function isRetiredCatalogueLink(search: string) {
  const params = new URLSearchParams(search)
  const id = params.get("game")

  return (
    ["product", "preview", "demo"].includes(params.get("view") ?? "") &&
    Boolean(
      id && id !== "guessoff" && !catalogue.some((game) => game.id === id),
    )
  )
}

function selectedCatalogueGame(search: string): Game {
  const params = new URLSearchParams(search)

  return (
    catalogue.find(
      (game) =>
        game.id ===
        (params.get("game") === "guessoff"
          ? "great-guessoff"
          : params.get("game")),
    ) ?? catalogue[0]
  )
}

export function MarketingSite() {
  const previewProvider = useMemo(createPublicPreviewProvider, [])
  useTranslation("tadazzSite")
  const router = useRouter()
  const searchString = useRouterState({
    select: (state) => state.location.searchStr,
  })
  const galleryParams = new URLSearchParams(searchString)
  const galleryOccasion = galleryParams.get("occasion")
  const galleryExperience = gameExperienceFilter(
    galleryParams.get("experience"),
  )
  const [view, setView] = useState(() => {
    const requested = new URLSearchParams(window.location.search).get("view")

    if (isRetiredCatalogueLink(window.location.search)) {
      return "store"
    }

    return requested &&
      ([
        "store",
        "how",
        "pricing",
        "custom",
        "demo",
        "preview",
        "product",
        "integrations",
        "support",
      ].includes(requested) ||
        resolveLegalPolicy(requested, publishedLegalPolicies))
      ? requested
      : "home"
  })
  const [selected, setSelected] = useState(() =>
    selectedCatalogueGame(window.location.search),
  )
  const visibleAudience = selected.audience.filter(
    (item) => item !== "Schools" && item !== "Children",
  )
  const [installing, setInstalling] = useState<string | null>(null)
  const [installError, setInstallError] = useState("")
  const [menu, setMenu] = useState(false)
  const [galleryReturn, setGalleryReturn] = useState<{
    occasion: string | null
    initialExperience: GameExperienceFilter
    visit: ReadyMadeReturn
  }>()
  const menuTriggerRef = useRef<HTMLButtonElement>(null)
  const currentNavView = ["product", "preview", "demo"].includes(view)
    ? "store"
    : view
  useEffect(() => {
    const onBack = () => {
      const parameters = new URLSearchParams(searchString)
      const requested = parameters.get("view")

      if (requested === "store") {
        setGalleryReturn((previous) =>
          previous?.occasion === parameters.get("occasion") &&
          previous.initialExperience ===
            gameExperienceFilter(parameters.get("experience"))
            ? previous
            : undefined,
        )
      } else if (!["product", "preview", "demo"].includes(requested ?? "")) {
        setGalleryReturn(undefined)
      }

      if (isRetiredCatalogueLink(searchString)) {
        setGalleryReturn(undefined)
        setView("store")

        return
      }

      setView(
        requested &&
          ([
            "store",
            "how",
            "pricing",
            "custom",
            "demo",
            "preview",
            "product",
            "integrations",
            "support",
          ].includes(requested) ||
            resolveLegalPolicy(requested, publishedLegalPolicies))
          ? requested
          : "home",
      )
      setSelected(selectedCatalogueGame(searchString))
    }
    onBack()
  }, [searchString])

  const go = (page: string, gameId?: string) => {
    if (!["store", "product", "preview", "demo"].includes(page)) {
      setGalleryReturn(undefined)
    }

    const storeSearch =
      page === "store" &&
      ["product", "preview", "demo"].includes(view) &&
      galleryReturn
        ? {
            ...(galleryReturn.occasion === null
              ? {}
              : { occasion: galleryReturn.occasion }),
            ...(galleryReturn.initialExperience === "all"
              ? {}
              : { experience: galleryReturn.initialExperience }),
          }
        : {}

    setView(page)
    setMenu(false)
    void router.navigate({
      to: "/",
      search:
        page === "home"
          ? {}
          : {
              view: page,
              ...(gameId ? { game: gameId } : {}),
              ...storeSearch,
            },
    })
    window.scrollTo(0, 0)
  }
  const open = (game: Game) => {
    setSelected(game)
    setInstallError("")
    go("product", game.id)
  }
  const openDemo = (game: Game = catalogue[0]) => {
    setSelected(game)
    go("demo", game.id)
  }
  const openPreview = (game: Game) => {
    setSelected(game)
    go("preview", game.id)
  }
  const createGame = () => {
    noteCreateGameRequested()
    window.location.assign(
      hasManagerSession()
        ? "/studio/create"
        : "/signup?returnTo=%2Fstudio%2Fcreate",
    )
  }
  const useGame = async (game: Game) => {
    if (installing) {
      return
    }

    const returnTo = `/?view=product&game=${encodeURIComponent(game.id)}&intent=edit`

    if (!hasManagerSession()) {
      window.location.assign(`/signup?returnTo=${encodeURIComponent(returnTo)}`)

      return
    }

    setInstalling(game.id)
    setInstallError("")

    try {
      window.location.assign(await installCatalogueCopy(game.id))
    } catch (error) {
      if (error instanceof SiteApiError && error.status === 401) {
        window.location.assign(
          `/login?returnTo=${encodeURIComponent(returnTo)}`,
        )
      } else {
        setInstallError(t("We could not add this game. Please try again."))
      }
    } finally {
      setInstalling(null)
    }
  }
  const legalView = resolveLegalPolicy(view, publishedLegalPolicies)
  const useGameLabel = installing ? "Adding your game…" : "Use this game"
  let productUseGameLabel = useGameLabel

  if (
    !installing &&
    hasManagerSession() &&
    new URLSearchParams(searchString).get("intent") === "edit"
  ) {
    productUseGameLabel = "Continue with this game"
  }

  const nav = (
    <>
      <SiteButton
        className="text-btn"
        onClick={() => go("store")}
        aria-current={currentNavView === "store" ? "page" : undefined}
      >
        {t("Ready-made games")}
      </SiteButton>
      <SiteButton
        className="text-btn"
        onClick={() => {
          setMenu(false)
          createGame()
        }}
      >
        {t("Create a game")}
      </SiteButton>
      {[
        ["how", "How it works"],
        ["pricing", "Pricing"],
        ["custom", "Custom shows"],
      ].map(([id, label]) => (
        <SiteButton
          className="text-btn"
          key={id}
          onClick={() => go(id)}
          aria-current={currentNavView === id ? "page" : undefined}
        >
          {t(label)}
        </SiteButton>
      ))}
    </>
  )

  return (
    <InlineGamePreviewBoundary
      enabled
      routeKey={view}
      provider={previewProvider}
    >
      <ReferenceCanvas variant="marketing" styles={marketing}>
        <style>{corrections}</style>
        <style>{sitePlatformStyle}</style>
        <style>{guessOffStyles}</style>
        <style>{catalogueStyles}</style>
        <style>{marketingLayoutStyles}</style>
        <style>{homepageRecentGamesStyles}</style>
        <header
          className="site-header"
          onKeyDown={(event) => {
            if (menu && event.key === "Escape") {
              event.preventDefault()
              setMenu(false)
              menuTriggerRef.current?.focus()
            }
          }}
        >
          <div className="wide header-inner">
            <SiteLink className="brand" href="/">
              <img src={asset("logo")} alt="Tadazz" />
            </SiteLink>
            <nav className="header-links" aria-label={t("Main navigation")}>
              {nav}
            </nav>
            <div className="header-actions">
              <SiteLink className="btn btn-outline header-join" href="/game">
                {t("Join a game")}
              </SiteLink>
              {getRole() === SESSION_ROLES.MANAGER ? (
                <>
                  <SiteLink
                    className="btn btn-primary header-my-games"
                    href="/studio/games"
                  >
                    {t("My Games")}
                  </SiteLink>
                  <SiteLink
                    className="text-btn"
                    href="/studio/account"
                    aria-label={t("My account")}
                  >
                    <UserRound size={18} aria-hidden="true" />
                  </SiteLink>
                </>
              ) : (
                <>
                  <SiteLink className="header-login" href="/login" primary>
                    {t("Log in")}
                  </SiteLink>
                  <SiteLink className="btn btn-outline" href="/signup">
                    {t("Sign up free")}
                    <ArrowRight
                      className="site-directional-icon"
                      aria-hidden="true"
                      size={14}
                    />
                  </SiteLink>
                </>
              )}
              <SiteButton
                ref={menuTriggerRef}
                className="mobile-menu text-btn"
                aria-controls="marketing-mobile-nav"
                aria-label={t("Toggle navigation")}
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                <Menu />
              </SiteButton>
            </div>
          </div>
          {menu && (
            <nav
              id="marketing-mobile-nav"
              className="wrap mobile-nav"
              aria-label={t("Mobile navigation")}
            >
              {nav}
              {getRole() === SESSION_ROLES.MANAGER ? (
                <>
                  <SiteLink
                    className="btn btn-primary header-my-games"
                    href="/studio/games"
                  >
                    {t("My Games")}
                  </SiteLink>
                  <SiteLink
                    className="text-btn"
                    href="/studio/account"
                    aria-label={t("My account")}
                  >
                    <UserRound size={18} aria-hidden="true" />
                  </SiteLink>
                </>
              ) : (
                <div className="mobile-auth-actions">
                  <SiteLink
                    className="btn btn-outline mobile-login"
                    href="/login"
                  >
                    {t("Log in")}
                  </SiteLink>
                  <SiteLink
                    className="btn btn-primary mobile-signup"
                    href="/signup"
                  >
                    {t("Sign up free")}
                  </SiteLink>
                </div>
              )}
            </nav>
          )}
        </header>
        <main id="view">
          {view === "integrations" && <ConnectedServicesPage />}
          {view === "support" && <SupportPage />}
          {legalView && publishedLegalPolicies && (
            <LegalPolicyPage
              policies={publishedLegalPolicies}
              kind={legalView}
            />
          )}
          {view === "home" && (
            <>
              <div className="cinema-home">
                <div className="wide cinema-hero">
                  <div className="cinema-copy">
                    <h1 className="cinema-title">
                      {t("Make it a")}
                      <br />
                      <span>{t("show.")}</span>
                    </h1>
                    <p className="subhead">
                      {t(
                        "Create an unforgettable live gameshow for your family, school or special event. You host from your laptop; your guests play along using their own phones.",
                      )}
                    </p>
                    <div className="button-row cinema-buttons">
                      <SiteButton
                        className="btn btn-primary btn-lg"
                        onClick={() => go("store")}
                      >
                        {t("Find a game")}
                      </SiteButton>
                      <SiteButton
                        className="btn btn-outline btn-lg"
                        onClick={createGame}
                      >
                        {t("Create your own")}
                        <ArrowRight
                          className="site-directional-icon"
                          aria-hidden="true"
                          size={15}
                        />
                      </SiteButton>
                    </div>
                    <SiteButton className="text-btn" onClick={() => openDemo()}>
                      {t("Try a free demo")}
                    </SiteButton>
                    <ul className="hero-benefits">
                      {[
                        "Kosher phones welcome",
                        "No player accounts",
                        "Fully customisable",
                      ].map((benefit) => (
                        <li key={benefit}>
                          <Check size={15} aria-hidden="true" />
                          {t(benefit)}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="cinema-stage">
                    <img
                      className="cinema-stage-bg"
                      src={asset("stage")}
                      alt=""
                    />
                    <HomepageShowPreview />
                    <div className="stage-sweep" />
                    <div className="stage-line" />
                    <BorderBeam
                      size={95}
                      duration={15}
                      colorFrom="#e5ff37"
                      colorTo="#a85cff"
                      borderWidth={1}
                    />
                  </div>
                  <div className="hero-light-line" />
                </div>
              </div>
              <HomepageRecentGames />
              <OccasionCards />
              <HowToPlay compact />
              <section className="section section-quiet">
                <div className="wrap">
                  <div className="full-cta">
                    <SiteButton
                      className="btn btn-primary"
                      onClick={() => go("custom")}
                    >
                      {t("Custom shows")}
                      <ArrowRight
                        className="site-directional-icon"
                        aria-hidden="true"
                        size={15}
                      />
                    </SiteButton>
                  </div>
                </div>
              </section>
            </>
          )}
          {view === "store" && (
            <div className="wrap">
              <section className="page-intro">
                <h1 className="h1">
                  {t("Find the perfect game for your occasion")}
                </h1>
              </section>
              <ReadyMadeGames
                key={searchString}
                occasion={galleryOccasion}
                initialExperience={galleryExperience}
                previousVisit={
                  galleryReturn?.occasion === galleryOccasion &&
                  galleryReturn.initialExperience === galleryExperience
                    ? galleryReturn.visit
                    : undefined
                }
                rememberVisit={(visit) =>
                  setGalleryReturn({
                    occasion: galleryOccasion,
                    initialExperience: galleryExperience,
                    visit,
                  })
                }
                open={open}
                preview={openPreview}
                useGame={(game) => void useGame(game)}
                installing={installing}
              />
            </div>
          )}
          {view === "product" && (
            <div className="wrap catalogue-product-page">
              <div className="breadcrumb">
                <SiteButton onClick={() => go("store")}>
                  {t("Games")}
                </SiteButton>
              </div>
              <div className="product-grid">
                <div className="product-side">
                  <h1 dir="auto">{t(selected.title)}</h1>
                  <p className="description" dir="auto">
                    {t(selected.desc)}
                  </p>
                  <div className="product-facts">
                    <span>
                      {t("{{range}} min", {
                        range: selected.time.replace(" min", ""),
                      })}
                    </span>
                    <span>
                      {t(gameExperienceLabels[gameExperience(selected)])}
                    </span>
                    <span>{catalogueCountLabel(selected)}</span>
                    <span dir="auto">{t(selected.themeName)}</span>
                  </div>
                  <p className="product-fineprint">
                    {t("English questions · editable in any language")}
                  </p>
                  <p className="product-customise-note">
                    {t("Play as it is, or personalise it for your occasion.")}
                  </p>
                  {visibleAudience.length > 0 && (
                    <div className="catalogue-product-audience">
                      {visibleAudience.map((item) => (
                        <span key={item}>{t(item)}</span>
                      ))}
                    </div>
                  )}
                  <div className="product-actions">
                    <SiteButton
                      className="btn btn-primary"
                      disabled={installing !== null}
                      onClick={() => void useGame(selected)}
                      data-testid="catalogue-use-game"
                    >
                      {t(productUseGameLabel)}
                      <ArrowRight
                        className="site-directional-icon"
                        aria-hidden="true"
                      />
                    </SiteButton>
                    <SiteButton
                      className="btn btn-outline"
                      onClick={() => openPreview(selected)}
                    >
                      {t("Preview")}
                    </SiteButton>
                  </div>
                  {installError && (
                    <p role="alert" className="catalogue-player-error">
                      {installError}
                    </p>
                  )}
                </div>
                <div className="product-preview">
                  <GamePreviewSurface
                    selection={{
                      kind: "published-demo",
                      catalogueId: selected.id,
                    }}
                    label={t("View {{name}}", { name: t(selected.title) })}
                    onOpen={() => openPreview(selected)}
                  >
                    <Cover game={selected} />
                  </GamePreviewSurface>
                </div>
              </div>
            </div>
          )}
          {(view === "demo" || view === "preview") && (
            <section className="catalogue-viewer-page">
              <div
                className={`catalogue-demo-shell ${view === "preview" ? "catalogue-full-preview" : ""}`}
                data-testid="marketing-native-demo"
              >
                {(view === "preview" ||
                  selected.id === "office-plot-twist") && (
                  <GamePreviewSurface
                    key={view + selected.id}
                    selection={{
                      kind: "published-demo",
                      catalogueId: selected.id,
                    }}
                    label={t(selected.title)}
                    initiallyOpen
                    primaryAction={
                      view === "preview"
                        ? {
                            label: t("Play demo"),
                            onClick: () => openDemo(selected),
                          }
                        : {
                            label: t(useGameLabel),
                            onClick: () => void useGame(selected),
                          }
                    }
                    quick={
                      view === "preview" && selected.id !== "office-plot-twist"
                    }
                    dismissOnOutside={false}
                  >
                    <Cover game={selected} />
                  </GamePreviewSurface>
                )}
                {view === "demo" && selected.id === "great-guessoff" && (
                  <GreatGuessOffDemo onClose={() => open(selected)} />
                )}
                {view === "demo" &&
                  selected.id !== "great-guessoff" &&
                  selected.id !== "office-plot-twist" && (
                    <CatalogueGameDemo
                      key={selected.id}
                      catalogueId={selected.id}
                      onClose={() => open(selected)}
                    />
                  )}
              </div>
              <div className="catalogue-viewer-details">
                <div className="button-row">
                  <SiteButton
                    className="btn btn-outline"
                    onClick={() => open(selected)}
                  >
                    <ArrowRight
                      className="site-directional-icon"
                      aria-hidden="true"
                      size={16}
                    />
                    {t("View game")}
                  </SiteButton>
                  <SiteButton
                    className="btn btn-primary"
                    onClick={() =>
                      view === "preview"
                        ? openDemo(selected)
                        : void useGame(selected)
                    }
                    disabled={installing !== null}
                  >
                    {t(view === "preview" ? "Play demo" : useGameLabel)}
                    <Play size={16} />
                  </SiteButton>
                </div>
              </div>
              {installError && (
                <p role="alert" className="catalogue-player-error">
                  {installError}
                </p>
              )}
            </section>
          )}
          {view === "how" && (
            <div className="wrap">
              <section className="page-intro">
                <h1 className="h1">{t("How it works")}</h1>
              </section>
              <HowToPlay />
              <div className="full-cta">
                <SiteButton
                  className="btn btn-primary"
                  onClick={() => openDemo()}
                >
                  {t("Try the free round")}
                </SiteButton>
              </div>
            </div>
          )}
          {view === "pricing" && <Pricing custom={() => go("custom")} />}
          {view === "custom" && (
            <section className="section wrap">
              <h1 className="h1">{t("Custom shows")}</h1>
              <p className="prose">
                {t(
                  "Bespoke questions, visual design and hosting support for celebrations, school events and teams. Tell us about your audience and the show you have in mind.",
                )}
              </p>
              <ContactForm />
            </section>
          )}
        </main>
        <footer className="site-footer">
          <div className="wrap footer-inner">
            <div className="footer-brand">
              <img src={asset("logo")} alt="Tadazz" />
            </div>
            <div className="footer-links">{nav}</div>
            <div className="footer-links">
              <SiteLink href="/studio/games">{t("My Games")}</SiteLink>
              <SiteLink href="/game">{t("Join a game")}</SiteLink>
              <SiteButton className="text-btn" onClick={() => go("custom")}>
                {t("Contact")}
              </SiteButton>
              <SiteButton className="text-btn" onClick={() => go("how")}>
                {t("Help")}
              </SiteButton>
              <SiteLink href="/?view=integrations">
                {t("AI integrations")}
              </SiteLink>
              <SiteLink href="/?view=support">{t("Support")}</SiteLink>
            </div>
          </div>
          <div className="wrap footer-bottom">
            <span>{t("© 2026 TADAZZ!")}</span>
            <LegalPolicyLinks policies={publishedLegalPolicies} localized />
            <ActivityPrivacyPreference className="footer-privacy-preference" />
          </div>
        </footer>
      </ReferenceCanvas>
    </InlineGamePreviewBoundary>
  )
}
