import type { z } from "zod"
import type { inputs } from "../contracts/tools.ts"
import type { VerifiedPrincipal } from "./dependencies.ts"

export type StudioGameTool = "get_studio_game" | "apply_studio_game_edit"

export type StudioGameInput = z.infer<(typeof inputs)[StudioGameTool]>

export interface StudioGamePort {
  call(
    principal: VerifiedPrincipal,
    name: StudioGameTool,
    input: StudioGameInput,
  ): Promise<unknown>
}
