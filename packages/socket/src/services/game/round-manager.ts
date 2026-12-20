// oxlint-disable typescript/no-unnecessary-condition -- Preserve authoritative runtime guards for sparse authored data.
import {
  ANSWER_TIMER_SECONDS,
  EVENTS,
  MAX_POINTS,
  MEDIA_TYPES,
  NO_TIME_LIMIT,
  QUESTION_LEAD_IN_SECONDS,
  QUIZZ_MODES,
} from "@razzia/common/constants"
import { isEstimationOptions } from "@razzia/common/questions/options"
import {
  type Answer,
  type GameResult,
  type GameSettings,
  type GameUpdateQuestion,
  type Player,
  type Question,
  type QuestionResult,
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
  resolveQuestionPlayMode,
  type AnswerTimerSnapshot,
  type RevealDistributionSnapshot,
} from "@razzia/extensions/core"
import { evaluatePreviousScreen } from "@razzia/extensions/gameplay"
import {
  RoundCheckpointStore,
  restoreCheckpointData,
  rebindLedgerPlayer,
  RoundScheduling,
  recomputeScoresFromLedger,
  createRevealDistribution,
  type LedgerQuestionEntry,
  type ShowRoundHooks,
} from "@razzia/extensions/server"

export type { QuestionCheckpoint } from "@razzia/extensions/server"

import { CooldownTimer } from "@razzia/socket/services/game/cooldown-timer"
import { PlayerManager } from "@razzia/socket/services/game/player-manager"
import { QUESTION_SCORING } from "@razzia/socket/services/scoring"
import {
  countAnswers,
  type ScoredPlayer,
} from "@razzia/socket/services/scoring/round"
import { orderToPoint, timeToPoint } from "@razzia/socket/utils/game"
import { SECOND_MS } from "@razzia/socket/utils/sleep"
import { nanoid } from "nanoid"
type BroadcastFn = <T extends Status>(
  _status: T,
  _data: StatusDataMap[T],
) => void
type SendFn = <T extends Status>(
  _target: string,
  _status: T,
  _data: StatusDataMap[T],
) => void

export interface RoundManagerOptions extends ShowRoundHooks {
  directQuestionHandoff?: boolean
  atelierEntrance?: boolean
  quizz: Quizz
  players: PlayerManager
  cooldown: CooldownTimer
  io: Server
  gameId: string
  getManagerId: () => string
  getManagerRecipients?: () => string[]
  broadcast: BroadcastFn
  onAnswerTimerChanged?(timer: AnswerTimerSnapshot): void
  send: SendFn
  onNewQuestion: () => void
  /** Durable results are independent of presentation completion. */
  onResultsReady?: (_result: GameResult) => boolean
  onGameFinished: (_result: GameResult) => void
  getSettings: () => GameSettings
}

interface RoundStep {
  name: string
  gameModes: QuizzMode[]
  skip?: () => boolean
  enter: () => void
  delay: (_settings: GameSettings) => number
}

export interface GamePauseSnapshot {
  paused: boolean
  remainingMs: number | null
  deadline: number | null
}

export interface AnswerSubmissionResult {
  accepted: boolean
  reason?:
    | "player_not_found"
    | "not_accepting_answers"
    | "game_paused"
    | "duplicate_answer"
    | "invalid_answer"
}

export class RoundManager {
  private readonly opts: RoundManagerOptions
  private readonly steps: RoundStep[]
  private started = false
  private currentQuestion = 0
  private currentStep = -1
  private playersAnswers: Answer[] = []
  private startTime = 0
  private votingStartsAt: number | null = null
  private votingEndsAt: number | null = null
  private votingDurationSeconds = NO_TIME_LIMIT
  private acceptingAnswers = false
  private voteCompletion: "elapsed" | "manual" | "allAnswered" | null = null
  private leaderboard: Player[] = []
  private tempOldLeaderboard: Player[] | null = null
  private questionsHistory: QuestionResult[] = []
  private resultId: string | null = null
  private resultDate: string | null = null
  private completedResult: GameResult | null = null
  private resultsPersisted = false
  private paused = false
  private pausedAt: number | null = null
  private generation = 0
  private readonly scheduling: RoundScheduling
  private readonly checkpoints = new RoundCheckpointStore()
  private readonly questionLedger = new Map<number, LedgerQuestionEntry>()
  private latestRevealDistribution: RevealDistributionSnapshot | null = null
  constructor(opts: RoundManagerOptions) {
    this.opts = opts
    this.scheduling = new RoundScheduling({
      tickMs: SECOND_MS,
      isPaused: () => this.paused,
      isStarted: () => this.started,
      generation: () => this.generation,
      isInterlude: () => this.currentStep === this.getInterludeStepIndex(),
      autoAdvanceEnabled: () => this.opts.getSettings().autoAdvance.enable,
      emitAutoAdvance: (state) => {
        const managers =
          this.opts.getManagerRecipients?.() ?? this.opts.getManagerId()

        if (managers.length > 0) {
          this.opts.io.to(managers).emit(EVENTS.MANAGER.AUTO_ADVANCE, state)
        }
      },
      advance: () => this.advance(),
    })
    const steps: RoundStep[] = [
      {
        name: "reveal",
        gameModes: [QUIZZ_MODES.QUIZ, QUIZZ_MODES.SURVEY],
        enter: () => {
          this.showResults()
        },
        delay: (settings) => {
          if (this.opts.hasAuthoredResultsScene?.(this.currentQuestion)) {
            return 0
          }

          return (
            this.opts.quickResultsHoldSeconds?.() ??
            settings.autoAdvance.responsesDelay
          )
        },
      },
      {
        name: "leaderboard",
        gameModes: [QUIZZ_MODES.QUIZ],
        skip: () => {
          if (this.isSurvey()) {
            return true
          }

          if (this.opts.shouldShowLeaderboard) {
            const currentCat = this.question.category?.trim()
            const nextCat =
              this.opts.quizz.questions[
                this.currentQuestion + 1
              ]?.category?.trim()
            const show = this.opts.shouldShowLeaderboard({
              currentQuestionIndex: this.currentQuestion,
              currentCategory: currentCat,
              nextCategory: nextCat,
              totalQuestions: this.opts.quizz.questions.length,
            })

            return !show
          }

          return this.isLastQuestion() || this.isSameCategoryNext()
        },
        enter: () => {
          this.showLeaderboard()
        },
        delay: (settings) => settings.autoAdvance.leaderboardDelay,
      },
      {
        name: "interlude",
        gameModes: [QUIZZ_MODES.QUIZ, QUIZZ_MODES.SURVEY],
        skip: () => {
          if (this.isLastQuestion()) {
            return true
          }

          if (this.opts.hasInterlude) {
            return !this.opts.hasInterlude(this.currentQuestion)
          }

          return true
        },
        enter: () => {
          this.showInterlude()
        },
        delay: () => 0,
      },
    ]
    this.steps = steps
  }
  getAnsweredPlayerIds(): Set<string> {
    return new Set(this.playersAnswers.map((a) => a.playerId))
  }
  getHostAnsweredPlayerIds(): Set<string> {
    // Reveal clears the live vote buffer, but the host still needs the scored
    // question's answers. Its ledger also follows socket identity on reconnect.
    // A new question, replay or cancelled vote clears the reveal snapshot.
    const answers = this.latestRevealDistribution
      ? (this.questionLedger.get(this.currentQuestion)?.answers ??
        this.playersAnswers)
      : this.playersAnswers

    return new Set(answers.map((answer) => answer.playerId))
  }
  hasPlayerAnswered(playerId: string): boolean {
    return this.playersAnswers.some((a) => a.playerId === playerId)
  }
  getPlayerSubmittedAnswer(playerId: string): number[] | null {
    return (
      this.playersAnswers.find((a) => a.playerId === playerId)?.answerIds ??
      null
    )
  }
  isStarted(): boolean {
    return this.started
  }
  get currentQuestionIndex(): number {
    return this.currentQuestion
  }
  get isCurrentlyAcceptingAnswers(): boolean {
    return this.acceptingAnswers && !this.paused
  }
  get isPaused(): boolean {
    return this.paused
  }
  getPauseSnapshot(): GamePauseSnapshot {
    const candidates = [
      this.opts.cooldown.remainingMs,
      ...this.scheduling.remainingCandidates(),
    ].filter((value): value is number => value !== null)
    const remainingMs = candidates.length > 0 ? Math.min(...candidates) : null

    return {
      paused: this.paused,
      remainingMs,
      deadline:
        !this.paused && remainingMs !== null ? Date.now() + remainingMs : null,
    }
  }
  getRemainingSeconds(): number {
    const timer = this.getAnswerTimerSnapshot()

    return timer ? Math.ceil(timer.remainingMs / SECOND_MS) : 0
  }
  getAnswerTimerSnapshot(): AnswerTimerSnapshot | null {
    const { cooldown } = this.opts
    const { remainingMs } = cooldown
    const startsAt = this.votingStartsAt

    if (
      !this.acceptingAnswers ||
      startsAt === null ||
      this.votingEndsAt === null ||
      remainingMs === null ||
      remainingMs <= 0
    ) {
      return null
    }

    return {
      questionIndex: this.currentQuestion,
      startsAt,
      durationSeconds: Math.max(
        1,
        Math.round((this.votingEndsAt - startsAt) / SECOND_MS),
      ),
      remainingMs,
      deadline: cooldown.deadlineAt,
      paused: this.paused,
    }
  }
  get currentLeaderboard(): readonly Player[] {
    return this.leaderboard
  }
  get currentStepName(): string | null {
    if (this.currentStep < 0 || this.currentStep >= this.steps.length) {
      return null
    }

    return this.steps[this.currentStep].name
  }
  private get question(): Question {
    return this.opts.quizz.questions[this.currentQuestion]
  }
  private isAskingQuestion(): boolean {
    return this.currentStep < 0
  }
  private isLastQuestion(): boolean {
    return !this.opts.quizz.questions[this.currentQuestion + 1]
  }
  private isSameCategoryNext(): boolean {
    const category = this.question.category?.trim()
    const next = this.opts.quizz.questions[this.currentQuestion + 1]

    return Boolean(category) && next?.category?.trim() === category
  }
  get currentEpoch(): number {
    return this.generation
  }
  isSurvey(): boolean {
    const q = this.question

    return resolveQuestionPlayMode(q, this.opts.quizz.gameMode) === "survey"
  }
  private getInterludeStepIndex(): number {
    return this.steps.findIndex((s) => s.name === "interlude")
  }

  // ── Generation & Async Cancellation ─────────────────────────────────────

  private cancellableSleep(seconds: number, generation: number) {
    return this.scheduling.cancellableSleep(seconds, generation)
  }
  private cancelPendingAsync() {
    this.scheduling.cancelPendingAsync()
  }
  clearAutoAdvance() {
    this.scheduling.clearAutoAdvance()
  }
  // Apply the optional auto-advance switch without interrupting voting,
  // authored scene transitions or the active mandatory reveal hold.
  onAutoAdvanceToggle(enabled: boolean): void {
    if (!this.started || this.currentStep < 0) {
      return
    }

    const step = this.steps[this.currentStep]

    if (!step || (step.name !== "reveal" && step.name !== "leaderboard")) {
      return
    }

    const forced =
      step.name === "reveal" &&
      typeof this.opts.quickResultsHoldSeconds?.() === "number"

    if (forced) {
      return
    }

    if (!enabled) {
      this.clearAutoAdvance()

      return
    }

    const delay = step.delay(this.opts.getSettings())

    if (delay > 0) {
      this.scheduleAutoAdvance(delay)
    }
  }

  private clearInterludeTimer() {
    this.scheduling.clearInterludeTimer()
  }
  private scheduleAutoAdvance(delay: number, force = false) {
    const minimumMs =
      this.steps[this.currentStep]?.name === "reveal"
        ? (this.opts.minimumResultsHoldMs?.(this.isSurvey()) ?? 0)
        : 0
    // Authored delays retain the existing game-speed contract. The shared native
    // result clock is real time, so convert only its minimum into scheduler ticks.
    this.scheduling.scheduleAutoAdvance(
      Math.max(delay, minimumMs / SECOND_MS),
      force,
    )
  }
  private captureCheckpoint(index: number): void {
    this.checkpoints.capture(index, {
      players: this.opts.players.getAll(),
      leaderboard: this.leaderboard,
      tempOldLeaderboard: this.tempOldLeaderboard,
      questionsHistory: this.questionsHistory,
      questionLedger: this.questionLedger,
    })
  }
  getCheckpoints(): number[] {
    return this.checkpoints.list()
  }
  replayFromCheckpoint(targetIndex: number): boolean {
    if (!this.started) {
      return false
    }

    if (targetIndex < 0 || targetIndex > this.currentQuestion) {
      return false
    }

    const cp = this.checkpoints.get(targetIndex)

    if (!cp) {
      return false
    }

    // Invalidate stale async operations
    this.generation += 1
    this.cancelPendingAsync()
    this.clearAutoAdvance()
    this.clearInterludeTimer()
    this.opts.cooldown.abort()
    this.acceptingAnswers = false
    const restored = restoreCheckpointData(cp, this.opts.players.getAll())
    this.opts.players.replace(restored.players)
    this.leaderboard = restored.leaderboard
    this.tempOldLeaderboard = restored.tempOldLeaderboard
    this.questionsHistory = restored.questionsHistory

    if (restored.questionLedger) {
      this.questionLedger.clear()
      for (const [key, value] of restored.questionLedger) {
        this.questionLedger.set(key, value)
      }
    }

    this.playersAnswers = []
    this.latestRevealDistribution = null
    this.checkpoints.pruneAfter(targetIndex)
    this.currentQuestion = targetIndex
    this.opts.onReplayCheckpoint?.(targetIndex)

    // Progress afresh into restored question
    void this.newQuestion()

    return true
  }
  getHistory(questionIndex?: number): QuestionResult[] | QuestionResult | null {
    if (questionIndex !== undefined) {
      return this.questionsHistory[questionIndex] ?? null
    }

    return this.questionsHistory
  }
  getQuestionLedgerEntry(
    questionIndex: number,
  ): LedgerQuestionEntry | undefined {
    return this.questionLedger.get(questionIndex)
  }
  getRevealDistribution(): RevealDistributionSnapshot | null {
    return this.latestRevealDistribution
  }

  // ── Authoritative Controls ──────────────────────────────────────────────

  pauseGame(): boolean {
    if (!this.started || this.paused) {
      return false
    }

    this.paused = true
    this.pausedAt = Date.now()
    this.opts.cooldown.pause()
    this.scheduling.pause()

    return true
  }
  resumeGame(): boolean {
    if (!this.started || !this.paused) {
      return false
    }

    const pausedFor = this.pausedAt === null ? 0 : Date.now() - this.pausedAt
    this.paused = false
    this.pausedAt = null

    if (this.acceptingAnswers) {
      this.startTime += pausedFor
    }

    this.opts.cooldown.resume()
    this.scheduling.resume()

    if (this.votingStartsAt !== null && this.currentStep < 0) {
      this.votingStartsAt += pausedFor

      this.votingEndsAt = this.opts.cooldown.deadlineAt
      const timer = this.getAnswerTimerSnapshot()

      if (timer && this.opts.onAnswerTimerChanged) {
        this.opts.onAnswerTimerChanged(timer)
      } else {
        this.broadcastVotingQuestion()
      }
    }

    this.endIfEveryoneAnswered()

    return true
  }
  adjustAnswerTimer(questionIndex: number, remainingSeconds: number): boolean {
    if (
      !this.acceptingAnswers ||
      questionIndex !== this.currentQuestion ||
      this.votingDurationSeconds === NO_TIME_LIMIT ||
      !Number.isSafeInteger(remainingSeconds) ||
      remainingSeconds < ANSWER_TIMER_SECONDS.MIN_REMAINING ||
      remainingSeconds > ANSWER_TIMER_SECONDS.MAX ||
      !this.opts.cooldown.adjustRemaining(remainingSeconds)
    ) {
      return false
    }

    this.votingEndsAt =
      this.opts.cooldown.deadlineAt ??
      (this.pausedAt ?? Date.now()) + remainingSeconds * SECOND_MS
    const timer = this.getAnswerTimerSnapshot()

    if (timer) {
      this.opts.onAnswerTimerChanged?.(timer)
    }

    return true
  }
  endTimer(): boolean {
    if (!this.started || !this.acceptingAnswers || this.paused) {
      return false
    }

    this.voteCompletion = "manual"
    this.acceptingAnswers = false
    this.opts.cooldown.abortImmediately()

    return true
  }
  getVoteCompletionReason() {
    return this.voteCompletion
  }
  noteManualVoteCompletion(): void {
    if (this.acceptingAnswers) {
      this.voteCompletion = "manual"
    }
  }
  nextScreen(): boolean {
    if (!this.started) {
      return false
    }

    // Do NOT silently skip scoring while accepting answers
    if (this.isAskingQuestion()) {
      return false
    }

    this.clearAutoAdvance()
    this.clearInterludeTimer()
    this.runStep(this.currentStep + 1)

    return true
  }
  skipScreen(): boolean {
    return this.nextScreen()
  }
  canPrevious() {
    return evaluatePreviousScreen({
      started: this.started,
      acceptingAnswers: this.acceptingAnswers,
      currentQuestion: this.currentQuestion,
      currentStep: this.currentStep,
      answersReceived: this.playersAnswers.length,
      canPreviousTimelineStep: this.opts.canPreviousTimelineStep,
    })
  }
  cancelActiveVote(): boolean {
    if (!this.started) {
      return false
    }

    this.generation += 1
    this.cancelPendingAsync()
    this.clearAutoAdvance()
    this.clearInterludeTimer()
    this.acceptingAnswers = false
    this.opts.cooldown.abort()
    this.playersAnswers = []
    this.latestRevealDistribution = null

    return true
  }
  getAnswerCount(): number {
    return this.playersAnswers.length
  }
  reopenQuestion(targetIndex: number): boolean {
    if (!this.started) {
      this.started = true
    }

    if (targetIndex < 0 || targetIndex >= this.opts.quizz.questions.length) {
      return false
    }

    this.generation += 1
    this.cancelPendingAsync()
    this.clearAutoAdvance()
    this.clearInterludeTimer()
    this.acceptingAnswers = false
    this.opts.cooldown.abort()
    this.playersAnswers = []
    this.latestRevealDistribution = null

    // Invalidate old attempt in ledger and questionsHistory
    this.questionLedger.delete(targetIndex)
    /* oxlint-disable typescript/no-dynamic-delete -- Remove a keyed optional override from its mutable dictionary without replacing object identity. */
    delete (
      this.questionsHistory as Record<number, QuestionResult | undefined>
    )[targetIndex]

    // Recompute player scores and streaks from remaining active ledger
    /* oxlint-enable typescript/no-dynamic-delete */
    const recomputed = recomputeScoresFromLedger(
      this.opts.players.getAll(),
      Array.from(this.questionLedger.values()),
      QUESTION_SCORING,
    )
    this.opts.players.replace(recomputed)
    this.leaderboard = recomputed
    this.tempOldLeaderboard = null
    this.opts.onQuestionScored?.(recomputed)
    this.currentQuestion = targetIndex
    this.opts.onReplayCheckpoint?.(targetIndex)
    void this.newQuestion()

    return true
  }
  showCompletedQuestionResults(targetQuestionIndex: number): boolean {
    if (
      targetQuestionIndex < 0 ||
      targetQuestionIndex >= this.questionsHistory.length
    ) {
      return false
    }

    const historyItem = this.questionsHistory[targetQuestionIndex]

    if (!historyItem) {
      return false
    }

    this.clearAutoAdvance()
    this.clearInterludeTimer()
    this.acceptingAnswers = false
    this.currentQuestion = targetQuestionIndex
    this.currentStep = 0
    const counts: Record<number, number> = {}
    for (let i = 0; i < historyItem.answers.length; i += 1) {
      counts[i] = 0
    }
    for (const pa of historyItem.playerAnswers) {
      if (Array.isArray(pa.answerIds)) {
        for (const id of pa.answerIds) {
          if (typeof id === "number" && id in counts) {
            counts[id] += 1
          }
        }
      }
    }
    const targetQ = this.opts.quizz.questions[targetQuestionIndex]
    this.opts.send(this.opts.getManagerId(), STATUS.SHOW_RESPONSES, {
      ...targetQ,
      questionNumber: targetQuestionIndex + 1,
      questionId: this.opts.getQuestionId?.(targetQuestionIndex),
      solutions: this.isSurvey() ? undefined : targetQ.solutions,
      responses: counts,
    })
    this.opts.io.to(this.opts.gameId).emit(EVENTS.GAME.UPDATE_QUESTION, {
      current: targetQuestionIndex + 1,
      total: this.opts.quizz.questions.length,
    })

    return true
  }
  previousScreen(): boolean {
    if (!this.started) {
      return false
    }

    this.clearAutoAdvance()
    this.clearInterludeTimer()

    // 0. Active voting or question in progress before reveal
    if (this.acceptingAnswers || this.currentStep < 0) {
      this.cancelActiveVote()

      if (this.opts.onPreviousTimelineStep) {
        return this.opts.onPreviousTimelineStep()
      }

      if (this.currentQuestion > 0) {
        return this.reopenQuestion(this.currentQuestion - 1)
      }

      return false
    }

    // 1. If at interlude (step 2) or later:
    if (this.currentStep > 1) {
      let target = this.currentStep - 1

      while (target > 0 && this.steps[target]?.skip?.()) {
        target -= 1
      }

      this.currentStep = target
      this.steps[target].enter()

      return true
    }

    // 2. If at leaderboard (step 1):
    if (this.currentStep === 1) {
      this.currentStep = 0
      const targetQ = this.opts.quizz.questions[this.currentQuestion]
      const ledgerEntry = this.questionLedger.get(this.currentQuestion)
      const counts = countAnswers(ledgerEntry?.answers ?? [])
      this.opts.send(this.opts.getManagerId(), STATUS.SHOW_RESPONSES, {
        ...targetQ,
        questionNumber: this.currentQuestion + 1,
        questionId: this.opts.getQuestionId?.(this.currentQuestion),
        solutions: this.isSurvey() ? undefined : targetQ.solutions,
        responses: counts,
      })
      this.opts.io.to(this.opts.gameId).emit(EVENTS.GAME.UPDATE_QUESTION, {
        current: this.currentQuestion + 1,
        total: this.opts.quizz.questions.length,
      })

      return true
    }

    // 3. If at reveal (step 0):
    // Navigating back from reveal reopens this question for a fresh vote!
    return this.reopenQuestion(this.currentQuestion)
  }
  endOrSkipInterlude(): boolean {
    if (!this.started || this.paused) {
      return false
    }

    const interludeIdx = this.getInterludeStepIndex()

    if (this.currentStep !== interludeIdx) {
      return false
    }

    this.clearInterludeTimer()
    this.nextQuestion()

    return true
  }
  skipQuestion(reason?: string): boolean {
    if (!this.started) {
      return false
    }

    // If question was already scored (currentStep >= 0), refuse as required by spec:
    // refuse and request a separate Replay rollback
    if (this.currentStep >= 0) {
      return false
    }

    // Invalidate pending question operations
    this.generation += 1
    this.cancelPendingAsync()
    this.clearAutoAdvance()
    this.clearInterludeTimer()
    this.acceptingAnswers = false
    this.opts.cooldown.abort()

    // Record skipped question in ledger and history without awarding points or leaking solutions
    this.questionLedger.set(this.currentQuestion, {
      questionIndex: this.currentQuestion,
      question: this.question,
      answers: [],
      skipped: true,
    })
    this.questionsHistory[this.currentQuestion] = {
      ...this.question,
      solutions: undefined,
      skipped: true,
      skipReason: reason,
      playerAnswersCount: 0,
      playerAnswers: this.opts.players.getAll().map((player) => ({
        playerName: player.username,
        answerIds: null,
      })),
      ...(reason
        ? {
            note: `Skipped: ${reason}`,
          }
        : {}),
    }
    this.playersAnswers = []
    this.checkpointCompletedResult()

    if (this.opts.onQuestionSkipped) {
      this.opts.onQuestionSkipped(this.currentQuestion)
    } else {
      this.nextQuestion()
    }

    return true
  }

  // ── Flow ─────────────────────────────────────────────────────────────────

  getReconnectInfo(): GameUpdateQuestion | null {
    if (!this.started) {
      return null
    }

    return {
      current: this.currentQuestion + 1,
      total: this.opts.quizz.questions.length,
    }
  }
  async start(socket: Socket): Promise<void> {
    if (this.started) {
      return
    }

    if (this.opts.players.count() === 0) {
      socket.emit(EVENTS.GAME.ERROR_MESSAGE, "errors:game.noPlayersConnected")

      return
    }

    this.started = true
    this.paused = false
    this.pausedAt = null

    if (this.opts.skipShowStartCountdown?.() && this.opts.onShowStart) {
      this.opts.onShowStart(() => {
        void this.newQuestion()
      })

      return
    }

    this.opts.broadcast(STATUS.SHOW_START, {
      time: 3,
      subject: this.opts.quizz.subject,
    })
    await this.cancellableSleep(
      Math.max(3, Math.ceil(1200 / SECOND_MS)),
      this.generation,
    )

    if (!this.started) {
      return
    }

    this.opts.io.to(this.opts.gameId).emit(EVENTS.GAME.START_COOLDOWN)
    await this.opts.cooldown.start(3)

    if (!this.started) {
      return
    }

    if (this.opts.onShowStart) {
      this.opts.onShowStart(() => {
        void this.newQuestion()
      })

      return
    }

    void this.newQuestion()
  }
  advance(): void {
    if (!this.started || this.paused) {
      return
    }

    this.clearAutoAdvance()
    this.clearInterludeTimer()

    if (this.isAskingQuestion()) {
      this.noteManualVoteCompletion()
      this.acceptingAnswers = false
      this.opts.cooldown.abort()

      return
    }

    this.runStep(this.currentStep + 1)
  }
  private runStep(index: number): void {
    const step = this.steps[index]

    if (!step) {
      this.nextQuestion()

      return
    }

    if (step.skip?.()) {
      this.runStep(index + 1)

      return
    }

    this.currentStep = index
    step.enter()
    const delay = step.delay(this.opts.getSettings())

    if (delay > 0) {
      const force =
        step.name === "reveal" &&
        typeof this.opts.quickResultsHoldSeconds?.() === "number"
      this.scheduleAutoAdvance(delay, force)
    }
  }
  private nextQuestion(): void {
    if (this.opts.onQuestionCompleted) {
      this.opts.onQuestionCompleted(this.currentQuestion, () => {
        if (this.isLastQuestion()) {
          this.finish()

          return
        }

        this.currentQuestion += 1
        void this.newQuestion()
      })

      return
    }

    if (this.isLastQuestion()) {
      this.finish()

      return
    }

    this.currentQuestion += 1
    void this.newQuestion()
  }
  private async newQuestion(): Promise<void> {
    if (!this.started) {
      return
    }

    this.generation += 1
    const gen = this.generation
    this.cancelPendingAsync()
    this.clearAutoAdvance()
    this.clearInterludeTimer()
    this.currentStep = -1
    this.acceptingAnswers = false
    this.playersAnswers = []
    this.votingStartsAt = null
    this.votingEndsAt = null
    this.votingDurationSeconds = NO_TIME_LIMIT
    this.latestRevealDistribution = null

    // Capture pre-question checkpoint
    this.voteCompletion = null
    this.captureCheckpoint(this.currentQuestion)
    this.opts.onNewQuestion()
    this.opts.io.to(this.opts.gameId).emit(EVENTS.GAME.UPDATE_QUESTION, {
      current: this.currentQuestion + 1,
      total: this.opts.quizz.questions.length,
    })

    // Atelier has its own question entrance. Between questions, publish
    // the new title and its music phase in the same turn as the counter.
    if (!this.opts.directQuestionHandoff || this.currentQuestion === 0) {
      this.opts.broadcast(STATUS.SHOW_PREPARED, {
        totalAnswers: this.question.answers.length,
        questionNumber: this.currentQuestion + 1,
        questionType: this.question.type,
      })
      const prepared = await this.cancellableSleep(2, gen)

      if (!prepared || this.generation !== gen || !this.started) {
        return
      }
    }

    // The reading interval belongs to the platform, never to a theme or an
    // authored cooldown. Acceptance, answer cards and the clock open together.
    const imageMedia =
      this.question.media?.type === MEDIA_TYPES.IMAGE
        ? this.question.media
        : undefined
    this.opts.broadcast(STATUS.SHOW_QUESTION, {
      questionType: this.question.type,
      questionMediaType: this.question.media?.type,
      answerTimerSeconds:
        this.opts.getSettings().answerTimerSeconds ?? this.question.time,
      totalAnswers: this.question.answers.length,
      questionNumber: this.currentQuestion + 1,
      questionId: this.opts.getQuestionId?.(this.currentQuestion),
      question: this.question.question,
      media: imageMedia,
      cooldown: QUESTION_LEAD_IN_SECONDS,
    })
    const ready = await this.cancellableSleep(QUESTION_LEAD_IN_SECONDS, gen)

    if (!ready || this.generation !== gen || !this.started) {
      return
    }

    // Keep the native entrance outside the phone acceptance interval.
    if (this.opts.atelierEntrance) {
      this.broadcastVotingQuestion(Date.now() + 2 * SECOND_MS)
      const presented = await this.cancellableSleep(2, gen)

      if (!presented || this.generation !== gen || !this.started) {
        return
      }
    }

    this.startTime = Date.now()
    this.acceptingAnswers = true
    this.votingDurationSeconds =
      this.opts.getSettings().answerTimerSeconds ?? this.question.time
    const completion = this.opts.cooldown.start(this.votingDurationSeconds)
    this.votingEndsAt = this.opts.cooldown.deadlineAt
    this.votingStartsAt =
      this.votingEndsAt === null
        ? this.startTime
        : this.votingEndsAt - this.votingDurationSeconds * SECOND_MS

    this.broadcastVotingQuestion()
    await completion

    if (this.generation !== gen || !this.started) {
      return
    }

    this.acceptingAnswers = false
    this.voteCompletion ??= "elapsed"
    this.runStep(0)
  }
  private broadcastVotingQuestion(presentUntil?: number): void {
    this.opts.broadcast(STATUS.SELECT_ANSWER, {
      questionNumber: this.currentQuestion + 1,
      questionId: this.opts.getQuestionId?.(this.currentQuestion),
      question: this.question.question,
      answers: this.question.answers,
      media: this.question.media,
      time:
        presentUntil === undefined
          ? (this.getAnswerTimerSnapshot()?.durationSeconds ??
            this.votingDurationSeconds)
          : (this.opts.getSettings().answerTimerSeconds ?? this.question.time),
      totalPlayer: this.opts.players.count(),
      questionType: this.question.type,
      options: this.question.options,
      answersOnly:
        presentUntil !== undefined || this.opts.getSettings().answersOnly,
      ...(presentUntil !== undefined ? { votingStartsAt: presentUntil } : {}),
      playMode: this.isSurvey() ? "survey" : "quiz",
      ...(this.votingStartsAt !== null
        ? {
            votingStartsAt: this.votingStartsAt,
            ...(this.votingEndsAt !== null
              ? {
                  votingEndsAt: this.votingEndsAt,
                }
              : {}),
          }
        : {}),
    })
  }

  // ── Steps ────────────────────────────────────────────────────────────────

  private recordHistory(players: Player[], scored: ScoredPlayer[] = []): void {
    const historyItem: QuestionResult = {
      ...this.question,
      solutions: this.isSurvey() ? undefined : this.question.solutions,
      playerAnswersCount: this.playersAnswers.length,
      playerAnswers: players.map((player) => {
        const score = scored.find((s) => s.id === player.id)

        return {
          playerName: player.username,
          answerIds:
            this.playersAnswers.find((a) => a.playerId === player.id)
              ?.answerIds ?? null,
          ...(score && {
            correct: score.lastCorrect,
            points: score.lastPoints,
          }),
        }
      }),
    }
    this.questionsHistory[this.currentQuestion] = historyItem
  }
  private showResults(): void {
    const currentPlayers = this.opts.players.getAll()
    this.latestRevealDistribution = createRevealDistribution({
      question: this.question,
      answers: this.playersAnswers,
      players: currentPlayers,
      survey: this.isSurvey(),
      questionIndex: this.currentQuestion,
      questionId: this.opts.getQuestionId?.(this.currentQuestion),
      startedAt: Date.now(),
    })
    this.opts.onResultsCalculated?.(this.latestRevealDistribution)
    const answerCounts = countAnswers(this.playersAnswers)
    const currentEntry: LedgerQuestionEntry = {
      questionIndex: this.currentQuestion,
      question: this.question,
      answers: [...this.playersAnswers],
      gameMode: this.opts.quizz.gameMode,
      skipped: false,
    }
    this.questionLedger.set(this.currentQuestion, currentEntry)
    const hasAuthoredScene =
      this.opts.hasAuthoredResultsScene?.(this.currentQuestion) ?? false

    if (this.isSurvey()) {
      currentPlayers.forEach((player) => {
        this.opts.send(player.id, STATUS.WAIT, {
          text: "game:answerNoted",
        })
      })
      this.recordHistory(currentPlayers)
      this.playersAnswers = []
      this.checkpointCompletedResult()

      if (!hasAuthoredScene) {
        this.opts.send(this.opts.getManagerId(), STATUS.SHOW_RESPONSES, {
          ...this.question,
          questionNumber: this.currentQuestion + 1,
          questionId: this.opts.getQuestionId?.(this.currentQuestion),
          solutions: undefined,
          responses: answerCounts,
        })
      } else {
        // Authoritative: the immediately following interimResults timeline scene
        // owns the result presentation. Collapse standard results view and advance
        // straight to the authored scene!
        this.nextQuestion()
      }

      return
    }

    const oldLeaderboard = (() => {
      if (this.leaderboard.length === 0) {
        return currentPlayers.map((p) => ({
          ...p,
        }))
      }

      return this.leaderboard.map((p) => ({
        ...p,
      }))
    })()
    const sortedPlayers = recomputeScoresFromLedger(
      currentPlayers,
      Array.from(this.questionLedger.values()),
      QUESTION_SCORING,
    )
    this.opts.players.replace(sortedPlayers)
    const scoring = QUESTION_SCORING[this.question.type]

    // Reveal consumers need this question's verdict, not the last ledger entry.
    const questionScores = sortedPlayers.map((player) => {
      const playerAnswer = this.playersAnswers.find(
        (a) => a.playerId === player.id,
      )
      const multiplier =
        playerAnswer && scoring
          ? scoring(this.question, playerAnswer.answerIds)
          : 0
      const earned = Math.round((playerAnswer?.points ?? 0) * multiplier)
      const correct = multiplier > 0
      const penalty =
        !correct && playerAnswer ? (this.question.penalty ?? 0) : 0
      const delta = correct ? earned : -penalty

      return { ...player, lastCorrect: correct, lastPoints: delta }
    })
    this.opts.onQuestionScored?.(questionScores)

    // Immediate personal result to each player based on THIS question's contribution
    questionScores.forEach((player, index) => {
      const aheadPlayer = questionScores[index - 1]
      const { lastCorrect: correct, lastPoints: delta } = player
      this.opts.send(player.id, STATUS.SHOW_RESULT, {
        correct,
        message: correct ? "game:correct" : "game:wrong",
        points: delta,
        myPoints: player.points,
        rank: index + 1,
        aheadOfMe: aheadPlayer ? aheadPlayer.username : null,
      })
    })
    this.recordHistory(currentPlayers, questionScores)
    // The coordinator can synchronously enter closing or finish. Publish the
    // authoritative leaderboard and durable checkpoint before that transition.
    this.leaderboard = sortedPlayers
    this.tempOldLeaderboard ??= oldLeaderboard
    this.playersAnswers = []
    this.checkpointCompletedResult()

    if (!hasAuthoredScene) {
      this.opts.send(this.opts.getManagerId(), STATUS.SHOW_RESPONSES, {
        ...this.question,
        questionNumber: this.currentQuestion + 1,
        questionId: this.opts.getQuestionId?.(this.currentQuestion),
        responses: answerCounts,
      })
    } else {
      this.nextQuestion()
    }

    this.opts.onPresenceChange?.()
  }
  private showLeaderboard(): void {
    const oldLeaderboard = this.tempOldLeaderboard ?? this.leaderboard
    this.opts.send(this.opts.getManagerId(), STATUS.SHOW_LEADERBOARD, {
      oldLeaderboard: oldLeaderboard.slice(0, 5),
      leaderboard: this.leaderboard.slice(0, 5),
    })
    this.tempOldLeaderboard = null
  }
  private showInterlude(): void {
    this.clearInterludeTimer()
    this.opts.onInterlude?.(this.currentQuestion)
    const advanceMode =
      this.opts.getInterludeAdvance?.(this.currentQuestion) ?? "manual"

    if (advanceMode === "auto" || advanceMode === "onMediaEnd") {
      this.scheduling.scheduleInterlude(
        this.opts.getInterludeDuration?.(this.currentQuestion) ?? 5000,
      )
    }
  }
  private finishSurvey(): void {
    const players = this.opts.players.getAll()
    const summary = {
      subject: this.opts.quizz.subject,
      totalPlayers: players.length,
      totalQuestions: this.opts.quizz.questions.length,
    }
    this.opts.send(this.opts.getManagerId(), STATUS.SUMMARY, summary)
    players.forEach((player) => {
      this.opts.send(player.id, STATUS.SUMMARY, summary)
    })
  }
  private buildResult(): GameResult {
    const hasScoredQuestions = this.opts.quizz.questions.some(
      (q) => resolveQuestionPlayMode(q, this.opts.quizz.gameMode) === "quiz",
    )
    this.resultId ??= `${Date.now()}-${nanoid(8)}`
    this.resultDate ??= new Date().toISOString()
    const finalPlayers =
      hasScoredQuestions && this.leaderboard.length
        ? this.leaderboard
        : this.opts.players.getAll()

    return {
      id: this.resultId,
      gameMode: hasScoredQuestions ? QUIZZ_MODES.QUIZ : QUIZZ_MODES.SURVEY,
      subject: this.opts.quizz.subject,
      date: this.resultDate,
      players: finalPlayers.map((player, index) => ({
        username: player.username,
        points: player.points,
        rank: index + 1,
      })),
      questions: structuredClone(this.questionsHistory),
    }
  }

  private persistResult(result: GameResult): void {
    try {
      this.resultsPersisted = this.opts.onResultsReady?.(result) ?? true
    } catch (error) {
      this.resultsPersisted = false
      console.error("Result checkpoint failed:", error)
    }
  }

  private checkpointCompletedResult(): void {
    if (
      !this.opts.quizz.questions.every((_, index) =>
        Boolean(this.questionsHistory[index]),
      )
    ) {
      return
    }
    // Keep the last fully completed result if the host reopens an earlier
    // question; replace that same run ID once every question is complete again.

    this.completedResult = this.buildResult()
    this.persistResult(this.completedResult)
  }

  finish(): void {
    this.started = false
    this.paused = false
    this.pausedAt = null
    this.clearAutoAdvance()
    this.clearInterludeTimer()
    const result = this.completedResult ?? this.buildResult()

    if (!this.completedResult) {
      this.completedResult = result
      this.persistResult(result)
    } else if (!this.resultsPersisted) {
      this.persistResult(result)
    }

    this.opts.onGameFinished(result)

    if (result.gameMode === QUIZZ_MODES.SURVEY) {
      this.finishSurvey()

      return
    }

    const top = this.leaderboard.slice(0, 3).map(({ username, points }) => ({
      username,
      points,
    }))
    this.opts.send(this.opts.getManagerId(), STATUS.FINISHED, {
      subject: this.opts.quizz.subject,
      top,
    })
    this.leaderboard.forEach((player, index) => {
      this.opts.send(player.id, STATUS.FINISHED, {
        subject: this.opts.quizz.subject,
        top,
        rank: index + 1,
      })
    })
  }
  startQuestionAtIndex(index: number): void {
    if (!this.started) {
      this.started = true
    }

    this.currentQuestion = index
    void this.newQuestion()
  }

  // ── Player actions ───────────────────────────────────────────────────────

  private normalizeAnswer(answerIds: number[]): number[] | null {
    const { options } = this.question

    if (!isEstimationOptions(options)) {
      return answerIds
    }

    const value = answerIds.at(0)

    if (
      answerIds.length !== 1 ||
      value === undefined ||
      !Number.isFinite(value)
    ) {
      return null
    }

    return [Math.min(options.max, Math.max(options.min, value))]
  }
  selectAnswer(socket: Socket, answerIds: number[]): AnswerSubmissionResult {
    const player = this.opts.players.findById(socket.id)

    if (!player?.connected) {
      return {
        accepted: false,
        reason: "player_not_found",
      }
    }

    if (this.paused) {
      return {
        accepted: false,
        reason: "game_paused",
      }
    }

    const duplicate = this.playersAnswers.some((a) => a.playerId === socket.id)

    if (
      duplicate &&
      (this.acceptingAnswers ||
        (this.currentStep < 0 && this.voteCompletion === "allAnswered"))
    ) {
      return {
        accepted: false,
        reason: "duplicate_answer",
      }
    }

    if (
      !this.acceptingAnswers ||
      (this.votingEndsAt !== null && this.votingEndsAt <= Date.now())
    ) {
      return {
        accepted: false,
        reason: "not_accepting_answers",
      }
    }

    const submitted = this.normalizeAnswer(answerIds)

    if (!submitted) {
      return {
        accepted: false,
        reason: "invalid_answer",
      }
    }

    const points = (() => {
      if (isEstimationOptions(this.question.options)) {
        return this.question.maxPoints ?? MAX_POINTS
      }

      if (this.votingDurationSeconds === NO_TIME_LIMIT) {
        return orderToPoint(
          this.playersAnswers.length,
          this.opts.players.count(),
          this.question.maxPoints,
        )
      }

      // Keep one scoring scale for the entire vote, even if a host changes
      // the remaining time after some participants have answered.
      return timeToPoint(this.startTime, {
        ...this.question,
        time: this.votingDurationSeconds,
      })
    })()
    this.playersAnswers.push({
      playerId: player.id,
      answerIds: submitted,
      points,
    })
    this.opts.send(socket.id, STATUS.WAIT, {
      text: "game:waitingForAnswers",
    })
    socket
      .to(this.opts.gameId)
      .emit(EVENTS.GAME.PLAYER_ANSWER, this.playersAnswers.length)
    // Answer submission does not change room membership. PlayerManager and the
    // connection lifecycle publish TOTAL_PLAYERS when that count can change.
    this.opts.onAnswerSubmitted?.(player.id, submitted, points)
    this.opts.onPresenceChange?.()
    this.endIfEveryoneAnswered()

    return {
      accepted: true,
    }
  }
  updatePlayerId(oldId: string, newId: string): void {
    rebindLedgerPlayer(this.questionLedger, oldId, newId)
    this.checkpoints.updateSocketId(oldId, newId)
    this.playersAnswers = this.playersAnswers.map((answer) =>
      answer.playerId === oldId
        ? {
            ...answer,
            playerId: newId,
          }
        : answer,
    )
    this.leaderboard = this.leaderboard.map((p) =>
      p.id === oldId
        ? {
            ...p,
            id: newId,
          }
        : p,
    )

    if (this.tempOldLeaderboard) {
      this.tempOldLeaderboard = this.tempOldLeaderboard.map((p) =>
        p.id === oldId
          ? {
              ...p,
              id: newId,
            }
          : p,
      )
    }
  }
  updateCheckpointClientId(oldClientId: string, newClientId: string): void {
    this.checkpoints.updateClientId(oldClientId, newClientId)
  }
  endIfEveryoneAnswered(): void {
    if (!this.acceptingAnswers || this.paused) {
      return
    }

    // Untimed votes keep their existing way to complete. The setting only
    // opts out of ending a running countdown when everyone responds.
    if (
      this.votingDurationSeconds !== NO_TIME_LIMIT &&
      (this.opts.getSettings().endOnAllAnswered === false ||
        (this.votingEndsAt !== null && this.votingEndsAt <= Date.now()))
    ) {
      return
    }

    const connected = this.opts.players.getAll().filter((p) => p.connected)
    const answeredIds = this.getAnsweredPlayerIds()
    const everyoneAnswered = connected.every((player) =>
      answeredIds.has(player.id),
    )

    if (connected.length > 0 && everyoneAnswered) {
      this.voteCompletion = "allAnswered"
      this.acceptingAnswers = false
      this.opts.cooldown.abortImmediately()
    }
  }
  dispose(): void {
    if (this.completedResult && !this.resultsPersisted) {
      this.persistResult(this.completedResult)
    }

    this.started = false
    this.paused = false
    this.pausedAt = null
    this.generation += 1
    this.cancelPendingAsync()
    this.clearAutoAdvance()
    this.clearInterludeTimer()
    this.opts.cooldown.abort()
  }
}
