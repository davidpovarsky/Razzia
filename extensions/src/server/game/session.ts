import {
  BIG12_DESIGN_ID,
  big12TributeTitle,
  projectBig12Timeline,
} from "../../core/big12-scene"
import { authoredCelebrationRound } from "../../core/celebration-round"
import { usesStaffPartyMotion } from "../../core/staff-scene-motion"
import { authoredPerfectPairRound } from "../../core/perfect-pair-scene"
import { isPerfectPairTheme } from "../../core/show-themes/perfect-pair-theme"
import { isAroundTheWorldTheme } from "../../core/show-themes/around-the-world"
// oxlint-disable eslint/max-params -- Preserve the existing explicit identity, revision, role and abort arguments at this adapter boundary.
import {
  buildLobbyDirectory,
  usesSavedLobbyDirectory,
  type DirectoryProjection,
} from "./public-directory"
import {
  extensionCommandSchema,
  isQuizExtrasV2,
  lobbyPresentationSchema,
  defaultLobbyPresentation,
  resolveSavedLobbyPresentation,
  type LobbyPresentation,
  normalizeLegacyStageLook,
  resolveStageLook,
  resolveSequenceAppearance,
  compositionSelectionKey,
  themeSelectionKey,
  type ActiveSceneData,
  type AnswerTimerSnapshot,
  type AnyQuizExtras,
  type ExtensionCommand,
  type ExtensionPhase,
  type ExtensionStateEnvelope,
  type PublicAnswerRecap,
  type PublicFullShowData,
  type PublicInterimResults,
  type PublicRankEntry,
  type RevealDistributionSnapshot,
  type SceneConfig,
  interludeMediaCompletionSource,
  interludeSafetyTimeoutMs,
  createShowThemeRegistry,
  type ShowThemeDefinition,
} from "../../core/index"
import {
  assignManual,
  assignRoundRobin,
  projectTeamScores,
  type PlayerScoreInfo,
  type TeamScoreProjection,
} from "../../gameplay/index"
import type { StudioShowCoordinator } from "./studio-show-coordinator"
import {
  projectApplicationComposition,
  publicApplicationCompositionMediaNames,
  type ApplicationCompositionAppearance,
} from "../../core/show-library/application-composition-pin"
import { celebrationGame } from "../../core/show-library/celebration-games"

export interface ExtensionSessionDelegate {
  getVoteCompletionReason?: () => "elapsed" | "manual" | "allAnswered" | null
  getFullShowData?: (projection?: DirectoryProjection) => PublicFullShowData
  endAnswerTimer?: () => boolean
  adjustAnswerTimer?: (
    questionIndex: number,
    remainingSeconds: number,
  ) => boolean
  getAnswerTimerSnapshot?: () => AnswerTimerSnapshot | null
  nextScreen?: () => boolean
  previousScreen?: () => boolean
  cancelActiveVote?: () => boolean
  reopenQuestion?: (questionIndex: number) => boolean
  skipQuestion?: (reason?: string) => boolean
  replayFromCheckpoint?: (questionIndex: number) => boolean
  endOrSkipInterlude?: (reason?: string) => boolean
  getHistory?: (questionIndex?: number) => unknown
  advanceTimelineScene?: (
    sceneId?: string,
    epoch?: number,
    timelineStepIndex?: number,
    mediaId?: string,
  ) => boolean
  previousTimelineScene?: () => boolean
  skipTimelineScene?: (
    sceneId?: string,
    epoch?: number,
    timelineStepIndex?: number,
  ) => boolean
  getLeaderboard?: () => Array<{ displayName: string; points: number }>
  getLastCompletedQuestionSummary?: () => PublicInterimResults | null
  getAnswerRecapSummary?: (
    scene: SceneConfig,
    timelineStepIndex: number,
  ) => PublicAnswerRecap | null
  canPrevious?: () => {
    can: boolean
    reason?: string
    willReopenQuestion?: boolean
    answersReceived?: number
  }
  isAcceptingAnswers?: () => boolean
  getAnswersCount?: () => number
  getParticipation?: () => { connected: number; answered: number }
  getPresentationLaunch?: () => {
    stage: "standby" | "opening" | "lobby" | "running" | "closing" | "closed"
    startedAt: number | null
  } | null
  pauseGame?: () => boolean
  resumeGame?: () => boolean
  getPauseSnapshot?: () => {
    paused: boolean
    remainingMs: number | null
    deadline: number | null
  }
}

export class ExtensionGameSession {
  readonly gameId: string
  readonly extras: AnyQuizExtras | null
  readonly themeDefinition: ShowThemeDefinition | null
  readonly themeDefinitions: readonly ShowThemeDefinition[]
  private readonly roomThemeDefinitions: ReadonlyMap<
    string,
    ShowThemeDefinition
  >
  private readonly roomCompositions: ReadonlyMap<
    string,
    ApplicationCompositionAppearance & { showTitle?: string }
  >
  private readonly compositionDefinitionJson: string | null
  private readonly publicCompositionDefinitionJson: string | null
  private readonly compositionTitle: string
  private readonly compositionMediaNames: ReadonlySet<string>

  private lobbyPresentation: LobbyPresentation | undefined
  private big12Timeline?: ReturnType<typeof projectBig12Timeline>
  private seq = 0
  private lastControlSnapshot?: { revision: number; seq: number }
  private epoch = 0
  private currentQuestionIndex = 0
  private phase: ExtensionPhase = "lobby"
  private startedAt = Date.now()
  private teamAssignments = new Map<string, string>()
  private readonly revealedMedia = new Set<string>()
  private lastHostMutation?: string
  private lastHostHistory?: string
  private readonly processedRequestIds = new Set<string>()
  private manualLeaderboardRequested = false
  private interludeAttempt = 0
  private interludePausedAt: number | null = null
  private responsesPausedAt: number | null = null
  private completedInterludeId: string | null = null
  private latestRevealDistribution: RevealDistributionSnapshot | null = null
  private viewingHistoryIndex: number | null = null
  private readonly storyTieChoices = new Map<string, number>()
  private delegate: ExtensionSessionDelegate | null = null
  private showCoordinator: StudioShowCoordinator | null = null

  constructor(
    gameId: string,
    extras: AnyQuizExtras | null,
    themeDefinition: ShowThemeDefinition | null = null,
    composition:
      (ApplicationCompositionAppearance & { showTitle?: string }) | null = null,
    resources?: {
      definitions: readonly ShowThemeDefinition[]
      compositions: ReadonlyMap<
        string,
        ApplicationCompositionAppearance & { showTitle?: string }
      >
    },
  ) {
    this.gameId = gameId
    const appearance = composition
      ? { registry: composition.registry, document: composition.document }
      : null
    this.compositionDefinitionJson = appearance
      ? JSON.stringify(appearance)
      : null
    this.publicCompositionDefinitionJson = appearance
      ? JSON.stringify(projectApplicationComposition(appearance, false))
      : null
    this.compositionTitle = composition?.showTitle?.slice(0, 240) ?? ""
    this.compositionMediaNames = new Set(
      appearance ? publicApplicationCompositionMediaNames(appearance) : [],
    )
    this.extras =
      extras && isQuizExtrasV2(extras)
        ? normalizeLegacyStageLook(extras)
        : extras
    this.themeDefinition = themeDefinition
      ? (createShowThemeRegistry([themeDefinition]).get(
          themeDefinition.id,
          themeDefinition.version,
        ) ?? null)
      : null
    const definitions = new Map(
      (resources?.definitions ?? []).map((entry) => [
        themeSelectionKey(entry),
        entry,
      ]),
    )

    if (this.themeDefinition) {
      definitions.set(
        themeSelectionKey(this.themeDefinition),
        this.themeDefinition,
      )
    }

    const registry = createShowThemeRegistry([...definitions.values()])

    this.themeDefinitions = [...definitions.values()].map((entry) => {
      const definition = registry.get(entry.id, entry.version)

      if (!definition) {
        throw new Error("Registered room theme definition must be available")
      }

      return definition
    })
    this.roomThemeDefinitions = new Map(
      this.themeDefinitions.map((entry) => [themeSelectionKey(entry), entry]),
    )
    this.roomCompositions = new Map(resources?.compositions ?? [])
  }

  setDelegate(delegate: ExtensionSessionDelegate | null): void {
    this.delegate = delegate
  }

  canViewCompositionMedia(name: string): boolean {
    return (
      this.compositionMediaNames.has(name) ||
      [...this.roomCompositions.values()].some((appearance) =>
        publicApplicationCompositionMediaNames(appearance).includes(name),
      )
    )
  }

  setShowCoordinator(coordinator: StudioShowCoordinator | null): void {
    this.showCoordinator = coordinator
  }

  get coordinator(): StudioShowCoordinator | null {
    return this.showCoordinator
  }

  get isEnabled(): boolean {
    return this.extras !== null
  }

  hasInterimResultsOptions(): boolean {
    return (
      (this.delegate?.getLastCompletedQuestionSummary?.()?.options.length ??
        0) > 0
    )
  }

  hasUnresolvedStoryTie(): boolean {
    const summary = this.delegate?.getLastCompletedQuestionSummary?.()

    return Boolean(summary?.isTie && (summary.winners?.length ?? 0) > 1)
  }

  get currentSeq(): number {
    return this.seq + (this.showCoordinator?.currentSeq ?? 0)
  }

  get currentEpoch(): number {
    if (this.showCoordinator) {
      return this.showCoordinator.currentEpoch
    }

    return this.epoch
  }

  get currentPhase(): ExtensionPhase {
    return this.phase
  }

  /** The same paused server clock used by every native result projection. */
  getResultPlaybackSnapshot() {
    return this.phase === "responses" ? this.sampleResultPlayback() : undefined
  }

  private sampleResultPlayback() {
    const sampledAt = Date.now()

    return {
      elapsedMs: Math.max(
        0,
        (this.responsesPausedAt ?? sampledAt) - this.startedAt,
      ),
      sampledAt,
    }
  }

  get isManualLeaderboardRequested(): boolean {
    return this.manualLeaderboardRequested
  }

  consumeManualLeaderboardRequest(): boolean {
    const was = this.manualLeaderboardRequested

    this.manualLeaderboardRequested = false

    return was
  }

  getCurrentQuestionId(): string | undefined {
    if (!this.extras?.questionIds) {
      return undefined
    }

    return this.extras.questionIds[this.currentQuestionIndex]
  }

  getQuestionId(questionIndex: number): string | undefined {
    return this.extras?.questionIds[questionIndex]
  }

  hasInterlude(questionIndex: number): boolean {
    if (!this.extras?.questionIds) {
      return false
    }

    const qId = this.extras.questionIds[questionIndex]

    if (!qId) {
      return false
    }

    return Boolean(this.extras.perQuestion[qId]?.interlude)
  }

  getInterludeAdvance(questionIndex: number): "auto" | "manual" | "onMediaEnd" {
    if (!this.extras?.questionIds) {
      return "manual"
    }

    const qId = this.extras.questionIds[questionIndex]

    if (!qId) {
      return "manual"
    }

    return this.extras.perQuestion[qId]?.interlude?.advance ?? "manual"
  }

  getInterludeDuration(questionIndex: number): number {
    if (!this.extras?.questionIds) {
      return 5000
    }

    const qId = this.extras.questionIds[questionIndex]

    if (!qId) {
      return 5000
    }

    const interlude = this.extras.perQuestion[qId]?.interlude

    return interlude ? interludeSafetyTimeoutMs(interlude) : 5000
  }

  private getInterludeId(): string {
    return `${this.getCurrentQuestionId() ?? ""}:${this.epoch}:${this.interludeAttempt}`
  }

  onInterludeStart(questionIndex: number): void {
    this.currentQuestionIndex = questionIndex
    this.phase = "interlude"
    this.interludeAttempt += 1
    this.interludePausedAt = null
    this.completedInterludeId = null
    this.seq += 1
    this.startedAt = Date.now()
    this.responsesPausedAt = null
  }

  onPresenceChanged(): void {
    this.seq += 1
  }

  onPlayerJoin(clientId: string): void {
    if (!this.extras?.teams.enabled) {
      return
    }

    // Auto-assign in lobby if not already assigned
    if (this.phase === "lobby" && !this.teamAssignments.has(clientId)) {
      const currentAssigned = Array.from(this.teamAssignments.keys())
      const allPlayers = [...currentAssigned, clientId]
      const newAssignments = assignRoundRobin(
        this.extras.teams.teams,
        allPlayers,
      )

      this.teamAssignments = newAssignments
    }
  }

  onPlayerKicked(clientId: string): void {
    this.teamAssignments.delete(clientId)
  }

  rebindPlayerClientId(oldClientId: string, newClientId: string): void {
    if (oldClientId === newClientId) {
      return
    }

    const assignedTeam = this.teamAssignments.get(oldClientId)

    if (assignedTeam !== undefined) {
      this.teamAssignments.delete(oldClientId)
      this.teamAssignments.set(newClientId, assignedTeam)
    }
  }

  onQuestionStart(questionIndex: number): void {
    this.epoch += 1
    this.currentQuestionIndex = questionIndex
    this.phase = "question"
    this.seq += 1
    this.startedAt = Date.now()
    this.responsesPausedAt = null
    this.manualLeaderboardRequested = false
    this.viewingHistoryIndex = null
  }

  onReplayCheckpoint(questionIndex: number): void {
    for (const questionId of this.extras?.questionIds.slice(questionIndex) ??
      []) {
      this.storyTieChoices.delete(questionId)
    }
    this.epoch += 1
    this.seq += 1
    this.currentQuestionIndex = questionIndex
    this.phase = "prepared"
    this.startedAt = Date.now()
    this.responsesPausedAt = null
    this.manualLeaderboardRequested = false
    this.latestRevealDistribution = null
    this.viewingHistoryIndex = null
  }

  setRevealDistribution(dist: RevealDistributionSnapshot | null): void {
    this.latestRevealDistribution = dist
    this.seq += 1
  }

  // Opening voting can change host authority without changing the question
  // phase. Clients discard equal-sequence snapshots, including a new revision.
  syncHostControlRevision(revision: number): void {
    const previous = this.lastControlSnapshot
    if (previous?.revision === revision && previous.seq === this.currentSeq) {
      return
    }
    if (
      previous &&
      previous.revision !== revision &&
      previous.seq === this.currentSeq
    ) {
      this.seq += 1
    }
    this.lastControlSnapshot = { revision, seq: this.currentSeq }
  }

  setPhase(phase: ExtensionPhase): void {
    if (this.phase === phase) {
      return
    }

    this.phase = phase
    this.seq += 1
    this.startedAt = Date.now()
    this.responsesPausedAt = null
  }

  getTeamAssignments(): Map<string, string> {
    return new Map(this.teamAssignments)
  }

  getTeamScores(players: PlayerScoreInfo[]): TeamScoreProjection[] {
    if (!this.extras?.teams.enabled) {
      return []
    }

    return projectTeamScores(
      this.extras.teams.teams,
      players,
      this.teamAssignments,
    )
  }

  getLobbyPresentation(): LobbyPresentation {
    if (this.lobbyPresentation) {
      return this.lobbyPresentation
    }

    const lobby =
      this.extras && isQuizExtrasV2(this.extras)
        ? this.extras.defaults.lobby
        : undefined

    return resolveSavedLobbyPresentation(
      lobby,
      usesSavedLobbyDirectory(this.extras)
        ? lobbyPresentationSchema.parse({})
        : defaultLobbyPresentation,
    )
  }

  setLobbyPresentation(presentation: LobbyPresentation) {
    this.lobbyPresentation = presentation
  }

  /**
   * Generates authoritative state snapshot for either 'manager' or 'player'.
   * Never leaks solutions or answers to players during question phase.
   */
  getStateSnapshot(
    forRole: "manager" | "player",
    players: PlayerScoreInfo[],
  ): ExtensionStateEnvelope {
    const questionId = this.getCurrentQuestionId()
    const questionExtras =
      questionId && this.extras?.perQuestion
        ? this.extras.perQuestion[questionId]
        : undefined

    const extrasPayload: Record<string, unknown> = {}
    const studio =
      this.extras && isQuizExtrasV2(this.extras) ? this.extras : undefined
    const activeIndex =
      !studio ||
      (this.phase === "lobby" && !this.showCoordinator?.isSceneActive())
        ? -1
        : (this.showCoordinator?.currentStep?.index ??
          studio.timeline.findIndex(
            (item) =>
              item.kind === "question" && item.questionId === questionId,
          ))
    const activeAppearance = studio
      ? resolveSequenceAppearance(studio.defaults, studio.timeline, activeIndex)
      : { selection: undefined, composition: undefined }
    const activePin = activeAppearance.composition
    const admittedComposition = activePin
      ? this.roomCompositions.get(compositionSelectionKey(activePin))
      : undefined
    const originalPin = studio?.defaults.showComposition
    const isOriginalComposition =
      activePin &&
      originalPin &&
      compositionSelectionKey(activePin) ===
        compositionSelectionKey(originalPin)
    const publicComposition =
      admittedComposition && forRole === "player"
        ? projectApplicationComposition(admittedComposition, false)
        : undefined
    const activeTheme =
      admittedComposition && !isOriginalComposition
        ? (publicComposition ?? admittedComposition).document.selection
        : activeAppearance.selection
    if (studio && activeIndex >= 0 && isPerfectPairTheme(activeTheme)) {
      const round = authoredPerfectPairRound(
        studio.timeline.slice(0, activeIndex).map((item) =>
          item.kind === "question" ? undefined : studio.scenes[item.sceneId],
        ),
      )
      if (round !== undefined) {
        extrasPayload.perfectPairRound = round
      }
    }

    const celebrationRound =
      studio && activeIndex >= 0
        ? authoredCelebrationRound(
            activeTheme?.id,
            studio.timeline
              .slice(0, activeIndex)
              .map((item) =>
                item.kind === "question"
                  ? undefined
                  : studio.scenes[item.sceneId],
              ),
          )
        : undefined

    if (celebrationRound !== undefined) {
      extrasPayload.celebrationRound = celebrationRound
    }

    const big12Presentation =
      studio && activeIndex >= 0 && activeTheme?.id === BIG12_DESIGN_ID
        ? (this.big12Timeline ??= projectBig12Timeline(
            studio.timeline.map((item) =>
              item.kind === "question"
                ? item
                : (studio.scenes[item.sceneId] ?? item),
            ),
          ))[activeIndex]
        : undefined
    if (big12Presentation?.round !== undefined) {
      extrasPayload.big12Round = big12Presentation.round
    }
    const activeDefaults = studio
      ? {
          ...studio.defaults,
          showTheme: activeTheme,
          showComposition: activePin,
          ...(activeTheme?.id !== studio.defaults.showTheme?.id ||
          activeTheme?.version !== studio.defaults.showTheme?.version
            ? { motionKit: undefined, stageLook: undefined }
            : {}),
        }
      : undefined

    if (
      this.extras &&
      isQuizExtrasV2(this.extras) &&
      resolveStageLook(activeDefaults) === "guess-off"
    ) {
      extrasPayload.stageLook = "guess-off"
    }

    const installed = activeTheme
      ? this.roomThemeDefinitions.get(themeSelectionKey(activeTheme))
      : undefined

    if (installed) {
      extrasPayload.themeDefinitionJson = JSON.stringify(installed)
    }

    const activeComposition = admittedComposition
    const original = isOriginalComposition
    let compositionJson: string | null | undefined = null

    if (activeComposition) {
      const compositionView =
        forRole === "manager"
          ? {
              registry: activeComposition.registry,
              document: activeComposition.document,
            }
          : publicComposition

      compositionJson = JSON.stringify(compositionView)
    } else if (original) {
      compositionJson =
        forRole === "manager"
          ? this.compositionDefinitionJson
          : this.publicCompositionDefinitionJson
    }

    if (compositionJson) {
      extrasPayload.applicationCompositionJson = compositionJson
      extrasPayload.applicationCompositionTitle =
        activeComposition?.showTitle ?? this.compositionTitle
    } else if (activePin) {
      extrasPayload.applicationCompositionUnavailable = true
    }

    const launch = this.delegate?.getPresentationLaunch?.()

    if (launch) {
      extrasPayload.presentationLaunch = launch
    }

    // Public aggregate only; host roster identities/contacts remain private.
    if (this.delegate?.getParticipation) {
      extrasPayload.participation = this.delegate.getParticipation()
    }

    // Names/table assignments only; private contacts remain outside public snapshots.
    const lobbyPolicy = this.getLobbyPresentation()
    extrasPayload.lobbyFullShow = buildLobbyDirectory(
      this.extras,
      (projection) => this.delegate?.getFullShowData?.(projection),
      lobbyPolicy,
    )

    if (forRole === "manager") {
      if (
        studio &&
        (activeTheme?.id === "yhs-atelier" ||
          activeTheme?.id === "office-plot-twist-atelier")
      ) {
        extrasPayload.hostPortraits = studio.timeline
          .flatMap((step) =>
            step.kind === "question"
              ? (studio.perQuestion[step.questionId]?.answerVisuals ?? [])
                  .filter((v) => v.display !== "text")
                  .map((v) => v.url)
              : [],
          )
          .slice(0, 60)
      }
      extrasPayload.hostLobbyPresentation = lobbyPolicy
      // Only the host may browse saved audio references during the current room.
      extrasPayload.hostAudioLibrary =
        this.extras?.mediaCatalog?.filter((item) => item.type === "audio") ?? []
    }

    // Team scores and assignments
    if (this.extras?.teams.enabled) {
      extrasPayload.teamScores = this.getTeamScores(players)
      extrasPayload.teams = {
        enabled: true,
        teams: this.extras.teams.teams,
        assignments: Object.fromEntries(this.teamAssignments),
      }
    }

    // Audio cues
    extrasPayload.voteCompletionReason =
      this.delegate?.getVoteCompletionReason?.() ?? null

    if (this.extras?.audio) {
      extrasPayload.audio = this.extras.audio
    }

    // Current question visuals & reveal
    if (questionExtras) {
      const isMediaRevealed = questionId
        ? this.revealedMedia.has(questionId)
        : false

      if (questionExtras.reveal) {
        const canViewReveal =
          forRole === "manager" || questionExtras.reveal.audience === "all"

        if (canViewReveal) {
          extrasPayload.reveal = {
            ...questionExtras.reveal,
            isRevealed: isMediaRevealed,
          }
        }
      }

      // Safe answer visuals (alt and URL; answers strings stay in base question)
      if (questionExtras.answerVisuals) {
        extrasPayload.answerVisuals = questionExtras.answerVisuals
      }

      // Question stage entrance animation & 4-slot stage animations
      if (questionExtras.questionEntrance) {
        extrasPayload.questionEntrance = questionExtras.questionEntrance
      }

      if (questionExtras.stageAnimations) {
        extrasPayload.stageAnimations = questionExtras.stageAnimations
      }

      if (questionExtras.questionDecoration) {
        extrasPayload.questionDecoration = questionExtras.questionDecoration
      }

      // Per-card background & audio cues
      if (questionExtras.background) {
        extrasPayload.cardBackground = questionExtras.background
      }

      if (questionExtras.audioCues) {
        extrasPayload.cardAudioCues = questionExtras.audioCues
      }

      if (questionExtras.themeOverrides) {
        extrasPayload.themeOverrides = questionExtras.themeOverrides
      }

      // Interlude
      if (this.phase === "interlude" && questionExtras.interlude) {
        extrasPayload.interlude = questionExtras.interlude
        extrasPayload.interludeId = this.getInterludeId()
        extrasPayload.sceneElapsedMs = Math.max(
          0,
          (this.interludePausedAt ?? Date.now()) - this.startedAt,
        )

        if (questionExtras.interlude.song) {
          extrasPayload.sceneAudio = {
            mode: "custom",
            volume: 0.8,
            loop: false,
            ...questionExtras.interlude.song,
          }
        }

        if (questionExtras.interlude.background) {
          extrasPayload.cardBackground = questionExtras.interlude.background
        }
      }
    }

    // Studio V2 timeline & scene payload
    if (this.extras && isQuizExtrasV2(this.extras)) {
      const publicDefaults = { ...this.extras.defaults, ...activeDefaults }
      delete publicDefaults.lobby
      extrasPayload.defaults = publicDefaults

      if (this.showCoordinator) {
        const activeStepEnvelope =
          this.showCoordinator.getAuthoritativeStepEnvelope(forRole)
        extrasPayload.activeTimelineStep = activeStepEnvelope
        const currentScene = this.showCoordinator.currentScene
        extrasPayload.currentScene =
          currentScene?.kind === "transition" && big12Presentation?.role
            ? {
                ...currentScene,
                big12Role: big12Presentation.role,
                ...(big12Presentation.role === "round"
                  ? { round: big12Presentation.round }
                  : {}),
                ...(big12Presentation.role === "tribute"
                  ? { title: big12TributeTitle(currentScene.title) }
                  : {}),
              }
            : currentScene

        if (this.showCoordinator.isSceneActive()) {
          extrasPayload.sceneElapsedMs =
            this.showCoordinator.getSceneElapsedMs()

          if (activeStepEnvelope?.startedAt) {
            this.startedAt = activeStepEnvelope.startedAt
          }

          const activeScene = this.showCoordinator.currentScene

          if (activeScene) {
            delete extrasPayload.cardAudioCues

            if (activeScene.themeOverrides) {
              extrasPayload.themeOverrides = activeScene.themeOverrides
            } else {
              delete extrasPayload.themeOverrides
            }

            if ("background" in activeScene && activeScene.background) {
              extrasPayload.cardBackground = activeScene.background
            } else {
              delete extrasPayload.cardBackground
            }

            if ("audio" in activeScene && activeScene.audio) {
              extrasPayload.sceneAudio = activeScene.audio
            }

            if (
              "stageAnimations" in activeScene &&
              activeScene.stageAnimations
            ) {
              extrasPayload.stageAnimations = activeScene.stageAnimations
            } else {
              delete extrasPayload.stageAnimations
              delete extrasPayload.questionEntrance
            }
          }

          const { currentStep } = this.showCoordinator
          const stepKind = currentStep?.item.kind

          const familyWinner =
            stepKind === "closing" && activeTheme?.id === "family-mixup"

          const celebration = celebrationGame(activeTheme?.id ?? "")
          const remaining = currentStep
            ? this.extras.timeline.slice(currentStep.index + 1)
            : []
          const afterLastQuestion = !remaining.some(
            (item) => item.kind === "question",
          )
          const staffMotion = usesStaffPartyMotion(activeTheme)
          const celebrationWinner =
            (Boolean(celebration) || staffMotion) &&
            afterLastQuestion &&
            activeScene?.kind === "animation" &&
            activeScene.preset === "grand-finale"

          // This design's authored closing is its winner screen, so it needs the
          // final scores as soon as it opens.
          const worldWinner =
            stepKind === "closing" &&
            afterLastQuestion &&
            isAroundTheWorldTheme(activeTheme)

          if (
            stepKind === "leaderboard" ||
            familyWinner ||
            worldWinner ||
            celebrationWinner
          ) {
            const rawEntries = this.delegate?.getLeaderboard?.() ?? []
            const sorted = [...rawEntries].sort((a, b) => b.points - a.points)
            const visibleRanks =
              activeTheme?.id === "family-mixup" ||
              worldWinner ||
              celebrationWinner
                ? sorted
                : sorted.slice(0, 10)
            const entries: PublicRankEntry[] = visibleRanks.map((e, idx) => ({
              rank: idx + 1,
              displayName: e.displayName,
              points: e.points,
            }))
            const isFinal =
              familyWinner ||
              worldWinner ||
              celebrationWinner ||
              (currentStep !== null &&
                (!celebration || afterLastQuestion) &&
                !remaining.some((item) => item.kind === "leaderboard"))
            const activeSceneData: ActiveSceneData = {
              leaderboard: {
                entries,
                isFinal,
                ...(celebration && stepKind === "leaderboard"
                  ? { revealFromRank: isFinal ? 3 : 5 }
                  : {}),
              },
            }

            extrasPayload.activeSceneData = activeSceneData
          } else if (stepKind === "interimResults") {
            const summary =
              this.delegate?.getLastCompletedQuestionSummary?.() ?? null
            const candidates = summary?.isTie
              ? summary.options.filter((option) =>
                  (summary.winners ?? []).includes(option.answerIndex ?? -1),
                )
              : []
            const chosen = summary?.sourceQuestionId
              ? this.storyTieChoices.get(summary.sourceQuestionId)
              : undefined
            const activeSceneData: ActiveSceneData = {
              interimResults: summary,
              fullShow: {
                isLive: true,
                tieCandidates: candidates,
                tieResolvedIndex:
                  chosen === undefined
                    ? null
                    : candidates.findIndex(
                        (option) => option.answerIndex === chosen,
                      ),
              },
            }

            extrasPayload.activeSceneData = activeSceneData
          } else if (
            (stepKind === "answerRecap" || stepKind === "animation") &&
            activeScene
          ) {
            const recap =
              this.delegate?.getAnswerRecapSummary?.(
                activeScene,
                currentStep?.index ?? 0,
              ) ?? null

            if (recap) {
              for (const item of recap.items) {
                const chosen = this.storyTieChoices.get(item.questionId)

                if (chosen !== undefined) {
                  item.winningOptions = item.winningOptions.filter(
                    (option) => option.answerIndex === chosen,
                  )
                }
              }
            }

            const summary =
              this.delegate?.getLastCompletedQuestionSummary?.() ?? null
            const candidates = summary?.isTie
              ? summary.options.filter((option) =>
                  (summary.winners ?? []).includes(option.answerIndex ?? -1),
                )
              : []
            const tieChoice = summary?.sourceQuestionId
              ? this.storyTieChoices.get(summary.sourceQuestionId)
              : undefined
            const activeSceneData: ActiveSceneData = {
              answerRecap: recap,
              ...(stepKind === "animation"
                ? {
                    interimResults:
                      this.delegate?.getLastCompletedQuestionSummary?.() ??
                      null,
                    fullShow: {
                      ...this.delegate?.getFullShowData?.(),
                      isLive: true,
                      tieCandidates: candidates,
                      tieResolvedIndex:
                        tieChoice === undefined
                          ? null
                          : candidates.findIndex(
                              (option) => option.answerIndex === tieChoice,
                            ),
                    },
                  }
                : {}),
            }

            extrasPayload.activeSceneData = activeSceneData
          }
        }
      }

      if (forRole === "manager") {
        extrasPayload.timeline = this.extras.timeline
        extrasPayload.scenes = this.extras.scenes
        extrasPayload.defaults = activeDefaults
      }
    }

    // Manager-only reveal distribution and history snapshot
    if (forRole === "manager") {
      // Private receipts survive a missed callback. Votes and ordinary sequence
      // changes are never evidence that a particular host command succeeded.
      if (this.lastHostMutation) {
        extrasPayload.hostMutationReceipt = this.lastHostMutation
      }

      if (this.lastHostHistory) {
        extrasPayload.hostHistoryReceipt = this.lastHostHistory
      }

      if (this.latestRevealDistribution) {
        extrasPayload.revealDistribution = this.latestRevealDistribution
      }

      if (this.viewingHistoryIndex !== null) {
        extrasPayload.viewingHistory = {
          index: this.viewingHistoryIndex,
          data: this.delegate?.getHistory?.(this.viewingHistoryIndex) ?? null,
        }
      }

      const prevCheck = this.delegate?.canPrevious?.() ??
        this.showCoordinator?.canPrevious() ?? { can: false }

      extrasPayload.canPrevious = prevCheck.can

      if (prevCheck.reason) {
        extrasPayload.previousReason = prevCheck.reason
      }

      if (typeof prevCheck.willReopenQuestion === "boolean") {
        extrasPayload.willReopenQuestion = prevCheck.willReopenQuestion
      }

      if (typeof prevCheck.answersReceived === "number") {
        extrasPayload.answersReceived = prevCheck.answersReceived
      }
    }

    const effectivePhase = this.showCoordinator?.isSceneActive()
      ? "scene"
      : this.phase

    const effectiveEpoch = this.showCoordinator
      ? this.showCoordinator.currentEpoch
      : this.epoch

    const effectiveSeq = this.seq + (this.showCoordinator?.currentSeq ?? 0)
    const pauseState = this.showCoordinator?.isSceneActive()
      ? this.showCoordinator.getPauseSnapshot()
      : (this.delegate?.getPauseSnapshot?.() ?? {
          paused: false,
          remainingMs: null,
          deadline: null,
        })

    const answerTimer =
      effectivePhase === "question"
        ? this.delegate?.getAnswerTimerSnapshot?.()
        : null
    if (answerTimer) {
      extrasPayload.answerTimer = answerTimer
    }

    if (effectivePhase === "responses") {
      extrasPayload.resultPlayback = this.sampleResultPlayback()
    }

    return {
      v: 1,
      gameId: this.gameId,
      seq: effectiveSeq,
      epoch: effectiveEpoch,
      questionId: this.showCoordinator?.isSceneActive()
        ? undefined
        : questionId,
      phase: effectivePhase,
      startedAt: this.startedAt,
      pause: {
        ...pauseState,
        phase: effectivePhase,
        epoch: effectiveEpoch,
      },
      extras: extrasPayload,
    }
  }

  hasProcessedHostRequest(requestId: string): boolean {
    return this.processedRequestIds.has(requestId)
  }

  /**
   * Processes manager command with authentication, deduplication, and phase validation.
   */
  handleCommand(
    rawCommand: unknown,
    isManager: boolean,
    isLobby = this.phase === "lobby",
  ): {
    success: boolean
    deduplicated?: boolean
    action?: string
    history?: unknown
  } {
    if (!isManager) {
      throw new Error("errors:auth.unauthorized")
    }

    const parsed = extensionCommandSchema.safeParse(rawCommand)

    if (!parsed.success) {
      throw new Error(
        `errors:extensions.invalidCommand: ${JSON.stringify(parsed.error.issues)}`,
      )
    }

    const command: ExtensionCommand = parsed.data

    if (command.gameId !== this.gameId) {
      throw new Error("errors:extensions.gameIdMismatch")
    }

    // Epoch validation if payload specifies epoch
    const payloadEpoch = (command.payload as { epoch?: unknown }).epoch

    if (
      typeof payloadEpoch === "number" &&
      payloadEpoch !== this.currentEpoch
    ) {
      throw new Error("errors:extensions.staleEpoch")
    }

    // Deduplication by requestId
    if (this.processedRequestIds.has(command.requestId)) {
      return { success: true, deduplicated: true, action: command.action }
    }

    const pauseState = this.showCoordinator?.isSceneActive()
      ? this.showCoordinator.getPauseSnapshot()
      : this.delegate?.getPauseSnapshot?.()

    if (
      pauseState?.paused &&
      command.action !== "RESUME_GAME" &&
      command.action !== "ADJUST_ANSWER_TIMER"
    ) {
      throw new Error("errors:extensions.gamePaused")
    }

    switch (command.action) {
      case "PAUSE_GAME": {
        const ok = this.delegate?.pauseGame?.() ?? false

        if (!ok) {
          throw new Error("errors:extensions.pauseFailed")
        }

        if (
          this.phase === "interlude" &&
          !this.showCoordinator?.isSceneActive()
        ) {
          this.interludePausedAt = Date.now()
        }

        if (this.phase === "responses") {
          this.responsesPausedAt = Date.now()
        }

        this.seq += 1

        break
      }

      case "RESUME_GAME": {
        const ok = this.delegate?.resumeGame?.() ?? false

        if (!ok) {
          throw new Error("errors:extensions.resumeFailed")
        }

        if (this.phase === "responses" && this.responsesPausedAt !== null) {
          this.startedAt += Date.now() - this.responsesPausedAt
          this.responsesPausedAt = null
        }

        if (this.phase === "interlude" && this.interludePausedAt !== null) {
          this.startedAt += Date.now() - this.interludePausedAt
          this.interludePausedAt = null
        }

        this.seq += 1

        break
      }

      case "RESOLVE_STORY_TIE": {
        const scene = this.showCoordinator?.currentScene
        const summary = this.delegate?.getLastCompletedQuestionSummary?.()

        if (
          !(
            scene?.kind === "interimResults" ||
            (scene?.kind === "animation" && scene.preset === "tie-break")
          ) ||
          !summary?.isTie ||
          !summary.sourceQuestionId ||
          !(summary.winners ?? []).includes(command.payload.answerIndex)
        ) {
          throw new Error("errors:extensions.invalidCommand")
        }

        this.storyTieChoices.set(
          summary.sourceQuestionId,
          command.payload.answerIndex,
        )
        this.seq += 1

        break
      }

      case "ASSIGN_TEAM": {
        if (!isLobby) {
          throw new Error("errors:extensions.teamAssignmentOnlyInLobby")
        }

        if (!this.extras?.teams.enabled) {
          throw new Error("errors:extensions.teamsDisabled")
        }

        this.teamAssignments = assignManual({
          teams: this.extras.teams.teams,
          currentAssignments: this.teamAssignments,
          clientId: command.payload.clientId,
          teamId: command.payload.teamId,
        })

        this.seq += 1

        break
      }

      case "REVEAL_MEDIA": {
        const qId = command.payload.questionId ?? this.getCurrentQuestionId()

        if (qId) {
          this.revealedMedia.add(qId)
          this.seq += 1
        }

        break
      }

      case "SHOW_LEADERBOARD": {
        this.manualLeaderboardRequested = true

        break
      }

      case "SKIP_INTERLUDE": {
        if (this.phase === "interlude") {
          this.delegate?.endOrSkipInterlude?.("manual")
          this.seq += 1
        }

        break
      }

      case "END_OR_SKIP_INTERLUDE": {
        if (this.phase !== "interlude") {
          return { success: true, deduplicated: true, action: command.action }
        }

        const interludeId = this.getInterludeId()

        if (this.completedInterludeId === interludeId) {
          return { success: true, deduplicated: true, action: command.action }
        }

        if (command.payload.reason === "ended") {
          const qId = this.getCurrentQuestionId()
          const interlude = qId
            ? this.extras?.perQuestion[qId]?.interlude
            : undefined
          const media = interludeMediaCompletionSource(interlude)

          if (
            command.payload.epoch === undefined ||
            command.payload.interludeId !== interludeId ||
            interlude?.advance !== "onMediaEnd" ||
            !media ||
            media.loop ||
            media.mediaId !== command.payload.mediaId
          ) {
            return { success: true, deduplicated: true, action: command.action }
          }
        }

        const ok =
          this.delegate?.endOrSkipInterlude?.(command.payload.reason) ?? false

        if (!ok) {
          throw new Error("errors:extensions.interludeAdvanceFailed")
        }

        this.completedInterludeId = interludeId
        this.seq += 1

        break
      }

      case "ADJUST_ANSWER_TIMER": {
        if (
          this.phase !== "question" ||
          this.showCoordinator?.isSceneActive()
        ) {
          throw new Error("errors:extensions.cannotEndTimerOutsideAnswerPhase")
        }

        const { questionIndex, remainingSeconds } = command.payload
        if (
          !this.delegate?.adjustAnswerTimer?.(questionIndex, remainingSeconds)
        ) {
          throw new Error("errors:extensions.endTimerFailed")
        }

        this.seq += 1
        break
      }

      case "END_ANSWER_TIMER": {
        if (this.phase !== "question") {
          throw new Error("errors:extensions.cannotEndTimerOutsideAnswerPhase")
        }

        const ok = this.delegate?.endAnswerTimer?.() ?? false

        if (!ok) {
          throw new Error("errors:extensions.endTimerFailed")
        }

        this.seq += 1

        break
      }

      case "NEXT_SCREEN": {
        const currentPhase = this.showCoordinator?.isSceneActive()
          ? "scene"
          : this.phase

        if (currentPhase === "question") {
          throw new Error("errors:extensions.cannotNextScreenDuringAnswers")
        }

        if (this.showCoordinator?.isSceneActive()) {
          const ok = this.delegate?.advanceTimelineScene?.() ?? false

          if (!ok) {
            throw new Error("errors:extensions.sceneAdvanceFailed")
          }

          this.seq += 1

          break
        }

        const ok = this.delegate?.nextScreen?.() ?? false

        if (!ok) {
          throw new Error("errors:extensions.nextScreenFailed")
        }

        this.seq += 1

        break
      }

      case "PREVIOUS_SCREEN": {
        const isAccepting = this.delegate?.isAcceptingAnswers?.() ?? false
        const answersCount = this.delegate?.getAnswersCount?.() ?? 0
        const confirmed = Boolean(
          // oxlint-disable-next-line typescript/no-unnecessary-condition -- Preserve the runtime guard for absent legacy command payloads.
          (command.payload as { confirmed?: boolean })?.confirmed,
        )

        if (isAccepting && answersCount > 0 && !confirmed) {
          throw new Error(
            "errors:extensions.previousScreenConfirmationRequired",
          )
        }

        if (isAccepting) {
          this.delegate?.cancelActiveVote?.()
        }

        if (this.showCoordinator?.isSceneActive()) {
          const ok = this.delegate?.previousTimelineScene?.() ?? false

          if (!ok) {
            throw new Error("errors:extensions.scenePreviousFailed")
          }

          this.seq += 1

          break
        }

        const ok = this.delegate?.previousScreen?.() ?? false

        if (!ok) {
          throw new Error("errors:extensions.previousScreenFailed")
        }

        this.seq += 1

        break
      }

      case "ADVANCE_TIMELINE_SCENE": {
        const mediaEnded = command.payload.reason === "mediaEnded"

        if (
          mediaEnded &&
          (command.payload.epoch === undefined ||
            command.payload.timelineStepIndex === undefined ||
            !command.payload.sceneId ||
            !command.payload.mediaId)
        ) {
          return { success: true, deduplicated: true, action: command.action }
        }

        const ok =
          this.delegate?.advanceTimelineScene?.(
            command.payload.sceneId,
            command.payload.epoch,
            command.payload.timelineStepIndex,
            mediaEnded ? command.payload.mediaId : undefined,
          ) ?? false

        if (!ok) {
          if (command.payload.reason === "mediaEnded") {
            return { success: true, deduplicated: true, action: command.action }
          }

          throw new Error("errors:extensions.sceneAdvanceFailed")
        }

        this.seq += 1

        break
      }

      case "SKIP_TIMELINE_SCENE": {
        // Media completion is handled only by the identity-checked advance path.
        if (command.payload.reason === "mediaEnded") {
          return { success: true, deduplicated: true, action: command.action }
        }

        const ok =
          this.delegate?.skipTimelineScene?.(
            command.payload.sceneId,
            command.payload.epoch,
            command.payload.timelineStepIndex,
          ) ?? false

        if (!ok) {
          throw new Error("errors:extensions.sceneSkipFailed")
        }

        this.seq += 1

        break
      }

      case "JUMP_TIMELINE": {
        const ok = this.showCoordinator?.jumpToStep(
          command.payload.stepIndex,
          command.payload.fromIndex,
          () => {
            this.delegate?.cancelActiveVote?.()
            this.latestRevealDistribution = null
            this.viewingHistoryIndex = null
          },
        )

        if (!ok) {
          throw new Error("errors:extensions.sceneSkipFailed")
        }

        this.seq += 1

        break
      }

      case "SKIP_QUESTION": {
        if (this.phase === "responses" || this.phase === "leaderboard") {
          throw new Error("errors:extensions.cannotSkipScoredQuestion")
        }

        const ok =
          this.delegate?.skipQuestion?.(command.payload.reason) ?? false

        if (!ok) {
          throw new Error("errors:extensions.skipQuestionFailed")
        }

        this.seq += 1

        break
      }

      case "VIEW_HISTORY": {
        this.viewingHistoryIndex = command.payload.questionIndex ?? null
        this.seq += 1

        const historyData = this.delegate?.getHistory?.(
          command.payload.questionIndex,
        )

        this.processedRequestIds.add(command.requestId)
        this.lastHostHistory = command.requestId

        return {
          success: true,
          action: command.action,
          history: historyData,
        }
      }

      case "REPLAY_FROM_CHECKPOINT": {
        const ok =
          this.delegate?.replayFromCheckpoint?.(
            command.payload.questionIndex,
          ) ?? false

        if (!ok) {
          throw new Error("errors:extensions.invalidCheckpoint")
        }

        this.seq += 1

        break
      }
    }

    this.processedRequestIds.add(command.requestId)
    this.lastHostMutation = command.requestId

    return { success: true, action: command.action }
  }
}
