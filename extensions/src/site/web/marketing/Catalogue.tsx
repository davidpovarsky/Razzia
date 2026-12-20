import { SiteButton } from "../shared/SiteButton"
import { siteText as t } from "../../locales"
import { HoverDevTiltCard } from "../../components/HoverDevTiltCard"
import {
  ArrowRight,
  Play,
  Users,
  Sparkles,
  Brain,
  BookOpen,
  Image,
  BadgeCheck,
  Trophy,
  Heart,
  GraduationCap,
  Briefcase,
  Crown,
  Gamepad2,
  Tv,
  Diamond,
  PartyPopper,
  Flag,
  Search,
  type LucideIcon,
} from "lucide-react"
import { useState, type CSSProperties } from "react"
import { gamePreviewCover } from "./game-preview-covers"
import { gameOccasions } from "./game-occasions"
import { gameExperience, gameExperienceLabels } from "./game-experience"
import { isOriginalThemeId } from "../../../core/show-themes/original-theme-families"
import { GamePreviewSurface } from "../../components/game-preview/game-preview-surface"
import {
  publicDemoCatalogue,
  editableCatalogue,
  type PublicDemoMetadata,
} from "../../../core/show-library/public-demo-catalogue"

export const asset = (name: string) =>
  `/tadazz-design-reference/marketing-${name}.webp`

export const catalogue = editableCatalogue

export const galleryCatalogue: readonly PublicDemoMetadata[] = Object.freeze(
  publicDemoCatalogue.filter((game) =>
    gameOccasions.some((occasion) => occasion.games.includes(game.id)),
  ),
)

export type Game = PublicDemoMetadata

export function catalogueCountLabel(game: Pick<Game, "questionCount">) {
  return t("{{count}} questions", { count: game.questionCount })
}

const coverIcons: Record<string, LucideIcon | undefined> = {
  "great-guessoff": Sparkles,
  crowd: Users,
  quiz: Brain,
  story: BookOpen,
  picture: Image,
  truth: BadgeCheck,
  finale: Trophy,
  family: Heart,
  classroom: GraduationCap,
  team: Briefcase,
  "royal-quiz": Crown,
  "neon-arcade": Gamepad2,
  "retro-tv": Tv,
  "magic-storybook": BookOpen,
  "crystal-future": Diamond,
  "carnival-pop": PartyPopper,
  "sports-arena": Flag,
  "mystery-noir": Search,
}

export type CoverGame = Pick<
  Game,
  "id" | "themeId" | "title" | "coverUrl" | "gradient" | "accent"
>

export function Cover({ game }: { game: CoverGame }) {
  const Icon = coverIcons[game.id] ?? Sparkles
  const [failedPoster, setFailedPoster] = useState<string>()
  const nativePoster =
    failedPoster === game.id ? undefined : gamePreviewCover(game.id)
  const composedArtwork =
    Boolean(nativePoster) || isOriginalThemeId(game.themeId)

  return (
    <div
      className="game-cover catalogue-cover"
      data-catalogue-cover={game.id}
      data-native-poster={Boolean(nativePoster) || undefined}
      data-composed-artwork={composedArtwork || undefined}
      style={
        {
          background: game.gradient,
          "--catalogue-accent": game.accent,
        } as CSSProperties
      }
    >
      <img
        className="catalogue-cover-art"
        src={nativePoster ?? game.coverUrl}
        onError={nativePoster ? () => setFailedPoster(game.id) : undefined}
        alt=""
        loading="lazy"
        style={composedArtwork ? { opacity: 1 } : undefined}
      />
      {game.id === "around-the-world" && (
        <span className="world-poster-title" dir="auto">
          {t(game.title)}
        </span>
      )}
      {!composedArtwork && (
        <>
          <div className="catalogue-cover-shade" />
          <div className="catalogue-cover-orbit" aria-hidden="true" />
          <div className="catalogue-cover-emblem" aria-hidden="true">
            <Icon strokeWidth={1.4} />
          </div>
        </>
      )}
      {!composedArtwork && (
        <span className="catalogue-cover-brand" aria-hidden="true">
          TADAZZ!
        </span>
      )}
      {!composedArtwork && (
        <div className="cover-title" dir="auto">
          {t(game.title)}
        </div>
      )}
    </div>
  )
}

export function GameCard({
  game,
  open,
  preview,
  useGame,
  busy = false,
}: {
  game: Game
  open: () => void
  preview: () => void
  useGame?: () => void
  busy?: boolean
}) {
  const [active, setActive] = useState(false)

  return (
    <HoverDevTiltCard suspended={active}>
      <div className="catalogue-card-layout" data-catalogue-card={game.id}>
        <GamePreviewSurface
          selection={{ kind: "published-demo", catalogueId: game.id }}
          label={t("View {{name}}", { name: t(game.title) })}
          inlineTeaser
          onOpen={open}
          onActiveChange={setActive}
          showTrigger={false}
        >
          <Cover game={game} />
        </GamePreviewSurface>
        <div className="game-card-body">
          <div className="catalogue-card-intro">
            <h3 dir="auto">
              <SiteButton className="catalogue-title-link" onClick={open}>
                {t(game.title)}
              </SiteButton>
            </h3>
            <p className="catalogue-card-description" dir="auto">
              {game.subtitle && (
                <>
                  <strong>{t(game.subtitle)}</strong>{" "}
                </>
              )}
              {t(game.desc)}
            </p>
          </div>
          <div className="game-meta">
            <span data-game-experience={gameExperience(game)}>
              {t(gameExperienceLabels[gameExperience(game)])}
            </span>
            <span>{catalogueCountLabel(game)}</span>
            <span>
              {t("{{range}} min", { range: game.time.replace(" min", "") })}
            </span>
          </div>
          <div className="game-actions">
            <SiteButton
              className="link muted catalogue-preview-action"
              onClick={preview}
              data-catalogue-preview={game.id}
            >
              <Play size={15} />
              {t("Preview")}
            </SiteButton>
            <SiteButton
              className="link catalogue-use-action"
              onClick={useGame ?? open}
              disabled={busy}
              data-catalogue-open={game.id}
            >
              {t("Use this game")}
              <ArrowRight
                className="site-directional-icon"
                aria-hidden="true"
                size={15}
              />
            </SiteButton>
          </div>
        </div>
      </div>
    </HoverDevTiltCard>
  )
}
