const STAGE_ENTRY = "\nexport default function Stage(sdk: ThemeSDK) {\n"
const HEAVY_EFFECT =
  "React.useEffect(()=>{const timer=setInterval(()=>{const until=performance.now()+60;while(performance.now()<until){}},500);return()=>clearInterval(timer)},[]);"

/** Instrument only the generated QA Stage; reject source drift before upload. */
export function injectPackageHeavyWorkload(source: string): string {
  const parts = source.split(STAGE_ENTRY)

  if (parts.length !== 2) {
    throw new Error(
      `Expected one generated Stage entry for heavy workload; found ${parts.length - 1}`,
    )
  }

  if (source.includes(HEAVY_EFFECT)) {
    throw new Error("Generated Stage already contains the heavy workload")
  }

  const [before, after] = parts

  return `${before}${STAGE_ENTRY}  ${HEAVY_EFFECT}\n${after}`
}
