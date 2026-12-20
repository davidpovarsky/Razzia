import { updateRoomLaunchResumability } from "../room-launch-affinity"
// oxlint-disable typescript/no-unnecessary-condition -- Keep runtime guards for sparse legacy maps, optional browser APIs, and asynchronous snapshots; indexed types are optimistic without noUncheckedIndexedAccess.
import {
  reserveBilledGame,
  startBilledGame,
  admitBilledParticipant,
  admitBilledPhone,
  finishBilledPhone,
} from "@razzia/socket/services/billing"
import {
  createDefaultGameSettings,
  EVENTS,
  SESSION_ROLES,
} from "@razzia/common/constants"
import {
  type GameSettings,
  type Player,
  type Quizz,
  type QuizzMode,
} from "@razzia/common/types/game"
import type { Server, Socket } from "@razzia/common/types/game/socket"
import {
  STATUS,
  type Status,
  type StatusDataMap,
} from "@razzia/common/types/game/status"
import {
  generateRosterPlayerId,
  createDefaultQuizExtrasV2,
  computeCanonicalBaseDigest,
  RAZZIA_THEME_ID,
  hasThemeSequence,
  isQuizExtrasV2,
  type AnswerTimerSnapshot,
  type HostPresenceSnapshot,
  type ExtensionStateEnvelope,
  type LobbyPresentation,
  type RevealDistributionSnapshot,
  type RosterParticipant,
} from "@razzia/extensions/core"
import {
  ExtensionGameSession,
  GameRoster,
  GamePhoneController,
  isPhoneLifecycleV2Adopted,
  allowsNativePhoneMutation,
  createShowRoundHooks,
  createSessionDelegate,
  createAuthoredCoordinator,
  sendSessionSnapshot,
  isCreatingWorldsProgram,
  allowsTemporaryGuests,
  sanitizeAudienceStatus,
  canViewReferencedMedia,
  syncSessionStatus,
  broadcastSessionSnapshot,
  connectAudience,
  PresentationLaunch,
  readSidecar,
  type StudioShowCoordinator,
} from "@razzia/extensions/server"
import {
  accountsEnabled,
  activeAccount,
  withAccountSync,
} from "@razzia/socket/services/account-scope"
import { getPath, saveResult } from "@razzia/socket/services/config"
import {
  readHostTimerSettings,
  writeHostTimerSettings,
  type HostTimerIdentity,
} from "./host-timer-settings"
import {
  admitRoomThemeSequence,
  installedThemeForSelection,
  publishedCompositionForPin,
} from "@razzia/socket/services/theme-installation"
import { CooldownTimer } from "@razzia/socket/services/game/cooldown-timer"
import { PlayerManager } from "@razzia/socket/services/game/player-manager"
import { RoundManager } from "@razzia/socket/services/game/round-manager"
import Registry from "@razzia/socket/services/registry"
import {
  resolvePublicDialNumber,
  resolveSharedDialNumber,
} from "./pilot-dial-target"
import { createInviteCode } from "@razzia/socket/utils/game"
import { createNickname } from "@razzia/socket/utils/nickname"
import { SECOND_MS } from "@razzia/socket/utils/sleep"
import { getClientId } from "@razzia/socket/utils/socket"
import { v7 as uuid } from "uuid"
import type {
  ActivityEventInput,
  ActivityEventName,
} from "@razzia/common/types/activity"
import { recordActivity } from "../activity-runtime"
import { markPhoneRoomClosed, recordPhoneActivity } from "../activity-phone"
import {
  classifyActivityActor,
  parseActivityActorConfig,
} from "../activity-privacy"

const registry = Registry.getInstance()

const MANAGER_GRACE_SECONDS = 30

const fencedHostActions = new Set([
  "NEXT_SCREEN",
  "PREVIOUS_SCREEN",
  "SKIP_QUESTION",
  "JUMP_TIMELINE",
  "REPLAY_FROM_CHECKPOINT",
  "SKIP_TIMELINE_SCENE",
  "SKIP_INTERLUDE",
  "END_ANSWER_TIMER",
  "ADJUST_ANSWER_TIMER",
  "PAUSE_GAME",
  "RESUME_GAME",
])

function mustFenceHostAction(action: string, payload: unknown) {
  // Media-completion callbacks already require a matching scene/interlude
  // identity and epoch at the engine. Neither projector nor host callback may
  // accidentally complete a successor scene.
  return (
    fencedHostActions.has(action) ||
    (action === "END_OR_SKIP_INTERLUDE" &&
      (payload as { reason?: unknown } | null)?.reason !== "ended")
  )
}

class Game {
  private persistedLaunchResumability: boolean | undefined
  readonly gameId: string
  readonly inviteCode: string
  readonly gameMode: QuizzMode

  private _settings: GameSettings = createDefaultGameSettings()
  private readonly authoredEndOnAllAnswered: boolean | undefined
  private _locked = false

  private readonly io: Server
  private readonly _manager: {
    id: string
    clientId: string
    connected: boolean
  }
  private readonly managerSockets = new Set<string>()
  private controlRevision = 0
  private controlSignature: string | undefined
  private publishedControlRevision: number | undefined
  private mutationReceiptSocketId: string | undefined
  private historyReceiptSocketId: string | undefined
  private readonly playerManager: PlayerManager
  private readonly round: RoundManager
  private readonly quizz: Quizz
  private readonly cooldown: CooldownTimer
  private readonly extensionSession: ExtensionGameSession | null
  private readonly showCoordinator: StudioShowCoordinator | null = null
  private readonly isCreatingWorldsShow: boolean
  private readonly hasMixedThemes: boolean
  private readonly presentationLaunch: PresentationLaunch | null
  private completedAuthoredOutro = false
  private readonly temporaryGuestsAllowed: boolean
  private lastCompletedDistribution: RevealDistributionSnapshot | null = null
  private managerGraceTimer: NodeJS.Timeout | null = null
  private answerPresenceTask: ReturnType<typeof setImmediate> | null = null
  private finishedPresenceTask: ReturnType<typeof setImmediate> | null = null
  private finishedPresenceFrame: {
    session: ExtensionGameSession
    gameId: string
    phase: ExtensionStateEnvelope["phase"]
    epoch: number
    seq: number
    projectSnapshot: () => ExtensionStateEnvelope
    recipients: string[]
  } | null = null

  private lastBroadcastStatus: {
    name: Status
    data: StatusDataMap[Status]
  } | null = null
  private managerStatus: {
    name: Status
    data: StatusDataMap[Status]
  } | null = null
  private playerStatus = new Map<
    string,
    { name: Status; data: StatusDataMap[Status] }
  >()
  private readonly spectatorSocketIds = new Set<string>()

  private readonly phone: GamePhoneController
  private readonly roster: GameRoster
  readonly contentOwnerId: string
  readonly managedClientId?: string
  readonly sourceQuizId?: string
  readonly billingMode: "live" | "practice"
  private readonly activityCreatedAt = Date.now()
  private activityStartedAt: number | null = null
  private activityEndedAt: number | null = null
  private activityPeakParticipants = 0
  private activityRun = 0
  private activityContext: Pick<
    ActivityEventInput,
    | "sessionId"
    | "countryCode"
    | "countrySource"
    | "device"
    | "browser"
    | "correlationId"
  > = {}

  // oxlint-disable-next-line max-params -- Optional trusted delegation preserves existing native three-argument callers.
  constructor(
    io: Server,
    managerClientId: string,
    quizz: Quizz,
    delegation?: {
      contentOwnerId: string
      managedClientId: string
      sourceQuizId: string
    },
    billingMode: "live" | "practice" = "live",
    reservedInviteCode?: string,
  ) {
    this.billingMode = billingMode
    this.io = io
    this.quizz = quizz
    this.contentOwnerId = delegation?.contentOwnerId ?? managerClientId
    this.managedClientId = delegation?.managedClientId
    this.sourceQuizId =
      delegation?.sourceQuizId ?? (quizz as { id?: string }).id

    if (
      delegation &&
      (delegation.managedClientId !== managerClientId ||
        delegation.sourceQuizId !== (quizz as { id?: string }).id ||
        !accountsEnabled() ||
        activeAccount() !== delegation.contentOwnerId)
    ) {
      throw new Error("Invalid delegated game identity")
    }

    this.gameId = uuid()
    this.inviteCode =
      reservedInviteCode ??
      createInviteCode(
        6,
        registry.getAllGames().map((game) => game.inviteCode),
      )
    this.gameMode = quizz.gameMode
    this._manager = {
      id: "",
      clientId: managerClientId,
      connected: false,
    }

    this.roster = new GameRoster({
      players: {
        getAll: () => this.playerManager.getAll(),
        findByClientId: (id) => this.playerManager.findByClientId(id),
      },
      onPlayerRenamed: (player) =>
        this.notifyPlayerUpdated(player.id, player, false),
      kickPlayer: (id) => this.kickPlayer(id),
      onChange: () => this.broadcastHostPresence(),
      setPhoneInviteOnly: (phoneInviteOnly) => {
        this._settings = { ...this._settings, phoneInviteOnly }
      },
    })

    const quizzId = (quizz as { id?: string }).id
    const sidecar = quizzId ? readSidecar(getPath, quizzId) : null
    // Persisted native imports also receive platform chrome without migrating or
    // publishing a sidecar. Their original theme and native round engine remain.
    const runtimeExtras =
      sidecar ??
      (quizzId
        ? createDefaultQuizExtrasV2(
            quizzId,
            quizz.questions.map(() => uuid()),
            computeCanonicalBaseDigest(quizz),
          )
        : null)

    this.authoredEndOnAllAnswered =
      runtimeExtras && isQuizExtrasV2(runtimeExtras)
        ? runtimeExtras.defaults.endOnAllAnswered
        : undefined
    const timerIdentity = this.hostTimerIdentity
    const timerSettings = timerIdentity
      ? readHostTimerSettings(timerIdentity)
      : {}
    const preferredEndOnAllAnswered =
      timerSettings.authoredEndOnAllAnswered === this.authoredEndOnAllAnswered
        ? timerSettings.endOnAllAnswered
        : undefined
    this._settings = {
      ...this._settings,
      endOnAllAnswered:
        preferredEndOnAllAnswered ?? this.authoredEndOnAllAnswered ?? true,
      answerTimerSeconds: timerSettings.answerTimerSeconds,
    }

    if (!sidecar && runtimeExtras && "defaults" in runtimeExtras) {
      runtimeExtras.defaults.showTheme = {
        id: RAZZIA_THEME_ID,
        version: "1.0.0",
        overrides: {},
        legacyPolicy: "preserve-saved",
      }
    }

    const themeResources = admitRoomThemeSequence(
      this.contentOwnerId,
      runtimeExtras,
      quizz.subject,
    )
    reserveBilledGame(
      this.contentOwnerId,
      this.gameId,
      this.sourceQuizId,
      this.billingMode,
    )
    const isCreatingWorlds = isCreatingWorldsProgram(sidecar)
    this.isCreatingWorldsShow = isCreatingWorlds
    this.hasMixedThemes = Boolean(
      runtimeExtras &&
      isQuizExtrasV2(runtimeExtras) &&
      hasThemeSequence(runtimeExtras.timeline),
    )
    this.temporaryGuestsAllowed = allowsTemporaryGuests(
      quizzId,
      this.contentOwnerId,
      process.env,
    )
    this.extensionSession = runtimeExtras
      ? new ExtensionGameSession(
          this.gameId,
          runtimeExtras,
          installedThemeForSelection(
            this.contentOwnerId,
            "defaults" in runtimeExtras
              ? runtimeExtras.defaults.showTheme
              : undefined,
          ),
          publishedCompositionForPin(
            this.contentOwnerId,
            "defaults" in runtimeExtras
              ? runtimeExtras.defaults.showComposition
              : undefined,
            quizz.subject,
          ),
          themeResources,
        )
      : null
    this.presentationLaunch = this.extensionSession
      ? new PresentationLaunch(() => {
          this.extensionSession?.onPresenceChanged()
          this.broadcastExtensionState()
        })
      : null

    this.showCoordinator = createAuthoredCoordinator(
      sidecar,
      this.extensionSession,
      {
        onStartQuestion: (qIdx) => {
          this.round.startQuestionAtIndex(qIdx)
        },
        onReopenQuestion: (qIdx) => {
          this.clearQuestionVerdicts(qIdx)
          this.round.reopenQuestion(qIdx)
          this.syncRosterScoresFromPlayers()
          this.broadcastHostPresence()
          this.broadcastExtensionState()
        },
        onShowCompletedQuestionResults: (qIdx) => {
          this.round.showCompletedQuestionResults(qIdx)
          this.syncExtensionStatus(STATUS.SHOW_RESPONSES)
        },
        onFinish: (authoredClosingStartedAt, alreadyPresentedOutro = false) => {
          this.completedAuthoredOutro = alreadyPresentedOutro
          if (!alreadyPresentedOutro) {
            this.presentationLaunch?.close(authoredClosingStartedAt)
          }
          this.round.finish()
        },
        onBroadcastState: () => this.broadcastExtensionState(),
      },
    )

    if (sidecar?.roster) {
      this._settings = {
        ...this._settings,
        phoneInviteOnly:
          sidecar.roster.phoneInviteOnly && !this.temporaryGuestsAllowed,
      }
      this.roster.seed(sidecar.roster.participants)
    }

    this.cooldown = new CooldownTimer(io, this.gameId)

    this.playerManager = new PlayerManager({
      io,
      gameId: this.gameId,
      gameMode: quizz.gameMode,
      presentationMode: this.extensionSession ? "extensions" : "legacy",
      getManagerId: () => this.connectedManagerSockets,
      isStarted: () => this.started,
    })

    const getRoundIndex = () => this.round.currentQuestionIndex
    this.round = new RoundManager({
      atelierEntrance: Boolean(
        !this.hasMixedThemes &&
        runtimeExtras &&
        "defaults" in runtimeExtras &&
        (runtimeExtras.defaults.showTheme?.id === "yhs-atelier" ||
          runtimeExtras.defaults.showTheme?.id ===
            "office-plot-twist-atelier") &&
        (runtimeExtras.defaults.showTheme.id === "office-plot-twist-atelier" ||
          runtimeExtras.defaults.showTheme.version === "1.0.45" ||
          runtimeExtras.defaults.showTheme.version === "1.0.46"),
      ),
      directQuestionHandoff: Boolean(
        !this.hasMixedThemes &&
        runtimeExtras &&
        "defaults" in runtimeExtras &&
        (runtimeExtras.defaults.showTheme?.id === "yhs-atelier" ||
          runtimeExtras.defaults.showTheme?.id === "office-plot-twist-atelier"),
      ),
      quizz,
      players: this.playerManager,
      cooldown: this.cooldown,
      io,
      gameId: this.gameId,
      getManagerId: () => this._manager.id,
      getManagerRecipients: () => this.connectedManagerSockets,
      broadcast: this.broadcastStatus.bind(this),
      onAnswerTimerChanged: (timer) => this.refreshAnswerTimerStatus(timer),
      send: this.sendStatus.bind(this),
      onNewQuestion: () => {
        this.completedAuthoredOutro = false
        this.presentationLaunch?.resumeRunning()
        this.recordActivityStarted()
        this.playerStatus.clear()
        this.managerStatus = null
        this.syncRoomLaunchOwnership()
        this.broadcastHostPresence()
      },
      onResultsReady: (result) => {
        // A practice run is never an official customer result.
        if (this.billingMode === "practice") {
          return true
        }

        const savedResult = quizzId ? { ...result, quizId: quizzId } : result

        return accountsEnabled()
          ? withAccountSync(this.contentOwnerId, () => saveResult(savedResult))
          : saveResult(savedResult)
      },
      onGameFinished: () => {
        if (!this.completedAuthoredOutro) {
          this.presentationLaunch?.close()
        }
        this.syncRoomLaunchOwnership()
        this.recordActivityEnded("none")
      },
      getSettings: () => this._settings,
      ...createShowRoundHooks({
        extensionSession: this.extensionSession,
        showCoordinator: this.showCoordinator,
        isCreatingWorldsShow: isCreatingWorlds,
        gameMode: this.gameMode,
        roster: this.roster,
        round: {
          get currentQuestionIndex() {
            return getRoundIndex()
          },
        },
        setLastDistribution: (dist) => {
          this.lastCompletedDistribution = dist
        },
        syncRosterScoresFromPlayers: () => this.syncRosterScoresFromPlayers(),
        broadcastHostPresence: () => this.broadcastHostPresence(),
        broadcastExtensionState: () => this.broadcastExtensionState(),
      }),
      // Answers and their ACK/count remain authoritative immediately. Collapse
      // only redundant full presence envelopes from this event-loop turn.
      onPresenceChange: () => this.scheduleAnswerPresence(),
    })

    this.phone = new GamePhoneController({
      gameId: this.gameId,
      inviteCode: this.inviteCode,
      gameMode: this.gameMode,
      quizz,
      io,
      roster: this.roster,
      round: this.round,
      players: this.playerManager,
      started: () => this.started,
      // The host, HTTP and native phone paths share the same effective policy,
      // including legacy Creating Worlds roster restrictions when no override exists.
      settings: () => ({
        ...this._settings,
        allowUnregisteredPlayers: this.allowUnregisteredPlayers,
      }),
      locked: () => this._locked,
      session: () => this.extensionSession,
      coordinator: () => this.showCoordinator,
      // oxlint-disable-next-line eslint/max-params -- Native phone admission port.
      admitPhone: (identity, callId, join, licenceIdentity) =>
        admitBilledPhone(
          this.contentOwnerId,
          this.gameId,
          identity,
          callId,
          join,
          licenceIdentity,
        ),
      finishPhone: (callId) => finishBilledPhone(this.gameId, callId),
      notifyPlayerUpdated: (previous, player, timedOut) =>
        this.notifyPlayerUpdated(previous, player, timedOut),
      broadcastExtensionState: () => this.broadcastExtensionState(),
      broadcastHostPresence: () => this.broadcastHostPresence(),
      setPlayerDisconnected: (id, timedOut) =>
        this.setPlayerDisconnected(id, timedOut),
      activity: (event) => {
        // A room's launcher is not evidence of a caller's device or country.
        recordPhoneActivity(
          {
            tenantId: this.contentOwnerId,
            accountId: this.managedClientId ? null : this.contentOwnerId,
            clientId: this.managedClientId ?? null,
            roomId: this.gameId,
            quizId: this.sourceQuizId ?? null,
            actorClass: this.activitySnapshot.actorClass,
            mode: this.billingMode === "practice" ? "preview" : "live",
          },
          event,
        )

        if (event.name === "phone.joined") {
          this.recordActivityParticipant(
            event.reconnected ? "player.reconnected" : "player.joined",
            "phone",
          )
        }
      },
    })

    if (this.extensionSession) {
      this.extensionSession.setDelegate(
        createSessionDelegate({
          extensionSession: this.extensionSession,
          presentationLaunch: this.presentationLaunch,
          showCoordinator: this.showCoordinator,
          round: this.round,
          quizz,
          roster: this.roster,
          started: () => this.started,
          players: () => this.players,
          playerCount: () => this.playerManager.count(),
          hostSocket: () => this.io.sockets.sockets.get(this.manager.id),
          start: (socket) => this.start(socket),
          getVoteCompletionReason: () => this.getVoteCompletionReason(),
          getAssignedDialNumber: (region) =>
            resolvePublicDialNumber(registry.getAllGames(), this, {
              configuration: process.env.TADA_PILOT_DIAL_TARGETS,
              region,
            }),
          getSharedDialNumber: (region) =>
            resolveSharedDialNumber(
              process.env.TADA_SHARED_PHONE_LINES,
              region,
            ),
          lastCompletedDistribution: () => this.lastCompletedDistribution,
          clearQuestionVerdicts: (index) => this.clearQuestionVerdicts(index),
          syncRosterScoresFromPlayers: () => this.syncRosterScoresFromPlayers(),
          broadcastHostPresence: () => this.broadcastHostPresence(),
          broadcastExtensionState: () => this.broadcastExtensionState(),
        }),
      )
    }

    console.log(
      `New game created: ${this.inviteCode} subject: ${quizz.subject}`,
    )
  }

  get manager() {
    return this._manager
  }

  hasManagerSocket(socketId: string): boolean {
    return this.managerSockets.has(socketId)
  }

  private get connectedManagerSockets(): string[] {
    return [...this.managerSockets].filter(
      (id) => this.io.sockets.sockets.get(id)?.connected,
    )
  }

  bindRoomLaunchOwnership(): void {
    if (process.env.TADAZZ_RELEASE_ROOM_RESERVATIONS_DIR) {
      this.persistedLaunchResumability = this.canResumeFromLibrary
    }
  }

  syncRoomLaunchOwnership(): void {
    if (this.persistedLaunchResumability === undefined) {
      return
    }

    const resumable = this.canResumeFromLibrary
    if (
      this.persistedLaunchResumability !== resumable &&
      updateRoomLaunchResumability(this.gameId, resumable)
    ) {
      this.persistedLaunchResumability = resumable
    }
  }

  get canResumeFromLibrary(): boolean {
    const stage = this.presentationLaunch?.snapshot(this.started).stage
    if (stage === "closed") {
      return false
    }
    if (stage === "closing") {
      return true
    }
    const status = this.managerStatus?.name ?? this.lastBroadcastStatus?.name
    return status !== STATUS.FINISHED && status !== STATUS.SUMMARY
  }

  get hostControlRevision(): number {
    const signature = JSON.stringify([
      this.lastBroadcastStatus?.name,
      this.managerStatus?.name,
      this.round.currentEpoch,
      this.round.currentStepName,
      this.round.currentQuestionIndex,
      this.round.isCurrentlyAcceptingAnswers,
      this.round.isPaused,
      this.presentationLaunch?.snapshot(this.started).stage,
      this.showCoordinator?.currentEpoch,
      this.showCoordinator?.currentIndex,
      this.showCoordinator?.currentPhase,
      this.extensionSession?.currentPhase,
    ])
    if (this.controlSignature !== signature) {
      this.controlSignature = signature
      this.controlRevision += 1
    }
    return this.controlRevision
  }

  private publishHostControlRevision() {
    const hostControlRevision = this.hostControlRevision
    const managers = this.connectedManagerSockets
    if (
      managers.length > 0 &&
      hostControlRevision !== this.publishedControlRevision
    ) {
      this.publishedControlRevision = hostControlRevision
      this.io.to(managers).emit(EVENTS.MANAGER.CONTROL_REVISION, {
        gameId: this.gameId,
        hostControlRevision,
      })
    }
  }

  private acceptsHostControlRevision(expected?: number): boolean {
    return expected === undefined
      ? this.connectedManagerSockets.length <= 1
      : this.hostControlRevision === expected
  }

  runHostProgress(
    expected: number | undefined,
    operation: () => void | Promise<void>,
  ): boolean {
    if (!this.acceptsHostControlRevision(expected)) {
      return false
    }
    this.controlRevision += 1
    void operation()
    this.publishHostControlRevision()
    return true
  }

  /** The immutable theme pin selected when this room was created is public. */
  canViewRuntimeTheme(source: string, themeId: string, build: string): boolean {
    return (
      this.extensionSession?.themeDefinitions.some(
        (definition) =>
          definition.runtime &&
          definition.id === themeId &&
          definition.runtime.sourceDigest === source &&
          definition.runtime.buildDigest === build,
      ) ?? false
    )
  }

  /** Authorize only files referenced by this room's actual content. */
  canViewMedia(name: string): boolean {
    if (this.extensionSession?.canViewCompositionMedia(name)) {
      return true
    }

    if (
      this.extensionSession?.themeDefinitions.some((definition) =>
        definition.assets.some((asset) => asset.url === `/media/${name}`),
      )
    ) {
      return true
    }

    return canViewReferencedMedia(
      this.quizz,
      this.extensionSession?.extras ?? null,
      name,
    )
  }

  get roundManager(): RoundManager {
    return this.round
  }

  get players(): Player[] {
    return this.playerManager.getAll()
  }

  get started(): boolean {
    return this.round.isStarted()
  }

  /** Only trusted API code binds this context; no payload fields or credentials. */
  bindActivityContext(
    context: ActivityEventInput | Partial<ActivityEventInput>,
  ) {
    this.activityContext = {
      sessionId: context.sessionId,
      countryCode: context.countryCode,
      countrySource: context.countrySource,
      device: context.device,
      browser: context.browser,
      correlationId: context.correlationId,
    }
  }

  get activitySnapshot() {
    const policy = parseActivityActorConfig()
    const actorClass = policy.testAccounts.has(this.contentOwnerId)
      ? ("automated_test" as const)
      : classifyActivityActor(
          {
            accountId: this.managedClientId ?? this.contentOwnerId,
            authenticated: true,
          },
          policy,
        )

    let status: "ended" | "playing" | "lobby" = "lobby"

    if (this.activityEndedAt !== null) {
      status = "ended"
    } else if (this.started) {
      status = "playing"
    }

    return {
      mode: "live" as const,
      actorClass,
      createdAt: this.activityCreatedAt,
      startedAt: this.activityStartedAt,
      endedAt: this.activityEndedAt,
      participantCount: this.players.filter((player) => player.connected)
        .length,
      peakParticipants: this.activityPeakParticipants,
      status,
    }
  }

  private emitActivity(
    name: ActivityEventName,
    input: Partial<ActivityEventInput> = {},
  ) {
    const snapshot = this.activitySnapshot
    recordActivity({
      ...this.activityContext,
      ...input,
      name,
      tenantId: this.contentOwnerId,
      accountId: this.managedClientId ? null : this.contentOwnerId,
      clientId: this.managedClientId ?? null,
      roomId: this.gameId,
      quizId: this.sourceQuizId ?? this.quizId ?? null,
      actorClass: snapshot.actorClass,
      mode: this.billingMode === "practice" ? "preview" : "live",
      outcome: input.outcome ?? "success",
      metadata: {
        participantCount: snapshot.participantCount,
        peakParticipants: snapshot.peakParticipants,
        status: snapshot.status,
        ...input.metadata,
      },
    })
  }

  recordActivityCreated() {
    this.emitActivity("room.created", { dedupKey: `created:${this.gameId}` })
  }

  private recordActivityStarted() {
    if (
      !this.started ||
      (this.activityStartedAt !== null && this.activityEndedAt === null)
    ) {
      return
    }

    this.activityRun += 1
    this.activityStartedAt = Date.now()
    this.activityEndedAt = null
    this.emitActivity("room.started", {
      dedupKey: `started:${this.gameId}:${this.activityRun}`,
    })
  }

  private recordActivityParticipant(
    name: "player.joined" | "player.reconnected" | "player.disconnected",
    transport: "web" | "phone" = "web",
  ) {
    this.activityPeakParticipants = Math.max(
      this.activityPeakParticipants,
      this.players.filter((player) => player.connected).length,
    )
    this.emitActivity(name, { metadata: { transport } })
  }

  private recordActivityEnded(reasonCode: "none" | "room_closed") {
    if (this.activityEndedAt !== null) {
      return
    }

    this.activityEndedAt = Date.now()
    this.emitActivity("room.ended", {
      dedupKey: `ended:${this.gameId}:${this.activityRun}`,
      metadata: {
        durationMs:
          this.activityEndedAt -
          (this.activityStartedAt ?? this.activityCreatedAt),
        reasonCode,
      },
    })
  }

  private get hostTimerIdentity(): HostTimerIdentity | undefined {
    if (this.sourceQuizId) {
      return {
        accountId: this.contentOwnerId,
        hostId: this._manager.clientId,
        quizId: this.sourceQuizId,
      }
    }
  }

  get settings(): GameSettings {
    return this._settings
  }

  get quizId(): string | undefined {
    return (this.quizz as { id?: string }).id
  }

  updateSettings(
    settings: Partial<GameSettings>,
    lobbyPresentation?: LobbyPresentation,
  ): boolean {
    const previousAutoAdvance = this._settings.autoAdvance
    const timerIdentity = this.hostTimerIdentity
    if (
      timerIdentity &&
      (settings.endOnAllAnswered !== undefined ||
        settings.answerTimerSeconds !== undefined)
    ) {
      writeHostTimerSettings(timerIdentity, {
        ...(settings.endOnAllAnswered !== undefined
          ? {
              endOnAllAnswered: settings.endOnAllAnswered,
              authoredEndOnAllAnswered: this.authoredEndOnAllAnswered,
            }
          : {}),
        ...(settings.answerTimerSeconds !== undefined
          ? { answerTimerSeconds: settings.answerTimerSeconds }
          : {}),
      })
    }

    this._settings = {
      ...this._settings,
      ...settings,
      ...(settings.allowUnregisteredPlayers === true
        ? { phoneInviteOnly: false }
        : {}),
    }

    if (settings.endOnAllAnswered) {
      this.round.endIfEveryoneAnswered()
    }

    if (
      this.started &&
      settings.autoAdvance &&
      previousAutoAdvance.enable !== settings.autoAdvance.enable
    ) {
      this.round.onAutoAdvanceToggle(settings.autoAdvance.enable)
    }

    if (lobbyPresentation && this.extensionSession) {
      this.extensionSession.setLobbyPresentation(lobbyPresentation)
    }

    this.broadcastHostPresence()

    return true
  }

  get phoneInviteOnly(): boolean {
    return Boolean(this._settings.phoneInviteOnly)
  }

  get allowUnregisteredPlayers(): boolean {
    return (
      this._settings.allowUnregisteredPlayers ??
      (!this.isCreatingWorldsShow ||
        this.temporaryGuestsAllowed ||
        ![...this.roster.entries.values()].some((entry) => entry.preRegistered))
    )
  }

  setRosterJoinSettings(settings: {
    phoneInviteOnly?: boolean
    allowUnregisteredPlayers?: boolean
  }): void {
    this._settings = {
      ...this._settings,
      ...settings,
      ...(settings.allowUnregisteredPlayers === true
        ? { phoneInviteOnly: false }
        : {}),
    }
    this.broadcastHostPresence()
  }

  findRosterForJoin(input: {
    clientId: string
    username?: string
    phone?: string
    source?: "web" | "phone"
  }) {
    const { entry } = this.roster.resolveBrowserJoin({
      clientId: input.clientId,
      username: input.username,
      claimsExtra: { phoneE164: input.phone, source: input.source },
      isCreatingWorldsShow: this.isCreatingWorldsShow,
      temporaryGuestsAllowed: this.temporaryGuestsAllowed,
      phoneInviteOnly: this.phoneInviteOnly,
      allowUnregisteredPlayers: this._settings.allowUnregisteredPlayers,
    })

    return entry ?? null
  }

  canAdoptPhoneLifecycleV2(): boolean {
    return ![...this.roster.entries.values()].some(
      (entry) =>
        (entry.phoneE164 || entry.source === "phone") &&
        (entry.clientId || entry.activeCallId),
    )
  }

  allowsBrowserPhoneIdentity(
    clientId: string,
    identity: {
      username?: string
      rosterPlayerId?: string
      phoneE164?: string
      source?: "web" | "phone"
    } = {},
  ): boolean {
    if (!isPhoneLifecycleV2Adopted(this)) {
      return true
    }

    if (identity.source === "phone" || identity.phoneE164) {
      return false
    }

    const name = identity.username?.trim().toLocaleLowerCase()

    return ![...this.roster.entries.values()].some(
      (entry) =>
        (entry.phoneE164 || entry.source === "phone") &&
        (entry.clientId === clientId ||
          entry.rosterPlayerId === identity.rosterPlayerId ||
          (name &&
            entry.preRegistered &&
            entry.displayName.trim().toLocaleLowerCase() === name)),
    )
  }

  setPhoneInviteOnly(enabled: boolean): void {
    this._settings = { ...this._settings, phoneInviteOnly: enabled }
    this.broadcastHostPresence()
  }

  findRosterByPhone(rawOrE164: string) {
    return this.roster.findByPhone(rawOrE164)
  }

  getRosterEntry(rosterPlayerId: string) {
    return this.roster.get(rosterPlayerId)
  }

  getCurrentQuestionPstnSupport(
    ...args: Parameters<GamePhoneController["getCurrentQuestionPstnSupport"]>
  ) {
    return this.phone.getCurrentQuestionPstnSupport(...args)
  }

  getQuestionStateForGateway(
    ...args: Parameters<GamePhoneController["getQuestionStateForGateway"]>
  ) {
    return this.phone.getQuestionStateForGateway(...args)
  }

  submitPhoneAnswerByRosterId(
    ...args: Parameters<GamePhoneController["submitPhoneAnswerByRosterId"]>
  ): ReturnType<GamePhoneController["submitPhoneAnswerByRosterId"]> {
    if (!allowsNativePhoneMutation(this)) {
      return {
        accepted: false,
        epoch: this.phone.getCurrentQuestionPstnSupport().epoch,
        reason: "phone_protocol_required",
      }
    }

    return this.phone.submitPhoneAnswerByRosterId(...args)
  }

  /**
   * CRUD operations on game roster for the host.
   */
  upsertRosterParticipant(
    input: Parameters<GameRoster["upsert"]>[0],
  ): RosterParticipant {
    return this.roster.upsert(input)
  }

  removeRosterParticipant(rosterPlayerId: string): boolean {
    return this.roster.remove(rosterPlayerId)
  }

  replaceRosterParticipants(
    participants: RosterParticipant[],
    phoneInviteOnly?: boolean,
  ): void {
    this.roster.replace(participants, phoneInviteOnly)
  }

  private clearQuestionVerdicts(_qIdx?: number): void {
    this.roster.verdicts.clear()
  }

  private syncRosterScoresFromPlayers(): void {
    this.roster.syncScores()
  }

  getHostPresenceSnapshot(): HostPresenceSnapshot {
    return {
      ...this.roster.snapshot(
        this.gameId,
        this.phoneInviteOnly,
        this.round.getHostAnsweredPlayerIds(),
      ),
      allowUnregisteredPlayers: this.allowUnregisteredPlayers,
      ...(this.billingMode === "practice"
        ? { billingMode: "practice" as const }
        : {}),
    }
  }

  private scheduleAnswerPresence(): void {
    if (this.answerPresenceTask) {
      return
    }

    this.answerPresenceTask = setImmediate(() => {
      this.answerPresenceTask = null
      this.broadcastHostPresence()
    })
    this.answerPresenceTask.unref()
  }

  private cancelAnswerPresence(): void {
    if (this.answerPresenceTask) {
      clearImmediate(this.answerPresenceTask)
      this.answerPresenceTask = null
    }
  }

  private canDeferFinishedPresence(): boolean {
    return (
      registry.getGameById(this.gameId) === this &&
      !this.started &&
      this.managerStatus?.name === STATUS.FINISHED &&
      this.extensionSession?.currentPhase === "finished" &&
      !this.showCoordinator?.isSceneActive()
    )
  }

  private cancelFinishedPresence(): void {
    if (this.finishedPresenceTask) {
      clearImmediate(this.finishedPresenceTask)
    }

    this.finishedPresenceTask = null
    this.finishedPresenceFrame = null
  }

  private flushFinishedPresence(): void {
    this.playerManager.flushQueuedCount()
    const frame = this.finishedPresenceFrame
    this.cancelFinishedPresence()

    if (!frame || frame.recipients.length === 0) {
      return
    }

    // Validate the enqueue-time stamp before invoking the deferred projection.
    // A newly sampled seq/epoch must never make an invalidated frame current.
    const isCurrent = () =>
      this.canDeferFinishedPresence() &&
      this.extensionSession === frame.session &&
      frame.gameId === this.gameId &&
      frame.phase === "finished" &&
      frame.epoch === frame.session.currentEpoch &&
      frame.seq === frame.session.currentSeq

    if (!isCurrent()) {
      return
    }

    const snapshot = frame.projectSnapshot()

    if (
      !isCurrent() ||
      snapshot.gameId !== frame.gameId ||
      snapshot.phase !== frame.phase ||
      snapshot.epoch !== frame.epoch ||
      snapshot.seq !== frame.seq
    ) {
      return
    }

    this.io.to(frame.recipients).emit(EVENTS.EXTENSIONS.STATE, snapshot)
  }

  private queueFinishedPresence(
    projectSnapshot: () => ExtensionStateEnvelope,
    recipients: string[],
  ): void {
    const session = this.extensionSession

    if (!session || recipients.length === 0) {
      return
    }

    this.finishedPresenceFrame = {
      session,
      gameId: this.gameId,
      phase: session.currentPhase,
      epoch: session.currentEpoch,
      seq: session.currentSeq,
      projectSnapshot,
      recipients,
    }

    if (this.finishedPresenceTask) {
      return
    }

    this.finishedPresenceTask = setImmediate(() => {
      this.flushFinishedPresence()
    })
    this.finishedPresenceTask.unref()
  }

  broadcastHostPresence(deferFinishedPublicPresence = false): void {
    // A phase, score, roster or security transition publishes its current state
    // now and supersedes any queued answer-only refresh.
    this.cancelAnswerPresence()
    this.roster.sequence += 1
    // Displays receive the live roster through the extension envelope as well.
    // Give presence changes a new sequence so clients accept the update.
    this.extensionSession?.onPresenceChanged()
    this.broadcastExtensionState(deferFinishedPublicPresence)

    const managers = this.connectedManagerSockets
    if (managers.length === 0) {
      // Identity and score maintenance remains authoritative without a receiver.
      if (this._manager.id) {
        this.roster.reconcilePresence()
      }
      return
    }

    const snapshot = this.getHostPresenceSnapshot()
    this.io.to(managers).emit(EVENTS.MANAGER.HOST_PRESENCE, snapshot)
  }

  get locked(): boolean {
    return this._locked
  }

  setLocked(locked: boolean) {
    this.flushFinishedPresence()
    this._locked = locked
    const managers = this.connectedManagerSockets
    if (managers.length > 0) {
      this.io.to(managers).emit(EVENTS.MANAGER.LOCK_UPDATED, locked)
    }
  }

  // ── Spectator / Audience Projector ──────────────────────────────────────────

  hasSpectatorSocket(socketId: string): boolean {
    return this.spectatorSocketIds.has(socketId)
  }

  getSpectatorCount(): number {
    return this.spectatorSocketIds.size
  }

  joinSpectator(socket: Socket) {
    if (this.hasManagerSocket(socket.id)) {
      return
    }
    this.flushFinishedPresence()
    socket.join(this.gameId)
    this.spectatorSocketIds.add(socket.id)
    const { claims, managedRoomIds } = socket.data

    try {
      connectAudience({
        socket,
        gameId: this.gameId,
        inviteCode: this.inviteCode,
        gameMode: this.gameMode,
        clientId: getClientId(socket),
        managerStatus: this.managerStatus,
        lastBroadcastStatus: this.lastBroadcastStatus,
        started: this.started,
        acceptingAnswers: this.round.isCurrentlyAcceptingAnswers,
        remainingSeconds: this.round.getRemainingSeconds(),
        reconnectInfo: this.round.getReconnectInfo(),
        survey: this.round.isSurvey(),
        session: this.extensionSession,
        players: this.players,
      })
    } finally {
      // Audience presentation changes role/data, never authenticated identity.
      socket.data.claims = claims
      socket.data.managedRoomIds = managedRoomIds
    }
  }

  leaveSpectator(socket: Socket) {
    this.flushFinishedPresence()
    socket.leave(this.gameId)
    this.spectatorSocketIds.delete(socket.id)
  }

  public sanitizeStatusForAudience<T extends Status>(statusData: {
    name: T
    data: StatusDataMap[T]
  }) {
    return sanitizeAudienceStatus(statusData, this.round.isSurvey())
  }

  // ── Status broadcasting ──────────────────────────────────────────────────

  private broadcastStatus<T extends Status>(status: T, data: StatusDataMap[T]) {
    const statusData = { name: status, data }
    this.lastBroadcastStatus = statusData
    this.syncRoomLaunchOwnership()
    const publicStatus = this.sanitizeStatusForAudience(statusData)

    // For Creating Worlds, the per-question image/answer metadata MUST arrive
    // before the five-card voting status. Otherwise the browser briefly pairs
    // the next question text with the previous question pictures.
    if (
      (this.isCreatingWorldsShow || this.hasMixedThemes) &&
      this.extensionSession
    ) {
      this.syncExtensionStatus(status)
    }

    this.io.to(this.gameId).emit(EVENTS.GAME.STATUS, publicStatus)

    if (
      !this.isCreatingWorldsShow &&
      !this.hasMixedThemes &&
      this.extensionSession
    ) {
      this.syncExtensionStatus(status)
    }
    this.publishHostControlRevision()
  }

  private refreshAnswerTimerStatus(timer: AnswerTimerSnapshot) {
    const current = this.lastBroadcastStatus
    if (current?.name !== STATUS.SELECT_ANSWER) {
      return
    }

    const data = current.data as StatusDataMap[typeof STATUS.SELECT_ANSWER]
    const next = {
      name: STATUS.SELECT_ANSWER,
      data: {
        ...data,
        time: timer.durationSeconds,
        votingStartsAt: timer.startsAt,
        votingEndsAt: timer.deadline ?? undefined,
      },
    }
    this.lastBroadcastStatus = next
    if (this.managerStatus?.name === STATUS.SELECT_ANSWER) {
      this.managerStatus = next
    }

    // Do not send a voting status to a participant who is already waiting
    // for results. Their accepted answer is authoritative across clock edits.
    const answered = this.round.getAnsweredPlayerIds()
    const recipients = [
      ...this.connectedManagerSockets,
      ...this.spectatorSocketIds,
      ...this.players
        .filter((player) => player.connected && !answered.has(player.id))
        .map((player) => player.id),
    ].filter(Boolean)
    const publicStatus = this.sanitizeStatusForAudience(next)
    for (const recipient of new Set(recipients)) {
      this.io.to(recipient).emit(EVENTS.GAME.STATUS, publicStatus)
    }
  }

  private syncExtensionStatus(status: Status) {
    if (!this.extensionSession) {
      return
    }

    syncSessionStatus({
      session: this.extensionSession,
      coordinator: this.showCoordinator,
      questionIndex: this.round.currentQuestionIndex,
      status,
    })
    this.broadcastExtensionState()
  }

  private broadcastExtensionState(deferFinishedPublicPresence = false) {
    const deferPublic =
      deferFinishedPublicPresence && this.canDeferFinishedPresence()

    if (!deferPublic) {
      // Every ordinary phase/score/security publication supersedes a pending
      // finished-room presence frame before any newer state is emitted.
      this.cancelFinishedPresence()
    }

    const controlRevision = this.hostControlRevision
    this.extensionSession?.syncHostControlRevision(controlRevision)
    broadcastSessionSnapshot({
      session: this.extensionSession,
      io: this.io,
      managerSocketIds: this.connectedManagerSockets,
      hostContext: {
        settings: this._settings,
        controlRevision,
        mutationSocketId: this.mutationReceiptSocketId,
        historySocketId: this.historyReceiptSocketId,
      },
      players: this.players,
      spectatorIds: this.spectatorSocketIds,
      ...(deferPublic
        ? {
            publishPublic: (
              projectSnapshot: () => ExtensionStateEnvelope,
              recipients: string[],
            ) => this.queueFinishedPresence(projectSnapshot, recipients),
          }
        : {}),
    })
  }

  handleExtensionCommand(command: unknown, originSocketId?: string) {
    this.flushFinishedPresence()

    if (!this.extensionSession) {
      return { success: false }
    }

    const envelope = command as {
      action?: unknown
      payload?: unknown
      requestId?: unknown
      hostControlRevision?: number
    } | null
    const fenced =
      typeof envelope?.action === "string" &&
      mustFenceHostAction(envelope.action, envelope.payload)
    if (
      originSocketId &&
      fenced &&
      !this.acceptsHostControlRevision(envelope?.hostControlRevision)
    ) {
      const requestId = envelope?.requestId
      if (
        typeof requestId !== "string" ||
        !this.extensionSession.hasProcessedHostRequest(requestId)
      ) {
        throw new Error("errors:extensions.staleHostControl")
      }
    }

    const result = this.extensionSession.handleCommand(command, true)
    if (result.success && !result.deduplicated) {
      if (result.action === "VIEW_HISTORY") {
        this.historyReceiptSocketId = originSocketId
      } else {
        this.mutationReceiptSocketId = originSocketId
        if (fenced) {
          this.controlRevision += 1
        }
      }
    }
    this.broadcastExtensionState()
    this.publishHostControlRevision()

    return result
  }

  private sendStatus<T extends Status>(
    target: string,
    status: T,
    data: StatusDataMap[T],
  ) {
    const statusData = { name: status, data }

    if (this._manager.id === target) {
      this.managerStatus = statusData
      this.syncRoomLaunchOwnership()

      if (this.extensionSession) {
        this.syncExtensionStatus(status)
      }

      // Also forward sanitized status to all audience spectators
      const publicStatus = this.sanitizeStatusForAudience(statusData)
      for (const specId of this.spectatorSocketIds) {
        this.io.to(specId).emit(EVENTS.GAME.STATUS, publicStatus)
      }
      const managers = this.connectedManagerSockets
      if (managers.length > 0) {
        this.io.to(managers).emit(EVENTS.GAME.STATUS, statusData)
      }
      this.publishHostControlRevision()
      return
    }

    this.playerStatus.set(target, statusData)
    this.io.to(target).emit(EVENTS.GAME.STATUS, statusData)
  }

  // Player actions

  join(
    socket: Socket,
    username?: string,
    claimsExtra?: {
      rosterPlayerId?: string
      phoneE164?: string
      source?: "web" | "phone"
    },
  ): string | null {
    this.flushFinishedPresence()
    const clientId = getClientId(socket)

    if (
      !this.allowsBrowserPhoneIdentity(clientId, { ...claimsExtra, username })
    ) {
      return "errors:auth.unauthorized"
    }

    const {
      entry: rosterEntry,
      normalizedPhone,
      error: rosterError,
    } = this.roster.resolveBrowserJoin({
      clientId,
      username,
      claimsExtra,
      isCreatingWorldsShow: this.isCreatingWorldsShow,
      temporaryGuestsAllowed: this.temporaryGuestsAllowed,
      phoneInviteOnly: Boolean(this._settings.phoneInviteOnly),
      allowUnregisteredPlayers: this._settings.allowUnregisteredPlayers,
    })

    if (rosterError) {
      return rosterError
    }

    // 3. If this roster entry already has an existing Player (e.g., redial with a new CallId/clientId/socket),
    // rebind the existing Player row without creating a duplicate or losing score/epoch/answer state!
    if (rosterEntry?.clientId) {
      const existingPlayer = this.playerManager.findByClientId(
        rosterEntry.clientId,
      )

      if (existingPlayer) {
        // If same clientId is already connected and not a phone redial, refuse duplicate join
        if (
          existingPlayer.clientId === clientId &&
          existingPlayer.connected &&
          claimsExtra?.source !== "phone" &&
          !normalizedPhone
        ) {
          return "errors:game.playerAlreadyConnected"
        }

        // Roster names and IDs are host-editable. Count the signed browser
        // principal on a new-device rebind before any player mutation.
        const admission = admitBilledParticipant(
          this.contentOwnerId,
          this.gameId,
          `roster:${rosterEntry.rosterPlayerId}`,
          () => null,
          `client:${clientId}`,
          true,
        )

        if (admission) {
          return admission
        }

        const oldClientId = existingPlayer.clientId
        const oldSocketId = existingPlayer.id
        const replacesConnection =
          existingPlayer.connected && oldSocketId !== socket.id

        socket.join(this.gameId)

        if (oldClientId !== clientId) {
          this.roster.clientIndex.delete(oldClientId)
          this.playerManager.updateClientId(oldSocketId, clientId)
          this.round.updateCheckpointClientId(oldClientId, clientId)
          this.extensionSession?.rebindPlayerClientId(oldClientId, clientId)
        }

        this.playerManager.updateSocketId(oldSocketId, socket.id)
        this.round.updatePlayerId(oldSocketId, socket.id)
        existingPlayer.connected = true
        existingPlayer.username =
          rosterEntry.displayName || existingPlayer.username

        rosterEntry.clientId = clientId
        rosterEntry.status = "connected"
        rosterEntry.timedOut = false
        rosterEntry.lastSeenAt = Date.now()

        if (claimsExtra?.source) {
          rosterEntry.source = claimsExtra.source
        } else if (normalizedPhone) {
          rosterEntry.source = "phone"
        }

        this.roster.clientIndex.set(clientId, rosterEntry.rosterPlayerId)

        this.notifyPlayerUpdated(oldSocketId, existingPlayer, false)

        if (replacesConnection) {
          this.io.in(oldSocketId).disconnectSockets(true)
        }

        const oldStatus = this.playerStatus.get(oldSocketId)

        if (oldStatus) {
          this.playerStatus.delete(oldSocketId)
          this.playerStatus.set(socket.id, oldStatus)
        }

        const status = oldStatus ??
          this.lastBroadcastStatus ?? {
            name: STATUS.WAIT,
            data: { text: "game:waitingForPlayers" },
          }

        socket.emit(EVENTS.GAME.SUCCESS_JOIN, {
          gameId: this.gameId,
          username: existingPlayer.username,
          gameMode: this.gameMode,
          presentationMode: this.extensionSession ? "extensions" : "legacy",
        })

        if (this.started) {
          socket.emit(EVENTS.PLAYER.SUCCESS_RECONNECT, {
            gameId: this.gameId,
            gameMode: this.gameMode,
            presentationMode: this.extensionSession ? "extensions" : "legacy",
            currentQuestion: this.round.getReconnectInfo(),
            status,
            player: {
              username: existingPlayer.username,
              points: existingPlayer.points,
            },
          })
        }

        this.playerManager.broadcastCount()
        this.broadcastExtensionState()
        this.broadcastHostPresence()

        this.recordActivityParticipant(
          "player.reconnected",
          claimsExtra?.source === "phone" || normalizedPhone ? "phone" : "web",
        )

        return null
      }
    }

    // 4. For brand-new joins (not rebinding an existing Player), check lock unless pre-registered in roster
    if (this._locked && !rosterEntry) {
      return "errors:game.locked"
    }

    let finalUsername = rosterEntry?.displayName ?? username

    if (this._settings.generatedUsernames && !rosterEntry) {
      const taken = this.playerManager.getAll().map((player) => player.username)
      finalUsername = createNickname(taken)
    }

    if (!finalUsername) {
      return "errors:auth.usernameTooShort"
    }

    const billingRosterId =
      rosterEntry?.rosterPlayerId ??
      claimsExtra?.rosterPlayerId ??
      generateRosterPlayerId()
    const billingIdentity =
      rosterEntry?.preRegistered ||
      normalizedPhone ||
      claimsExtra?.rosterPlayerId
        ? `roster:${billingRosterId}`
        : `client:${clientId}`
    const error = admitBilledParticipant(
      this.contentOwnerId,
      this.gameId,
      billingIdentity,
      () => this.playerManager.join(socket, finalUsername),
      `client:${clientId}`,
    )

    if (error) {
      return error
    }

    this.roster.recordBrowserJoin({
      rosterEntry,
      clientId,
      finalUsername,
      normalizedPhone,
      claimsExtra: { ...claimsExtra, rosterPlayerId: billingRosterId },
    })

    if (this.extensionSession) {
      this.extensionSession.onPlayerJoin(clientId)
      this.broadcastExtensionState()
    }

    // If the game has already started when a phone/rostered participant joins, send current status
    if (this.started && this.lastBroadcastStatus) {
      socket.emit(EVENTS.GAME.STATUS, this.lastBroadcastStatus)
    }

    this.broadcastHostPresence()

    this.recordActivityParticipant(
      "player.joined",
      claimsExtra?.source === "phone" || normalizedPhone ? "phone" : "web",
    )

    return null
  }

  /**
   * Direct server-side join/rebind for the authenticated local Yemot pilot gateway.
   * Ensures phone callers appear in PlayerManager, host leaderboard, and HostPresenceSnapshot
   * even without a browser WebSocket client.
   */
  joinOrRebindPhoneCaller(
    ...args: Parameters<GamePhoneController["joinOrRebindPhoneCaller"]>
  ): ReturnType<GamePhoneController["joinOrRebindPhoneCaller"]> {
    if (!allowsNativePhoneMutation(this)) {
      return { ok: false, error: "errors:auth.unauthorized" }
    }

    return this.phone.joinOrRebindPhoneCaller(...args)
  }

  disconnectPhoneCallerByRosterId(
    ...args: Parameters<GamePhoneController["disconnectPhoneCallerByRosterId"]>
  ) {
    if (!allowsNativePhoneMutation(this)) {
      return false
    }

    return this.phone.disconnectPhoneCallerByRosterId(...args)
  }

  dispose() {
    this.playerManager.cancelQueuedCount()
    this.cancelFinishedPresence()
    this.cancelAnswerPresence()
    this.recordActivityEnded("room_closed")
    markPhoneRoomClosed(this.gameId)
    this.presentationLaunch?.dispose()
    this.round.dispose()
    this.cancelManagerGrace()
  }

  waitForManager(onTimeout: () => void) {
    this.cancelManagerGrace()
    this.managerGraceTimer = setTimeout(() => {
      this.managerGraceTimer = null

      if (!this._manager.connected && !this.started) {
        onTimeout()
      }
    }, MANAGER_GRACE_SECONDS * SECOND_MS)
  }

  private cancelManagerGrace() {
    if (this.managerGraceTimer) {
      clearTimeout(this.managerGraceTimer)
      this.managerGraceTimer = null
    }
  }

  kickPlayer(playerId: string) {
    const player = this.playerManager.findById(playerId)

    if (this.playerManager.kick(playerId)) {
      this.round.endIfEveryoneAnswered()
      this.playerStatus.delete(playerId)

      if (player) {
        this.roster.afterKick(player.clientId)
      }

      if (this.extensionSession && player) {
        this.extensionSession.onPlayerKicked(player.clientId)
        this.broadcastExtensionState()
      }

      this.broadcastHostPresence()

      if (player?.connected) {
        this.recordActivityParticipant(
          "player.disconnected",
          player.id.startsWith("phone-sock-") ? "phone" : "web",
        )
      }
    }
  }

  // Reconnect

  reconnect(socket: Socket) {
    this.flushFinishedPresence()
    const clientId = getClientId(socket)

    if (
      this._manager.clientId === clientId &&
      (!socket.data.claims || socket.data.claims.role === SESSION_ROLES.MANAGER)
    ) {
      this.reconnectManager(socket)

      return
    }

    this.reconnectPlayer(socket)
  }

  private reconnectManager(socket: Socket) {
    socket.join(this.gameId)
    this.spectatorSocketIds.delete(socket.id)
    this.managerSockets.add(socket.id)
    if (
      !this._manager.connected ||
      !this.io.sockets.sockets.get(this._manager.id)?.connected
    ) {
      this._manager.id = socket.id
    }
    this._manager.connected = true
    this.cancelManagerGrace()

    const status = (() => {
      if (this.managerStatus) {
        return this.managerStatus
      }

      if (this.lastBroadcastStatus) {
        return this.lastBroadcastStatus
      }

      return {
        name: STATUS.SHOW_ROOM,
        data: {
          text: "game:waitingForPlayers",
          inviteCode: this.inviteCode,
        },
      }
    })()

    socket.emit(EVENTS.MANAGER.SUCCESS_RECONNECT, {
      gameId: this.gameId,
      hostControlRevision: this.hostControlRevision,
      inviteCode: this.inviteCode,
      settings: this._settings,
      locked: this._locked,
      currentQuestion: this.round.getReconnectInfo(),
      status,
      players: this.playerManager.getAll(),
    })
    socket.emit(EVENTS.GAME.TOTAL_PLAYERS, this.playerManager.joinedCount())
    socket.emit(EVENTS.MANAGER.HOST_PRESENCE, this.getHostPresenceSnapshot())

    if (this.round.isCurrentlyAcceptingAnswers) {
      socket.emit(EVENTS.GAME.COOLDOWN, this.round.getRemainingSeconds())
    }

    sendSessionSnapshot(socket, {
      session: this.extensionSession,
      role: "manager",
      players: this.players,
      hostContext: {
        settings: this._settings,
        controlRevision: this.hostControlRevision,
        mutationSocketId: this.mutationReceiptSocketId,
        historySocketId: this.historyReceiptSocketId,
      },
    })

    registry.reactivateGame(this.gameId)
    console.log(`Manager reconnected to game ${this.inviteCode}`)
  }

  private reconnectPlayer(socket: Socket) {
    const clientId = getClientId(socket)

    if (!this.allowsBrowserPhoneIdentity(clientId)) {
      socket.emit(EVENTS.GAME.RESET, "errors:auth.unauthorized")

      return
    }

    const player = this.playerManager.findByClientId(clientId)

    if (!player) {
      return
    }

    socket.join(this.gameId)

    const oldSocketId = player.id
    const replacesConnection = player.connected && oldSocketId !== socket.id
    this.playerManager.updateSocketId(oldSocketId, socket.id)
    this.round.updatePlayerId(oldSocketId, socket.id)
    player.connected = true

    this.roster.markConnected(clientId)

    this.notifyPlayerUpdated(oldSocketId, player)

    if (replacesConnection) {
      this.io.in(oldSocketId).disconnectSockets(true)
    }

    const status = this.playerStatus.get(oldSocketId) ??
      this.lastBroadcastStatus ?? {
        name: STATUS.WAIT,
        data: { text: "game:waitingForPlayers" },
      }

    if (
      status.name === STATUS.SELECT_ANSWER &&
      this.round.isCurrentlyAcceptingAnswers
    ) {
      const remaining = this.round.getRemainingSeconds()

      if (remaining !== null && remaining !== undefined) {
        ;(status.data as Record<string, unknown>).remainingTime = remaining
      }
    }

    const oldStatus = this.playerStatus.get(oldSocketId)

    if (oldStatus) {
      this.playerStatus.delete(oldSocketId)
      this.playerStatus.set(socket.id, oldStatus)
    }

    socket.emit(EVENTS.PLAYER.SUCCESS_RECONNECT, {
      gameId: this.gameId,
      gameMode: this.gameMode,
      presentationMode: this.extensionSession ? "extensions" : "legacy",
      currentQuestion: this.round.getReconnectInfo(),
      status,
      player: { username: player.username, points: player.points },
    })
    this.playerManager.broadcastCount()
    this.broadcastHostPresence()

    if (this.round.isCurrentlyAcceptingAnswers) {
      socket.emit(EVENTS.GAME.COOLDOWN, this.round.getRemainingSeconds())
    }

    sendSessionSnapshot(socket, {
      session: this.extensionSession,
      role: "player",
      players: this.players,
    })

    if (oldSocketId !== socket.id) {
      this.recordActivityParticipant("player.reconnected")
    }

    console.log(
      `Player ${player.username} reconnected to game ${this.inviteCode}`,
    )
  }

  // Disconnect helpers

  /** Returns true only when this disconnection leaves the room without any host. */
  setManagerDisconnected(socketId = this._manager.id): boolean {
    if (!this.managerSockets.delete(socketId)) {
      return false
    }

    if (this.mutationReceiptSocketId === socketId) {
      this.mutationReceiptSocketId = undefined
    }
    if (this.historyReceiptSocketId === socketId) {
      this.historyReceiptSocketId = undefined
    }
    const replacement = this.connectedManagerSockets[0]
    if (replacement) {
      if (this._manager.id === socketId) {
        this._manager.id = replacement
      }
      return false
    }
    this._manager.connected = false
    return true
  }

  removePlayer(socketId: string): Player | undefined {
    const existingPlayer = this.playerManager.findById(socketId)

    if (existingPlayer) {
      if (this.roster.shouldKeepParticipant(existingPlayer.clientId)) {
        this.setPlayerDisconnected(socketId, false)

        return existingPlayer
      }

      this.roster.forgetClient(existingPlayer.clientId)
    }

    const player = this.playerManager.remove(socketId)

    if (player) {
      this.round.endIfEveryoneAnswered()
      const managers = this.connectedManagerSockets
      if (managers.length > 0) {
        this.io.to(managers).emit(EVENTS.MANAGER.REMOVE_PLAYER, player.id)
      }
      this.playerManager.broadcastCount()
      this.broadcastHostPresence()

      if (player.connected) {
        this.recordActivityParticipant(
          "player.disconnected",
          player.id.startsWith("phone-sock-") ? "phone" : "web",
        )
      }
    }

    return player
  }

  setPlayerDisconnected(
    socketId: string,
    timedOut = false,
    publication: "immediate" | "native-disconnect" = "immediate",
  ) {
    const wasConnected =
      this.playerManager.findById(socketId)?.connected === true
    // Decide before endIfEveryoneAnswered can advance an active round. Keep
    // ordinary callers, active gameplay and survey SUMMARY synchronous.
    const deferFinishedPublicPresence =
      publication === "native-disconnect" &&
      wasConnected &&
      this.canDeferFinishedPresence()
    const deferFinishedPlayerCount =
      deferFinishedPublicPresence &&
      !this._manager.connected &&
      this.spectatorSocketIds.size === 0

    if (!deferFinishedPlayerCount) {
      this.playerManager.flushQueuedCount()
    }

    this.playerManager.setDisconnected(socketId)

    // Publish the latest terminal participant count after same-turn disconnects.
    // Every host/audience, active-game and direct-call COUNT stays synchronous.
    if (deferFinishedPlayerCount) {
      this.playerManager.queueCount(() => this.canDeferFinishedPresence())
    } else {
      this.playerManager.broadcastCount()
    }

    this.round.endIfEveryoneAnswered()

    const player = this.playerManager.findById(socketId)

    if (player) {
      this.roster.markDisconnected(player.clientId, player.points, timedOut)

      this.notifyPlayerUpdated(socketId, player, timedOut)
    }

    this.broadcastHostPresence(deferFinishedPublicPresence)

    if (wasConnected) {
      this.recordActivityParticipant(
        "player.disconnected",
        socketId.startsWith("phone-sock-") ? "phone" : "web",
      )
    }
  }

  private notifyPlayerUpdated(
    previousId: string,
    player: Player,
    timedOut = false,
  ) {
    const managers = this.connectedManagerSockets
    if (managers.length > 0) {
      this.io
        .to(managers)
        .emit(EVENTS.MANAGER.PLAYER_UPDATED, { previousId, player, timedOut })
    }
  }

  // Game flow

  abortCooldown() {
    this.flushFinishedPresence()
    this.round.noteManualVoteCompletion()
    this.cooldown.abort()
  }

  getVoteCompletionReason() {
    return this.round.getVoteCompletionReason()
  }

  async start(socket: Socket) {
    this.flushFinishedPresence()

    // Product launch is host-owned, before billing or any game/theme timeline.
    if (!this.started && this.presentationLaunch) {
      if (
        !this.hasManagerSocket(socket.id) ||
        this.presentationLaunch.advance()
      ) {
        return
      }
    }

    if (!this.started) {
      const away = this.playerManager.getAll().filter((p) => !p.connected)

      for (const player of away) {
        if (!this.roster.shouldKeepParticipant(player.clientId)) {
          this.removePlayer(player.id)
        }
      }
    }

    if (
      !this.started &&
      this.playerManager.count() > 0 &&
      this.hasManagerSocket(socket.id)
    ) {
      const error = startBilledGame(this.contentOwnerId, this.gameId)

      if (error) {
        socket.emit(EVENTS.GAME.ERROR_MESSAGE, error)

        return
      }
    }

    const wasStarted = this.started
    const starting = this.round.start(socket)

    if (!wasStarted && this.started) {
      this.recordActivityStarted()
    }

    await starting
    this.broadcastHostPresence()
  }

  selectAnswer(
    socket: Socket,
    answerIds: number[],
    scope?: { epoch?: number; questionId?: string },
  ) {
    if (!this.allowsBrowserPhoneIdentity(getClientId(socket))) {
      return { accepted: false, reason: "phone_protocol_required" }
    }

    if (this.showCoordinator?.isSceneActive()) {
      return { accepted: false, reason: "scene_active" as const }
    }

    // Legacy clients omit both fields. Supplied identities belong to the public
    // extension session, not RoundManager's separate cancellation generation.
    if (scope?.epoch !== undefined || scope?.questionId !== undefined) {
      if (
        !Number.isSafeInteger(scope.epoch) ||
        (scope.epoch ?? -1) < 0 ||
        !scope.questionId ||
        !this.extensionSession
      ) {
        return { accepted: false, reason: "invalid_answer_scope" }
      }

      if (scope.epoch !== this.extensionSession.currentEpoch) {
        return { accepted: false, reason: "stale_epoch" }
      }

      if (scope.questionId !== this.extensionSession.getCurrentQuestionId()) {
        return { accepted: false, reason: "stale_question" }
      }
    }

    return this.round.selectAnswer(socket, answerIds)
  }

  advance() {
    this.flushFinishedPresence()

    if (this.showCoordinator?.isSceneActive()) {
      this.showCoordinator.advanceScene()

      return
    }

    this.round.advance()
  }
}

export default Game
