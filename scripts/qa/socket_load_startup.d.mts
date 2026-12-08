import type { ChildProcess } from "node:child_process"
import type { Server } from "node:net"
import type process from "node:process"

export interface LoadFixtureReadyBinding {
  protocolVersion: 1
  transport: "owned-child-ipc"
  requestedHost: "127.0.0.1"
  requestedPort: 0
  spawnedChildPid: number
  reportedChildPid: number
  boundHost: "127.0.0.1"
  boundPort: number
  challengeSha256: string
  receivedChallengeSha256: string
}

export function announceLoadFixtureReady(
  server: Pick<Server, "listening" | "address">,
  owner?: Pick<typeof process, "env" | "pid" | "connected" | "send">,
): boolean

export function waitForLoadFixtureReady(
  child: Pick<
    ChildProcess,
    "pid" | "connected" | "exitCode" | "signalCode" | "once" | "off"
  >,
  challenge: string,
  timeoutMs: number,
): Promise<LoadFixtureReadyBinding>
