import { config } from "zod"

// Object schemas capture their JIT policy during module initialization.
config({ jitless: true })
