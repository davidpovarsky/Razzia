/** Authored outside the built-in registry; all behavior comes through the public SDK. */
import { createPackageFixture } from "./package-fixtures"
import { packPackage, packageSha } from "../server/packages/archive"
import type { ShowThemeDefinition } from "../core/show-themes/definition"
import type { TadaShowV1 } from "../core/show-authoring-schema"

export function createExternalParityFixture(version = "1.0.0") {
  const fixture = createPackageFixture("complete", "external-parity", version)
  const themeId = "fixture-external-parity"
  function replace(path: string, value: string) {
    const bytes = Buffer.from(value)
    const entry = fixture.manifest.files.find((file) => file.path === path)

    if (!entry) {
      throw new Error(`Fixture entry missing: ${path}`)
    }

    entry.bytes = bytes.length
    entry.sha256 = packageSha(bytes)
    fixture.files.set(path, bytes)
  }
  function fixtureJson(path: string): unknown {
    const bytes = fixture.files.get(path)

    if (!bytes) {
      throw new Error(`Fixture JSON entry is missing: ${path}`)
    }

    // Portable relative URLs are validated after the package importer resolves them.
    return JSON.parse(bytes.toString()) as unknown
  }
  const theme = fixtureJson("theme/theme.json") as ShowThemeDefinition
  theme.defaultAnswerEntrance = "cascade-drop"
  theme.editableElements = [
    {
      id: "theme:emblem",
      label: { en: "Emblem", he: "סמל" },
      properties: [
        "color",
        "backgroundColor",
        "opacity",
        "rotation",
        "offsetX",
        "offsetY",
        "hidden",
      ],
    },
    {
      id: "theme:decoration",
      label: { en: "Decoration", he: "קישוט" },
      properties: ["opacity", "hidden", "rotation"],
      placement: {
        assetId: "backdrop",
        slots: ["question", "resultsReveal"],
        x: 88,
        y: 3,
        width: 5,
        height: 5,
      },
    },
  ]
  replace("theme/theme.json", JSON.stringify(theme))
  replace(
    "theme/src/entry.tsx",
    `import React from "react";
import {ThemeStage,ThemeElement,ThemeDecorations,AnswerCard,AnswerBadge,AnswerContent,AnswerButton,ResultFill,ThemeMedia,Timer,RoomJoin,Leaderboard} from "@tadazz/theme-sdk";
import type {ThemeSDK} from "@tadazz/theme-sdk";
import "./style.css";
export default function Stage({snapshot:s,submitAnswer,submitEstimation}:ThemeSDK){
 React.useEffect(()=>{(window as unknown as {__paritySnapshot:ThemeSDK["snapshot"]}).__paritySnapshot=s},[s]);
 const [selected,setSelected]=React.useState<string[]>([]),[value,setValue]=React.useState("42");
 React.useEffect(()=>{setSelected([]);setValue("42")},[s.questionId]);
 return <ThemeStage className="parity" data-theme-layout="external-parity" data-phase={s.phase} data-kind={s.cardKind??""} data-entrance={s.presentation?.answerEntrance??"native"} data-paused={String(s.paused)} data-sdk-capability={s.presentation?"3":"legacy"}>
  <header><ThemeElement elementId="theme:emblem" className="emblem">EXTERNAL STUDIO</ThemeElement><h1 data-studio-element="title">{s.question||s.cardTitle||s.title||s.labels.waiting}</h1><p data-studio-element="subtitle">{s.scene?.description||s.scene?.subtitle||"A design created outside the built-in library"}</p></header>
  <ThemeDecorations/>
  {s.phase==="lobby"&&<RoomJoin data-testid="sdk-room-join"/>}
  {s.phase==="voting"&&<Timer data-testid="sdk-timer"/>}
  {s.media&&<ThemeMedia className="media-slot" data-testid="sdk-media-slot"/>}
  {s.questionImage&&<img className="question-photo" src={s.questionImage} alt={s.question}/>}
  <section className="answers" data-studio-element="answers">{s.answers.map((a,index)=><AnswerCard answerId={a.id} key={a.id} data-correct={a.correct===true?"true":undefined}>
    <ResultFill answerId={a.id} data-testid="sdk-result-fill"/><AnswerButton answerId={a.id} data-choice-id={a.id} disabled={!s.canAnswer} aria-pressed={selected.includes(a.id)} onClick={()=>s.questionType==="multi"?setSelected(current=>current.includes(a.id)?current.filter(id=>id!==a.id):[...current,a.id]):submitAnswer([a.id])}>
      <AnswerBadge answerId={a.id}>{index+1}</AnswerBadge><AnswerContent answerId={a.id}>{a.image&&<img src={a.image} alt={a.label}/>}<span className="answer-title">{a.label}</span></AnswerContent>
    </AnswerButton>{a.percent!==undefined&&<div className="result"><meter min="0" max="100" value={a.percent}/><strong data-testid="sdk-percent">{Math.round(a.percent)}%</strong></div>}
  </AnswerCard>)}</section>
  {s.questionType==="multi"&&<button className="submit" data-testid="sdk-multi-submit" disabled={!s.canAnswer||!selected.length} onClick={()=>submitAnswer(selected)}>{s.labels.submit}</button>}
  {s.questionType==="estimation"&&<form className="estimate" onSubmit={event=>{event.preventDefault();submitEstimation(Number(value))}}><label>Estimate<input data-testid="sdk-estimation" aria-label="Estimate" type="number" min={s.estimation?.min} max={s.estimation?.max} step={s.estimation?.step} value={value} disabled={!s.canAnswer} onChange={event=>setValue(event.target.value)}/></label><button type="button" data-testid="sdk-estimation-submit" disabled={!s.canAnswer} onClick={()=>submitEstimation(Number(value))}>{s.labels.submit}</button>{s.estimationResult&&<output data-testid="sdk-estimation-result">{JSON.stringify(s.estimationResult)}</output>}</form>}
  {s.leaders.length>0&&<Leaderboard data-testid="sdk-leaderboard"/>}
  {s.personalResult&&<output data-testid="sdk-personal-result">{s.personalResult.points}</output>}
  {s.answerRecap&&<div data-testid="sdk-recap">{JSON.stringify(s.answerRecap)}</div>}
  <footer>{s.labels.waiting}<span>{s.questionNumber?String(s.questionNumber)+" / "+String(s.questionCount):s.phase}</span></footer>
 </ThemeStage>
}`,
  )
  replace(
    "theme/src/style.css",
    `*{box-sizing:border-box}html,body,#root{margin:0;width:100%;height:100%;font-family:system-ui;background:#132b35;color:#f9eacd}.parity{min-height:100vh;height:100vh;padding:3vh 3vw;display:flex;flex-direction:column;gap:1.3vh;overflow:auto}.parity header h1{font-size:clamp(20px,3.2vw,54px);margin:.3em 0}.parity header p{font-size:clamp(11px,1.4vw,22px);margin:0}.emblem{display:inline-block;background:#f3ad43;color:#162936;border-radius:4px;padding:.35em .8em;font-weight:800;letter-spacing:.12em}.answers{display:grid;grid-template-columns:repeat(auto-fit,minmax(115px,1fr));gap:1.2vw;min-height:0;flex:1}.answers>div{border:3px solid #f3ad43;border-radius:24px;padding:1.3vh .7vw;background:#214452;position:relative;min-height:12vh;display:flex;flex-direction:column}.answers button{position:relative;z-index:1;border:0;background:transparent;color:inherit;font:inherit;display:flex;flex-direction:column;align-items:center;gap:1vh;flex:1;width:100%;cursor:pointer}.answers button:disabled{opacity:1;cursor:default}.answers button[aria-pressed=true]{outline:4px solid #7affd1}.answers [data-studio-element^="answer-badge:"]{display:grid;place-items:center;min-width:1.8em;height:1.8em;border-radius:50%;background:#f3ad43;color:#132b35;font-weight:800}.answers img{width:clamp(35px,5vw,80px);max-height:10vh;object-fit:contain}.answer-title{display:block;font-size:clamp(16px,1.7vw,28px)}.question-photo{height:8vh;max-width:30vw;object-fit:contain;align-self:center}.media-slot{width:55%;height:18vh;min-height:90px;align-self:center;border:2px solid #f3ad43;border-radius:8px;overflow:hidden}.result{display:flex;gap:.5em;justify-content:center}.result meter{max-width:60%}.estimate{display:flex;gap:1em;padding:1em;align-items:center}.estimate input{font:inherit;width:7em;padding:.4em}.estimate button,.submit{font:inherit;background:#f3ad43;color:#132b35;border:0;border-radius:8px;padding:.5em 1em}footer{display:flex;justify-content:space-between;font-size:clamp(11px,1.2vw,20px)}button:focus-visible,input:focus-visible{outline:4px solid #7affd1}.parity[data-phase=lobby] .answers{display:none}@media(max-width:600px){.answers{grid-template-columns:repeat(2,minmax(0,1fr))}.media-slot{width:80%}.answers>div{padding:1vh}.parity{padding:2vh 3vw}.estimate{flex-wrap:wrap}}`,
  )
  const original = fixtureJson("games/game-1.json") as TadaShowV1
  const base = original.cards.find((card) => card.key === "q-1")

  if (base?.kind !== "quiz") {
    throw new Error("The source fixture must contain the first question")
  }

  const overrides = (
    answerEntrance: "cascade-drop" | "magnetic-flip" | "snap-build",
  ) => ({
    themeId,
    themeVersion: version,
    overrides: { answerEntrance },
  })
  original.title = "External engine parity"
  const opening = original.cards.find((card) => card.kind === "opening")

  if (!opening) {
    throw new Error("The source fixture must contain an opening")
  }

  const authoredCards: TadaShowV1["cards"] = [
    { ...opening, title: "External opening", durationMs: 1500 },
    {
      ...base,
      key: "single",
      question: "Single answer with five photographs",
      timeSeconds: 120,
      themeOverrides: overrides("cascade-drop"),
    },
    {
      ...base,
      key: "multi",
      question: "Choose the first two answers",
      questionType: "multi",
      correctAnswers: [1, 2],
      options: { scoringMode: "strict" },
      answers: base.answers.slice(0, 4).map((answer) => ({
        text: answer.text,
        display: "text",
      })),
      media: undefined,
      timeSeconds: 120,
      themeOverrides: overrides("magnetic-flip"),
    },
    {
      ...base,
      key: "estimate",
      question: "Enter the number forty two",
      questionType: "estimation",
      answers: [],
      correctAnswers: [42],
      options: { inputMode: "input", min: 0, max: 100, step: 1, margin: 0 },
      media: undefined,
      timeSeconds: 120,
    },
    {
      ...base,
      key: "survey",
      kind: "survey",
      question: "Choose a colour after the video",
      questionType: "single",
      correctAnswers: [],
      maxPoints: 0,
      answers: [
        { text: "Amber", display: "text" },
        { text: "Teal", display: "text" },
        { text: "Blue", display: "text" },
      ],
      media: { type: "video", url: "../shared/intro.mp4" },
      timeSeconds: 120,
      themeOverrides: overrides("snap-build"),
    },
    {
      key: "scene",
      kind: "transition",
      title: "External transition",
      description: "The same authored timeline",
      durationMs: 1200,
      advance: "manual",
    },
    {
      key: "animation",
      kind: "animation",
      title: "External Lottie",
      lottieUrl: "../shared/intro.json",
      durationMs: 1200,
      advance: "manual",
    },
    {
      key: "audio",
      kind: "media",
      title: "External audio",
      mediaUrl: "../shared/music.wav",
      mediaType: "audio",
      durationMs: 1500,
      advance: "manual",
      showControls: true,
    },
    {
      key: "recap",
      kind: "answerRecap",
      title: "External answer recap",
      startQuestionKey: "single",
      mode: "mostSelected",
      durationMs: 1500,
      advance: "manual",
    },
    {
      key: "leaders",
      kind: "leaderboard",
      title: "External leaderboard",
      durationMs: 1500,
      advance: "manual",
    },
    {
      key: "closing",
      kind: "closing",
      title: "External closing",
      mediaUrl: "../shared/backdrop.png",
      mediaType: "image",
      durationMs: 1500,
      advance: "manual",
    },
  ]
  replace(
    "games/game-1.json",
    JSON.stringify({ ...original, cards: authoredCards }),
  )
  fixture.manifest.contents = fixture.manifest.contents.filter(
    (content) => content.id !== "demo-game-2",
  )
  fixture.manifest.files = fixture.manifest.files.filter((file) => {
    const remove =
      file.path === "games/game-2.json" ||
      /^games\/assets\/q[1-9]-/u.test(file.path)

    if (remove) {
      fixture.files.delete(file.path)
    }

    return !remove
  })

  return {
    ...fixture,
    bytes: packPackage(fixture.manifest, fixture.files),
    themeId,
  }
}
