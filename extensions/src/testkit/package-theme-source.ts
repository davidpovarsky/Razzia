/** Editable starter source. The SDK owns shared presentation and input behavior. */
export function packageThemeSource(style: string): string {
  const name = JSON.stringify(style)

  return `import React, { useState } from "react";
import {
  ThemeStage, ThemeElement, ThemeDecorations, QuestionTitle,
  AnswerCard, AnswerBadge, AnswerContent, AnswerButton, SubmitButton,
  EstimationInput, Timer, ResultFill, ResultMeter, Leaderboard,
  RoomJoin, ThemeMedia, ThemeQuestionDecoration, StoryTieChoices,
  type ThemeSDK,
} from "@tadazz/theme-sdk";
import "./style.css";

function Estimation({ snapshot: s, submitEstimation }: ThemeSDK) {
  const [value, setValue] = useState(s.estimation?.min ?? 0);
  return <div className="estimation">
    <EstimationInput value={value} onChange={event => setValue(event.currentTarget.valueAsNumber)} />
    <button type="button" disabled={!s.canAnswer || s.paused || !Number.isFinite(value)} onClick={() => submitEstimation(value)}>{s.labels.submit}</button>
  </div>;
}

export default function Stage(sdk: ThemeSDK) {
  const { snapshot: s, submitAnswer, asset } = sdk;
  const player = s.role === "player";
  const results = s.phase === "results" || s.phase === "personalResult";
  const contentVisible = ["answerCards", "voting", "voteLocked", "results"].includes(s.phase);
  const extraMedia = (s.mediaSlots ?? []).filter(media => media.key !== s.media?.key && media.key !== s.presentation?.questionDecoration?.lottieKey);

  return <ThemeStage className="theme-shell">
    <main className={${name}} data-theme-layout={${name}} data-phase={s.phase}>
      <header>
        <ThemeElement elementId="theme:brand">TADAZZ · {${name}}</ThemeElement>
        <QuestionTitle>{s.phase === "personalResult" ? s.labels.results : (s.question || s.title || s.labels.waiting)}</QuestionTitle>
        <ThemeQuestionDecoration className="question-decoration" />
        {s.questionNote && <p>{s.questionNote}</p>}
        {s.scene?.subtitle && <p data-studio-element="subtitle">{s.scene.subtitle}</p>}
        {s.scene?.description && <p>{s.scene.description}</p>}
        {s.questionImage && <img className="question-photo" data-studio-element="media" src={s.questionImage} alt={s.questionImageAlt ?? s.question} />}
        {s.media && !s.questionImage && <ThemeMedia className="scene-media" />}
        {s.phase === "lobby" && <RoomJoin showQR={s.lobby?.showQr !== false} />}
      </header>
      {(s.phase === "voting" || s.cardKind === "countdown") && <aside aria-label="timer"><strong><Timer /></strong><small>{s.paused ? s.labels.waiting : ""}</small></aside>}
      {contentVisible && <section className="answers" data-studio-element="answers">
        {s.answers.map(answer => player && s.phase === "voting"
          ? <AnswerButton key={answer.id} className="answer-card" answerId={answer.id} onClick={s.questionType === "multi" ? undefined : () => submitAnswer([answer.id])} />
          : <AnswerCard key={answer.id} className="answer-card" answerId={answer.id}>
              <AnswerBadge answerId={answer.id} />
              <AnswerContent answerId={answer.id} />
              {results && <><ResultFill answerId={answer.id} /><ResultMeter answerId={answer.id} /></>}
            </AnswerCard>)}
      </section>}
      {player && s.phase === "voting" && s.questionType === "multi" && <SubmitButton className="submit-answer" />}
      {player && s.questionType === "estimation" && s.phase === "voting" && <Estimation key={s.questionId} {...sdk} />}
      {results && s.estimationResult && <article className="estimation-result" data-studio-element="results">
        <strong>{s.estimationResult.target}</strong>
        <p>{s.estimationResult.guessesCount} · {s.estimationResult.median}</p>
      </article>}
      {s.leaders.length > 0 && <Leaderboard />}
      {s.personalResult && <article aria-label={s.labels.results} data-studio-element="results"><strong>{s.personalResult.points}</strong><p>#{s.personalResult.rank}</p></article>}
      {s.personalSummary && <p>{s.personalSummary.message}</p>}
      {s.answerRecap && <section className="recap">
        {s.answerRecap.items.map(item => <article key={item.questionId}>
          <h2>{item.questionNumber}. {item.questionText}</h2>
          {item.winningOptions.map((option, index) => <p key={index}>{option.label}{s.answerRecap?.showCounts ? " · " + option.count : ""}{s.answerRecap?.showPercentages ? " · " + Math.round(option.percentage) + "%" : ""}</p>)}
        </article>)}
      </section>}
      {s.scene?.recapItems && <section className="recap">{s.scene.recapItems.map((item, index) => <article key={index}>{item.image && <img src={item.image} alt="" />}<p>{item.label}</p></article>)}</section>}
      {s.fullShow && <section className="recap">{(s.fullShow.winners ?? s.fullShow.contestants ?? []).map((item, index) => <article key={index}>{item.imageUrl && <img src={item.imageUrl} alt={item.alt ?? ""} />}<p>{item.title}</p></article>)}</section>}
      {Boolean(s.fullShow?.tieCandidates?.length) && <StoryTieChoices />}
      {s.teams && <section className="team-scores">{s.teams.map(team => <p key={team.id}>{team.label} · {team.score}</p>)}</section>}
      {extraMedia.length > 0 && <div className="media-slots">{extraMedia.map(media => <ThemeMedia key={media.key} mediaKey={media.key} className="scene-media" />)}</div>}
      <ThemeDecorations />
      <footer><img alt="" src={asset("shared/backdrop.png")} /><span>{results ? s.labels.results : s.labels.waiting}</span></footer>
    </main>
  </ThemeStage>;
}
`
}

export function packageThemeStyles(style: string): string {
  const cinema = style.includes("cinematic")

  return `*{box-sizing:border-box}body{margin:0;background:#10132b;color:white}.theme-shell{min-height:100vh}main{position:relative;height:100vh;overflow:hidden;padding:3vh 4vw;display:grid;gap:2vh;grid-template-columns:${cinema ? "1fr 24vw" : "1fr"};grid-template-rows:${cinema ? "auto 1fr auto" : "auto auto 1fr auto"};font-family:var(--show-theme-font,system-ui);color:var(--show-theme-foreground,white)}header h1{font-size:clamp(18px,4vw,58px);margin:1vh 0}aside{border:3px solid var(--show-theme-accent,#7affd1);border-radius:${cinema ? "50%" : "12px"};aspect-ratio:${cinema ? "1" : "auto"};width:${cinema ? "18vw" : "100%"};justify-self:end;padding:1vh;display:flex;flex-direction:${cinema ? "column" : "row"};align-items:center;gap:${cinema ? "0" : "2vw"};justify-content:center}aside strong{font-size:clamp(30px,6vw,84px)}.answers{display:grid;min-height:0;gap:2vw;grid-template-columns:${cinema ? "repeat(2,minmax(0,1fr))" : "repeat(auto-fit,minmax(100px,1fr))"};grid-column:1/-1}.answer-card{position:relative;border:2px solid var(--show-theme-accent,#7affd1);background:#242849;color:inherit;border-radius:16px;min-height:0;overflow:hidden;font-size:clamp(14px,2vw,30px);display:flex;flex-direction:${cinema ? "row" : "column"};align-items:center;justify-content:center;gap:1vw}.answer-figure{display:flex;flex-direction:column;align-items:center;gap:1vh}.answers img{max-height:12vh;max-width:18vw;object-fit:contain}.answer-card:disabled{opacity:1}.answer-card[data-correct=true],.answer-card[aria-pressed=true]{border-color:#7affd1;box-shadow:inset 0 0 0 3px #7affd1}button:focus-visible,input:focus-visible{outline:5px solid #fbc630}.submit-answer,.estimation button{min-height:44px;font:inherit}.estimation input{min-height:44px;max-width:100%}footer{grid-column:1/-1;display:flex;gap:2vw;align-items:center}footer img{height:3vh}.question-photo{max-width:35vw;max-height:18vh;object-fit:contain}.scene-media{min-width:0;width:100%;height:24vh}.media-slots{display:flex;gap:1vw;grid-column:1/-1;min-height:0}.question-decoration{height:2vh}.recap{display:flex;gap:2vw;overflow:auto;grid-column:1/-1}.recap img{max-width:15vw;max-height:15vh;object-fit:contain}@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`
}
