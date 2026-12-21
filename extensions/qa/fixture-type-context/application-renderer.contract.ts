import type { mount as ActualMount } from "../../src/presentation/show-library-preview/application-runtime-entry"
import type { mount as DeclaredMount } from "./application-renderer.mjs"

type Assert<T extends true> = T
type Assignable<Left, Right> = [Left] extends [Right] ? true : false

export type ActualRendererSatisfiesContract = Assert<
  Assignable<typeof ActualMount, typeof DeclaredMount>
>

export type RendererContractSatisfiesActual = Assert<
  Assignable<typeof DeclaredMount, typeof ActualMount>
>
