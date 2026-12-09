export const gamePreviewCss = `
.game-preview-surface{position:relative;width:100%;min-width:0;isolation:isolate;overflow:hidden;border-radius:inherit;--preview-surface:var(--tds-surface,#fff);--preview-text:var(--tds-text,#202939);--preview-border:var(--tds-border,#cbd2dd);--preview-action:var(--tds-action,#e87700)}
.game-preview-poster[aria-hidden=true]{visibility:hidden}
.game-preview-cover-action{display:block!important;width:100%;padding:0!important;border:0!important;text-align:inherit;color:inherit;background:transparent}
.game-preview-overlay{position:absolute;inset:0;background:var(--preview-surface);color:var(--preview-text);overflow:hidden;z-index:2}
.game-preview-overlay[hidden]{display:none}
.game-preview-stage{position:absolute;inset:0}
.game-preview-stage>*{width:100%;height:100%}
.game-preview-trigger{position:absolute;inset-block-end:.5rem;inset-inline-end:.5rem;display:flex;align-items:center;gap:.25rem;min-height:44px;background:var(--preview-surface)!important;color:var(--preview-text)!important;border-radius:var(--tds-radius-button,.5rem);padding:.5rem!important}
.game-preview-message{position:absolute;inset:20% .75rem;display:grid;place-content:center;text-align:center;overflow:auto;margin:0}
.game-preview-retry{justify-self:center;margin-top:12px;min-height:44px}
.game-preview-bottom{display:flex;align-items:center;gap:12px;min-width:0;width:100%;color:var(--preview-text)}
.game-preview-actions{display:flex;align-items:center;gap:8px;flex:0 0 auto}
.game-preview-actions>span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.game-preview-audition{display:flex;align-items:end;flex-wrap:wrap;gap:8px;min-width:0;font-size:14px}
.game-preview-audition>label{display:grid;gap:6px;flex:1 1 14rem;min-width:0}
.game-preview-audition select{width:100%;min-width:0;min-height:44px;margin:0;color:inherit;background:var(--preview-surface);border:1px solid var(--preview-border);padding:6px;border-radius:4px}
.game-preview-timeline{position:relative;flex:1 1 12rem;min-width:0;padding-block-end:4px}
.game-preview-slide-picker{display:block;max-width:min(100%,24rem);width:100%;padding:4px 8px;margin:0 0 5px;border:1px solid #ffffff45;border-radius:6px;background:#201833;color:#fff;font-size:12px;text-overflow:ellipsis}
.game-preview-timeline input{display:block;width:100%;height:20px;margin:0;touch-action:none;cursor:pointer;accent-color:var(--preview-action)}
.game-preview-timeline input:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.game-preview-timeline output{display:block;margin-block-start:4px;font-size:11px;line-height:16px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.game-preview-segments{display:flex;gap:2px;height:3px}
.game-preview-segments span{flex:1;background:var(--preview-border)}
.game-preview-segments span[data-passed]{background:var(--preview-action)}
@media(max-width:700px){.game-preview-bottom{flex-wrap:wrap;gap:6px}.game-preview-timeline{flex-basis:100%}.game-preview-bottom>.tds-presentation-controls{justify-content:center;width:100%}}

/* Teasers occupy the original cover box and never intercept its click or a pan. */
.game-preview-poster[data-teaser]{opacity:0}
.game-preview-overlay[data-teaser]{pointer-events:none;background:#09021c;border-radius:inherit}
.game-preview-muted{position:absolute;z-index:3;inset-block-start:10px;inset-inline-end:10px;display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:#09021cbb;color:#fff;pointer-events:none}
.game-preview-muted>span{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.game-preview-surface[data-inline-teaser] .game-preview-trigger{z-index:4;inset-inline-end:12px;inset-block-end:12px;min-height:40px;padding:9px 13px!important;gap:7px;border:1px solid #ffffff38;border-radius:999px;background:#100b20e6!important;color:#fff!important;box-shadow:0 3px 12px #0003;transition:opacity .15s ease,transform .15s ease}
.game-preview-bottom[data-compact]{gap:16px}
.game-preview-bottom[data-compact]>.tds-presentation-controls{gap:4px;flex:0 0 auto}
.game-preview-bottom[data-compact] .tds-scope.tds-presentation-controls .tds-presentation-control{min-width:44px;min-height:44px;padding:9px!important;border-color:transparent;background:transparent;color:var(--tds-text,#fff)}
.game-preview-bottom[data-compact] .tds-scope.tds-presentation-controls .tds-presentation-control:is([data-presentation-action="playback"],[data-presentation-action="replay"]){padding-inline:13px!important;background:var(--tds-action,#e7ff37);color:var(--tds-action-text,#15121b);border-radius:999px;min-width:96px}
.game-preview-bottom[data-compact] .tds-scope.tds-presentation-controls .tds-presentation-control:not([data-presentation-action="playback"],[data-presentation-action="replay"]) .tds-presentation-control-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.game-preview-bottom[data-compact] .game-preview-segments{display:none}
.game-preview-bottom[data-compact] .game-preview-timeline{flex:1 1 auto}
.game-preview-bottom[data-compact] .game-preview-timeline output{font-size:12px;color:var(--tds-muted-text,#b9afc7)}
@media(hover:hover) and (pointer:fine){.game-preview-surface[data-inline-teaser]:not(:hover):not(:focus-within) .game-preview-trigger{opacity:0;transform:translateY(4px)}}
@media(max-width:700px){.game-preview-bottom[data-compact]{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px}.game-preview-bottom[data-compact]>.tds-presentation-controls{width:auto;min-width:0;justify-content:flex-start;flex-wrap:wrap;gap:2px}.game-preview-bottom[data-compact]>.game-preview-timeline-region{grid-column:1/-1;grid-row:2}.game-preview-bottom[data-compact]>[data-testid="catalogue-play-sample"]{min-width:0;max-width:100%;min-height:44px;margin:0;padding:9px 12px!important;white-space:nowrap;justify-content:center;gap:6px}}
@media(max-width:420px){.game-preview-bottom[data-compact] .tds-scope.tds-presentation-controls .tds-presentation-control:is([data-presentation-action="playback"],[data-presentation-action="replay"]){min-width:40px}.game-preview-bottom[data-compact] .tds-scope.tds-presentation-controls .tds-presentation-control-label{position:absolute!important;width:1px!important;height:1px!important;overflow:hidden!important;clip-path:inset(50%)!important}}

/* Rehearsal uses the same controls with a compact, responsive arrangement. */
.game-preview-timeline-region{flex:1 1 16rem;min-width:0}
.game-preview-bottom[data-rehearsal]{display:grid;grid-template-columns:minmax(0,1fr);gap:8px}
.game-preview-bottom[data-rehearsal]>.tds-presentation-controls{justify-content:center;flex-wrap:nowrap;gap:6px;min-width:0}
.game-preview-bottom[data-rehearsal] .tds-presentation-control{min-width:44px;min-height:44px;padding:9px 12px!important;margin:0!important}
.game-preview-bottom[data-rehearsal] .tds-presentation-control:is([data-presentation-action="replay"],[data-presentation-action="sound"],[data-presentation-action="reveal"]){padding:9px!important}
.game-preview-bottom[data-rehearsal] .tds-presentation-control:is([data-presentation-action="replay"],[data-presentation-action="sound"],[data-presentation-action="reveal"]) .tds-presentation-control-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.game-preview-bottom[data-rehearsal] .game-preview-slide-picker{max-width:none;min-height:36px;margin-block-end:6px;font:inherit;font-size:12px;color:var(--preview-text);background:var(--preview-surface);border-color:var(--preview-border)}
.game-preview-bottom[data-rehearsal] .game-preview-segments{display:none}
.game-preview-media-position{display:grid;gap:2px;margin-block-start:6px;min-width:0}
.game-preview-media-position>span{font-size:11px;line-height:16px;color:var(--tds-muted-text,currentColor)}
.game-preview-surface[data-trigger-placement="below"]>.game-preview-trigger{position:static;display:inline-flex;margin-block-start:12px;min-height:44px;padding:9px 14px!important;border:1px solid var(--preview-border);border-radius:var(--tds-radius-button,.5rem)}
@media(min-width:1200px){.game-preview-bottom[data-rehearsal]{grid-template-columns:auto minmax(0,1fr);gap:16px}}
@media(max-width:600px){.game-preview-bottom[data-rehearsal] .tds-presentation-control:is([data-presentation-action="previous"],[data-presentation-action="next"]) .tds-presentation-control-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}.game-preview-bottom[data-rehearsal] .tds-presentation-control{padding:9px!important;flex-shrink:0}.game-preview-bottom[data-rehearsal]>.tds-presentation-controls{gap:4px}}
`
