export interface AttributionTargets {
  Registry: { prototype: object }
  Game: { prototype: object }
  ExtensionGameSession: { prototype: object }
  GameRoster: { prototype: object }
  ActivityStore: { prototype: object }
  DatabaseSync: { prototype: object }
  adapter: object
}

export function installFixtureDisconnectAttribution(
  targets: AttributionTargets,
): Readonly<{
  status: "DISABLED" | "INCOMPLETE" | "INSTALLED"
  errorCode: string | null
  targetProfileSha256: string | null
  uninstall(): { restored: boolean }
}>

export function inspectAttributionTargets(
  targets: AttributionTargets & { Socket: { prototype: object } },
): {
  sha256: string
  runtime: { node: string; sqlite: string | null }
  rows: Array<{
    label: string
    key: string
    own: boolean
    writable: boolean
    enumerable: boolean
    configurable: boolean
    name: string
    arity: number
    methodSha256: string
  }>
}
