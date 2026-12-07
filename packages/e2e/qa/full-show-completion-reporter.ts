import fs from "node:fs"
import { isAbsolute } from "node:path"
import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestResult,
  TestStep,
} from "@playwright/test/reporter"

// This observer changes no test, browser operation, deadline, or assertion.
// Step parameters, response bodies, errors, and arbitrary titles are never copied.
export default class FullShowCompletionReporter implements Reporter {
  private readonly descriptor: number
  private readonly steps = new WeakMap<TestStep, number>()
  private nextStep = 0
  private closed = false

  constructor() {
    const output = process.env.TADAZZ_SHOW_BOUNDARY_LOG

    if (!output || !isAbsolute(output)) {
      throw new Error(
        "TADAZZ_SHOW_BOUNDARY_LOG must be a new absolute private path",
      )
    }

    this.descriptor = fs.openSync(output, "wx", 0o600)
  }

  private record(data: Record<string, unknown>) {
    fs.writeSync(
      this.descriptor,
      `${JSON.stringify({
        schemaVersion: 1,
        observedUtc: new Date().toISOString(),
        observedMonotonicMs: performance.now(),
        ...data,
      })}\n`,
    )
  }

  onBegin(_config: FullConfig, suite: Suite) {
    this.record({ event: "run-begin", scheduledCases: suite.allTests().length })
  }

  onTestBegin(test: TestCase, result: TestResult) {
    this.record({
      event: "test-begin",
      testId: test.id,
      retry: result.retry,
      timeoutMs: test.timeout,
      workerStartedAt: result.startTime.toISOString(),
    })
  }

  onStepBegin(test: TestCase, result: TestResult, step: TestStep) {
    if (
      step.category !== "pw:api" ||
      (step.title !== "Evaluate" && step.title !== "Close context")
    ) {
      return
    }

    this.nextStep += 1
    const stepId = this.nextStep
    this.steps.set(step, stepId)
    this.record({
      event: "step-begin",
      stepId,
      testId: test.id,
      retry: result.retry,
      label: step.title === "Evaluate" ? "evaluate" : "context-close",
      category: step.category,
      location: step.location,
      workerStartedAt: step.startTime.toISOString(),
    })
  }

  onStepEnd(test: TestCase, result: TestResult, step: TestStep) {
    const stepId = this.steps.get(step)

    if (stepId === undefined) {
      return
    }

    this.record({
      event: "step-end",
      stepId,
      testId: test.id,
      retry: result.retry,
      durationMs: step.duration,
      failed: Boolean(step.error),
    })
    this.steps.delete(step)
  }

  onTestEnd(test: TestCase, result: TestResult) {
    this.record({
      event: "test-end",
      testId: test.id,
      retry: result.retry,
      status: result.status,
      durationMs: result.duration,
      errorCount: result.errors.length,
    })
  }

  onEnd(result: FullResult) {
    this.record({ event: "run-end", status: result.status })
  }

  onExit() {
    if (!this.closed) {
      fs.closeSync(this.descriptor)
      this.closed = true
    }

    return Promise.resolve()
  }
}
