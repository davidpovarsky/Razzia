/** Production CSS. Every selector is bounded by the explicit platform scope. */
const buttonBase =
  "display:inline-flex;align-items:center;justify-content:center;gap:var(--tds-button-gap);min-height:var(--tds-button-min-height);padding:var(--tds-space-2) var(--tds-space-4);border:1px solid var(--tds-border);border-radius:var(--tds-button-radius);background:var(--tds-elevated);color:var(--tds-text);font:var(--tds-weight-label) var(--tds-type-label)/1.3 var(--tds-font-family);text-decoration:none;cursor:pointer;transition:background var(--tds-motion-fast) var(--tds-motion-easing),box-shadow var(--tds-motion-fast) var(--tds-motion-easing),transform var(--tds-motion-fast) var(--tds-motion-easing)"

export const platformComponentCss = `
.tds-scope{font-family:var(--tds-font-family);color:var(--tds-text)}
.tds-scope[data-platform-appearance="dark"]{color-scheme:dark}
.tds-scope[data-platform-appearance="light"]{color-scheme:light}
.tds-scope .tds-button:not([data-variant="unstyled"]){${buttonBase};min-width:var(--tds-button-min-height)}
.tds-scope.tds-host-control-bar > :where(button),.tds-scope.tds-host-control-bar > div > :where(button),.tds-scope.tds-host-toolbar > div > :where(button[aria-pressed]),.tds-scope.tds-host-toolbar .tds-host-toolbar-session-controls > :where(button[aria-pressed]),.tds-scope.tds-host-audio-controls button{${buttonBase}}
.tds-scope.tds-host-audio-controls input[type="range"]{accent-color:var(--tds-action);min-height:var(--tds-button-min-height);cursor:pointer}
.tds-scope.tds-host-audio-controls{flex-shrink:0}
.tds-scope.tds-host-control-bar :where(button):focus-visible,.tds-scope.tds-host-toolbar :where(button[aria-pressed]):focus-visible,.tds-scope.tds-host-audio-controls :where(button,input):focus-visible{outline:2px solid var(--tds-focus);outline-offset:var(--tds-space-1)}
.tds-scope.tds-host-toolbar .tds-presentation-controls .tds-presentation-control{border-radius:var(--tds-button-radius)}
.tds-scope.tds-host-toolbar[data-host-lobby="true"]{flex-flow:row wrap;align-items:center}
.tds-scope.tds-host-toolbar[data-host-lobby="true"] .tds-host-toolbar-session-band{flex:1 1 auto;justify-content:flex-start}
.tds-scope.tds-host-toolbar[data-host-lobby="true"] .tds-host-toolbar-session-controls{flex:0 1 auto;min-inline-size:0}
.tds-scope.tds-host-toolbar[data-host-lobby="true"] .tds-host-toolbar-actions{margin-inline-start:auto}
.tds-scope.tds-host-toolbar[data-host-lobby="true"] .tds-host-previous:disabled{display:none}
/* The active room keeps its display and playback controls on one scrollable line. */
.tds-scope.tds-host-toolbar:not([data-host-lobby="true"]){display:grid;grid-template-columns:minmax(max-content,1fr) max-content;align-items:center;overflow-x:auto}
.tds-scope.tds-host-toolbar:not([data-host-lobby="true"]) .tds-host-toolbar-tie-actions{grid-column:1 / -1}
.tds-scope.tds-host-toolbar:not([data-host-lobby="true"]) :is(.tds-host-toolbar-session-band,.tds-host-toolbar-session-controls,.tds-host-toolbar-actions,.tds-host-toolbar-action-content,.tds-presentation-controls,.tds-toolbar-group){flex:0 0 auto;flex-wrap:nowrap;inline-size:max-content;max-inline-size:none}
.tds-scope.tds-host-toolbar:not([data-host-lobby="true"]) :is(.tds-host-toolbar-session-controls,.tds-host-toolbar-action-content) .tds-button{white-space:nowrap}
.tds-scope.tds-host-toolbar:not([data-host-lobby="true"]) .tds-host-toolbar-session-controls{min-inline-size:0}
.tds-scope.tds-host-toolbar .tds-host-toolbar-session-band{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:var(--tds-space-2);min-inline-size:0;max-inline-size:100%}
.tds-scope.tds-host-toolbar .tds-host-toolbar-session-controls{flex:1 1 28rem;min-inline-size:min(100%,28rem);max-inline-size:100%}
.tds-scope.tds-host-toolbar .tds-host-toolbar-session-band > .tds-button{max-inline-size:100%}
.tds-scope.tds-host-toolbar .tds-host-toolbar-actions{box-sizing:border-box;min-inline-size:0;max-inline-size:100%}
.tds-scope.tds-host-toolbar .tds-host-toolbar-action-content{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:var(--tds-space-2);min-inline-size:0;max-inline-size:100%;min-block-size:var(--tds-button-min-height)}
.tds-scope.tds-host-toolbar .tds-host-toolbar-action-content > .tds-presentation-controls{flex:0 1 auto;max-inline-size:100%}
.tds-scope.tds-host-toolbar[data-host-skip-available="false"] .tds-host-skip-action,.tds-scope.tds-host-toolbar[data-host-next-available="false"] [data-presentation-action="next"]{visibility:hidden;pointer-events:none}
.tds-scope.tds-host-toolbar .tds-presentation-control:is([data-presentation-action="next"],[data-presentation-action="playback"]){display:grid}
.tds-scope.tds-host-toolbar .tds-presentation-control:is([data-presentation-action="next"],[data-presentation-action="playback"]) > .tds-button-content{grid-area:1 / 1}
.tds-scope.tds-host-toolbar .tds-presentation-control:is([data-presentation-action="next"],[data-presentation-action="playback"])::before,.tds-scope.tds-host-toolbar .tds-presentation-control:is([data-presentation-action="next"],[data-presentation-action="playback"])::after{grid-area:1 / 1;visibility:hidden;pointer-events:none;padding-inline-start:calc(18px + var(--tds-button-gap))}
.tds-scope.tds-host-toolbar [data-presentation-action="next"]::before{content:var(--tds-host-next-label)}
.tds-scope.tds-host-toolbar [data-presentation-action="next"]::after{content:var(--tds-host-end-timer-label)}
.tds-scope.tds-host-toolbar [data-presentation-action="playback"]::before{content:var(--tds-host-pause-label)}
.tds-scope.tds-host-toolbar [data-presentation-action="playback"]::after{content:var(--tds-host-resume-label)}
@media(max-width:40rem){.tds-scope.tds-host-toolbar .tds-presentation-control:is([data-presentation-action="next"],[data-presentation-action="playback"])::before,.tds-scope.tds-host-toolbar .tds-presentation-control:is([data-presentation-action="next"],[data-presentation-action="playback"])::after{display:none}}
.tds-scope.tds-host-toolbar .tds-host-toolbar-tie-actions{display:flex;flex-wrap:wrap;gap:var(--tds-space-2);min-inline-size:0;max-inline-size:100%}
.tds-scope.tds-host-toolbar .tds-host-toolbar-tie-actions:empty{display:none}
@media(max-width:48rem){.tds-scope .tds-host-display-label{display:none}}
.tds-scope .tds-button[data-variant="primary"]{background:var(--tds-action);color:var(--tds-action-text);border-color:transparent}
.tds-scope .tds-button[data-variant="destructive"]{background:var(--tds-danger);color:var(--tds-danger-text);border-color:transparent}
.tds-scope .tds-button[data-variant="ghost"]{background:transparent;border-color:transparent}
.tds-scope .tds-button:not([data-variant="unstyled"]):not(:disabled):hover{box-shadow:var(--tds-shadow-raised);filter:brightness(1.08)}
.tds-scope .tds-button:not([data-variant="unstyled"]):not(:disabled):active{transform:translateY(1px)}
.tds-scope .tds-button:disabled{opacity:.55;cursor:not-allowed}
.tds-scope :is(.tds-button,.tds-input,.tds-select,.tds-switch,.tds-tab,.tds-menu-item,.tds-legacy-surface [role="switch"]):focus-visible{outline:2px solid var(--tds-focus);outline-offset:var(--tds-space-1)}
.tds-scope .tds-button[data-size="sm"]{padding-inline:var(--tds-space-3)}
.tds-scope .tds-button[data-size="lg"]{min-height:calc(var(--tds-button-min-height) + var(--tds-space-2));font-size:var(--tds-type-body)}
.tds-scope .tds-button-content{display:inline-flex;align-items:center;justify-content:center;gap:inherit;min-width:0}
.tds-scope .tds-icon-button:not([data-variant="unstyled"]){width:var(--tds-button-min-height);padding:var(--tds-space-2);flex-shrink:0}
.tds-scope .tds-spinner{display:inline-block;width:var(--tds-icon-small);height:var(--tds-icon-small);border:2px solid currentColor;border-inline-end-color:transparent;border-radius:var(--tds-radius-round);animation:tds-spin var(--tds-motion-spinner) linear infinite}
@keyframes tds-spin{to{transform:rotate(360deg)}}
@keyframes tds-overlay-in{from{opacity:0}to{opacity:1}}
@keyframes tds-overlay-out{from{opacity:1}to{opacity:0}}
@keyframes tds-dialog-in{from{opacity:0;transform:translate(-50%,-48%) scale(.98)}to{opacity:1;transform:translate(-50%,-50%) scale(1)}}
@keyframes tds-dialog-out{from{opacity:1;transform:translate(-50%,-50%) scale(1)}to{opacity:0;transform:translate(-50%,-49%) scale(.985)}}
@keyframes tds-menu-in{from{opacity:0;transform:translateY(-.25rem) scale(.98)}to{opacity:1;transform:translateY(0) scale(1)}}
@keyframes tds-menu-out{from{opacity:1;transform:translateY(0) scale(1)}to{opacity:0;transform:translateY(-.125rem) scale(.99)}}
@keyframes tds-feedback-in{from{opacity:0;transform:translateY(.25rem)}to{opacity:1;transform:translateY(0)}}
@keyframes tds-selection-in{from{opacity:.35}to{opacity:1}}
.tds-scope .tds-field{display:grid;gap:var(--tds-space-2);min-width:0}
.tds-scope .tds-field-label{font-size:var(--tds-type-label);font-weight:var(--tds-weight-label)}
.tds-scope :is(.tds-input,.tds-select){box-sizing:border-box;width:100%;min-width:0;min-height:var(--tds-input-min-height);padding:var(--tds-space-2) var(--tds-space-3);border:1px solid var(--tds-border);border-radius:var(--tds-input-radius);color:var(--tds-text);background:var(--tds-surface);font:inherit}
.tds-scope .tds-textarea{resize:vertical;line-height:1.5}
.tds-scope .tds-input::placeholder{color:var(--tds-muted-text);opacity:1}
.tds-scope :is(.tds-input,.tds-select)[aria-invalid="true"]{border-color:var(--tds-danger)}
.tds-scope :is(.tds-input,.tds-select):disabled{opacity:.55;cursor:not-allowed}
.tds-scope .tds-description{color:var(--tds-muted-text);font-size:var(--tds-type-label);line-height:1.5}
.tds-scope .tds-field-error{color:var(--tds-danger);font-size:var(--tds-type-label)}
.tds-scope .tds-switch-row{display:flex;align-items:center;gap:var(--tds-space-3);min-height:var(--tds-button-min-height);cursor:pointer;font-size:var(--tds-type-label)}
.tds-scope :is(.tds-switch,.tds-legacy-surface [role="switch"]){position:relative;width:var(--tds-switch-width);height:var(--tds-switch-height);border:1px solid var(--tds-border);border-radius:var(--tds-radius-round);background:var(--tds-elevated);flex-shrink:0;cursor:pointer}
.tds-scope :is(.tds-switch,.tds-legacy-surface [role="switch"])[data-state="checked"]{background:var(--tds-action)}
.tds-scope :is(.tds-switch,.tds-legacy-surface [role="switch"]):disabled{opacity:.55;cursor:not-allowed}
.tds-scope :is(.tds-switch-thumb,.tds-legacy-surface [role="switch"] > span){display:block;position:absolute;inset-block-start:var(--tds-switch-offset);inset-inline-start:var(--tds-switch-offset);width:var(--tds-switch-thumb-size);height:var(--tds-switch-thumb-size);background:var(--tds-text);border-radius:var(--tds-radius-round);transform:none;translate:none;transition:inset-inline-start var(--tds-motion-fast) var(--tds-motion-easing)}
.tds-scope :is(.tds-switch[data-state="checked"] .tds-switch-thumb,.tds-legacy-surface [role="switch"][data-state="checked"] > span){inset-inline-start:calc(100% - var(--tds-switch-thumb-size) - var(--tds-switch-offset));background:var(--tds-action-text)}
.tds-scope.tds-legacy-surface [role="switch"]::after{content:"";position:absolute;inset-inline:0;inset-block-start:calc((var(--tds-switch-height) - var(--tds-button-min-height)) / 2);height:var(--tds-button-min-height)}
.tds-scope .tds-tabs-list{display:flex;flex-wrap:wrap;gap:var(--tds-space-1);padding:var(--tds-space-1);border:1px solid var(--tds-border);border-radius:var(--tds-radius-control);background:var(--tds-surface)}
.tds-scope .tds-tab{min-height:var(--tds-button-min-height);padding:var(--tds-space-2) var(--tds-space-4);background:transparent;color:var(--tds-muted-text);border:0;border-radius:var(--tds-radius-small);font:inherit;cursor:pointer}
.tds-scope .tds-tab[data-state="active"]{background:var(--tds-action);color:var(--tds-action-text);font-weight:var(--tds-weight-label)}
.tds-scope .tds-tab:disabled{opacity:.55;cursor:not-allowed}
.tds-scope .tds-tab-panel{padding-block:var(--tds-space-4)}
.tds-scope .tds-tab-panel[data-state="active"]{animation:tds-selection-in var(--tds-motion-normal) var(--tds-motion-easing)}
.tds-scope .tds-card{min-width:0;padding:var(--tds-space-6);border:1px solid var(--tds-border);border-radius:var(--tds-radius-card);background:var(--tds-surface);color:var(--tds-text)}
.tds-scope .tds-card[data-interactive="true"]{transition:border-color var(--tds-motion-fast) var(--tds-motion-easing),box-shadow var(--tds-motion-normal) var(--tds-motion-easing),transform var(--tds-motion-fast) var(--tds-motion-easing)}
@media(hover:hover){.tds-scope .tds-card[data-interactive="true"]:hover{border-color:var(--tds-focus);box-shadow:var(--tds-shadow-raised);transform:translateY(-2px)}}
.tds-scope .tds-badge{display:inline-flex;align-items:center;gap:var(--tds-space-1);border:1px solid currentColor;border-radius:var(--tds-radius-round);padding:var(--tds-space-1) var(--tds-space-2);font-size:var(--tds-type-caption);font-weight:var(--tds-weight-label);color:var(--tds-muted-text)}
.tds-scope [data-tone="success"]{color:var(--tds-success)}
.tds-scope [data-tone="warning"]{color:var(--tds-warning)}
.tds-scope [data-tone="danger"]{color:var(--tds-danger)}
.tds-scope [data-tone="info"]{color:var(--tds-info)}
.tds-scope .tds-state{display:grid;justify-items:start;gap:var(--tds-space-3);padding:var(--tds-space-6);border:1px solid var(--tds-border);border-radius:var(--tds-radius-card);background:var(--tds-surface)}
.tds-scope .tds-state h3{margin:0;font-size:var(--tds-type-title);font-weight:var(--tds-weight-heading)}
.tds-scope .tds-state p{margin:0;color:var(--tds-muted-text)}
.tds-scope .tds-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:var(--tds-space-2);min-width:0}
.tds-scope .tds-toolbar-group{display:inline-flex;flex-wrap:wrap;align-items:center;gap:var(--tds-space-1);padding:var(--tds-space-1);border:1px solid var(--tds-border);border-radius:var(--tds-radius-control)}
.tds-scope .tds-table-scroll{max-height:60dvh;overflow:auto;border:1px solid var(--tds-border);border-radius:var(--tds-radius-control)}
.tds-scope .tds-table{width:100%;border-collapse:collapse;text-align:start;font-size:var(--tds-type-label)}
.tds-scope .tds-table caption{text-align:start;padding:var(--tds-space-3);font-weight:var(--tds-weight-label)}
.tds-scope .tds-table thead{position:sticky;inset-block-start:0;z-index:1;background:var(--tds-elevated)}
.tds-scope .tds-table :is(th,td){padding:var(--tds-space-3);border-block-end:1px solid var(--tds-border);text-align:start;min-height:var(--tds-table-row-min-height)}
.tds-scope .tds-overlay{position:fixed;inset:0;z-index:var(--tds-z-overlay);background:var(--tds-overlay);backdrop-filter:blur(5px)}
.tds-scope .tds-dialog-surface{box-sizing:border-box;position:fixed;inset-block-start:50%;inset-inline-start:50%;transform:translate(-50%,-50%);z-index:var(--tds-z-dialog);width:min(var(--tds-dialog-width),calc(100vw - var(--tds-space-8)));max-height:var(--tds-dialog-max-height);overflow:auto;overscroll-behavior:contain;margin:0;border:1px solid var(--tds-border);border-radius:var(--tds-radius-dialog);padding:var(--tds-dialog-padding);background:var(--tds-surface);color:var(--tds-text);font-family:var(--tds-font-family);box-shadow:var(--tds-shadow-dialog)}
.tds-scope .tds-overlay[data-state="open"]{animation:tds-overlay-in var(--tds-motion-normal) var(--tds-motion-easing)}
.tds-scope .tds-overlay[data-state="closed"]{animation:tds-overlay-out var(--tds-motion-fast) var(--tds-motion-exit)}
.tds-scope .tds-dialog-surface[data-state="open"]{animation:tds-dialog-in var(--tds-motion-normal) var(--tds-motion-easing)}
.tds-scope .tds-dialog-surface[data-state="closed"]{animation:tds-dialog-out var(--tds-motion-fast) var(--tds-motion-exit)}
.tds-scope[dir="rtl"] .tds-dialog-surface{inset-inline-start:auto;left:50%}
.tds-scope dialog.tds-dialog-surface::backdrop{background:var(--tds-overlay);backdrop-filter:blur(5px)}
.tds-scope .tds-dialog-title{margin:0;padding-inline-end:calc(var(--tds-button-min-height) + var(--tds-space-3));font-size:var(--tds-type-title);font-weight:var(--tds-weight-heading);line-height:1.3}
.tds-scope .tds-dialog-description{margin-block:var(--tds-space-3);color:var(--tds-muted-text);line-height:1.5}
.tds-scope .tds-dialog-close{position:absolute;inset-block-start:var(--tds-space-3);inset-inline-end:var(--tds-space-3)}
.tds-scope .tds-dialog-body{display:grid;gap:var(--tds-space-4);margin-block-start:var(--tds-space-4);min-height:0}
.tds-scope .tds-dialog-body>.tds-button{justify-self:start}
.tds-scope .tds-dialog-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:var(--tds-space-2);margin-block-start:var(--tds-space-6)}
.tds-scope .tds-menu-surface{z-index:var(--tds-z-menu);min-width:12rem;max-width:calc(100vw - var(--tds-space-8));max-height:min(70dvh,var(--radix-dropdown-menu-content-available-height,70dvh));overflow:auto;padding:var(--tds-space-2);border:1px solid var(--tds-border);border-radius:var(--tds-radius-control);background:var(--tds-surface);color:var(--tds-text);font-family:var(--tds-font-family);box-shadow:var(--tds-shadow-raised)}
.tds-scope .tds-menu-surface[data-state="open"]{transform-origin:var(--radix-dropdown-menu-content-transform-origin,var(--radix-popover-content-transform-origin,top right));animation:tds-menu-in var(--tds-motion-fast) var(--tds-motion-easing)}
.tds-scope .tds-menu-surface[data-state="closed"]{animation:tds-menu-out var(--tds-motion-fast) var(--tds-motion-exit)}
.tds-scope .tds-menu-item{display:flex;align-items:center;gap:var(--tds-space-2);min-height:var(--tds-button-min-height);padding:var(--tds-space-2) var(--tds-space-3);border-radius:var(--tds-radius-small);font-size:var(--tds-type-label);cursor:pointer;outline:none}
.tds-scope .tds-menu-item[data-highlighted]{background:var(--tds-elevated)}
.tds-scope .tds-menu-item[data-disabled]{opacity:.55;cursor:not-allowed}
.tds-scope .tds-menu-separator{height:1px;margin-block:var(--tds-space-2);background:var(--tds-border)}
.tds-scope .tds-tooltip{z-index:var(--tds-z-tooltip);max-width:20rem;padding:var(--tds-space-2) var(--tds-space-3);border:1px solid var(--tds-border);border-radius:var(--tds-radius-small);background:var(--tds-elevated);color:var(--tds-text);font:var(--tds-type-label)/1.4 var(--tds-font-family);box-shadow:var(--tds-shadow-raised)}
.tds-scope .tds-tooltip[data-state="delayed-open"],.tds-scope [data-platform-motion="feedback"]{animation:tds-feedback-in var(--tds-motion-normal) var(--tds-motion-easing)}
.tds-scope .tds-toast{padding:var(--tds-space-4);border:1px solid var(--tds-border);border-radius:var(--tds-radius-control);background:var(--tds-elevated);color:var(--tds-text);box-shadow:var(--tds-shadow-raised)}
.tds-scope.tds-portal-scope{display:contents}
.tds-scope.tds-legacy-surface{--color-primary:var(--tds-action);--color-secondary:var(--tds-action-text);--color-background:var(--tds-surface);--color-foreground:var(--tds-text);--color-muted:var(--tds-elevated);--color-muted-foreground:var(--tds-muted-text);--color-accent:var(--tds-elevated);--color-accent-foreground:var(--tds-text);--color-border:var(--tds-border)}
.tds-scope.tds-legacy-surface :is([role="dialog"],[role="alertdialog"]){background:var(--tds-surface);color:var(--tds-text);font-family:var(--tds-font-family);border:1px solid var(--tds-border);border-radius:var(--tds-radius-dialog);box-shadow:var(--tds-shadow-dialog)}
.tds-scope.tds-legacy-surface button[aria-label]:not([role="switch"]){min-width:var(--tds-button-min-height);min-height:var(--tds-button-min-height)}
.tds-scope.tds-legacy-surface :is([class*="text-neutral-"],[class*="text-gray-"]){color:var(--tds-muted-text)}
.tds-scope.tds-legacy-surface :is(.bg-white,[class*="bg-neutral-"],[class*="bg-gray-"]){background-color:var(--tds-elevated)}
.tds-scope .tds-roster-policy{display:grid;gap:var(--tds-space-1);margin-block-start:var(--tds-space-3);padding:var(--tds-space-3) var(--tds-space-4);border:1px solid var(--tds-border);border-radius:var(--tds-radius-control);background:var(--tds-elevated)}
.tds-scope .tds-roster-policy .tds-switch-row{font-weight:var(--tds-weight-label)}
.tds-scope .tds-roster-policy :is([role="status"],[role="alert"]){font-size:var(--tds-type-caption)}
.tds-scope .tds-roster-policy [role="status"]{color:var(--tds-success)}
.tds-scope .tds-roster-dialog .tds-roster-table-scroll table{min-width:46rem}
@media(max-width:48rem){.tds-scope .tds-roster-dialog{padding:var(--tds-space-4)!important}.tds-scope .tds-roster-dialog .tds-roster-table-scroll table{min-width:34rem}.tds-scope .tds-roster-dialog .tds-roster-table-scroll :is(th,td):is(:nth-child(3),:nth-child(5),:nth-child(6)){display:none}}

/* Root-owned presentation transport; game themes do not style these controls. */
.tds-scope.tds-presentation-controls{box-sizing:border-box;display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:var(--tds-space-2);min-width:0;color:var(--tds-text);font-family:var(--tds-font-family)}
.tds-scope.tds-presentation-controls .tds-presentation-control{box-sizing:border-box;position:relative;isolation:isolate;overflow:hidden;flex:0 0 auto;min-width:44px;min-height:44px;padding:8px 14px;border-radius:var(--tds-radius-round);font:700 14px/20px var(--tds-font-family);white-space:nowrap;letter-spacing:normal;text-transform:none}
.tds-scope.tds-presentation-controls .tds-presentation-control[data-variant="primary"]{background:var(--tds-action);color:var(--tds-action-text);border-color:transparent}
.tds-scope.tds-presentation-controls .tds-presentation-control:not([data-variant="primary"]){background:var(--tds-elevated);color:var(--tds-text);border-color:var(--tds-border)}
.tds-scope.tds-presentation-controls .tds-presentation-control[aria-pressed="true"]:not([data-variant="primary"]){border-color:var(--tds-action)}
.tds-scope.tds-presentation-controls .tds-presentation-control:focus-visible{outline:2px solid var(--tds-focus);outline-offset:2px}
.tds-scope.tds-presentation-controls .tds-presentation-control-icon{display:inline-flex;align-items:center;justify-content:center;flex:0 0 18px;width:18px;height:18px}
.tds-scope.tds-presentation-controls .tds-presentation-control-icon svg{display:block;width:18px;height:18px}
.tds-scope.tds-presentation-controls .tds-presentation-control-label{min-width:0}
.tds-scope.tds-presentation-controls .tds-presentation-control-progress{position:absolute;inset-inline:0;inset-block-end:0;height:3px;background:currentColor;opacity:.45;transform-origin:left center;pointer-events:none}
.tds-scope.tds-presentation-controls[dir="rtl"] .tds-presentation-control-progress{transform-origin:right center}
.tds-scope.tds-presentation-controls[dir="rtl"] .tds-presentation-control:is([data-presentation-action="previous"],[data-presentation-action="next"][data-next-state="next"]) .tds-presentation-control-icon svg{transform:scaleX(-1)}
/* Keep the reserved Skip slot and the replay action on the same host row. */
@media(max-width:85rem){
.tds-scope.tds-host-toolbar[data-host-lobby="false"] :is(.tds-button,.tds-presentation-control){padding-inline:var(--tds-space-2);min-inline-size:44px}
.tds-scope.tds-host-toolbar [data-presentation-action="replay"] .tds-presentation-control-label{display:none}
}
@media(max-width:40rem){.tds-scope.tds-presentation-controls{gap:4px}.tds-scope.tds-presentation-controls .tds-presentation-control{padding-inline:10px}.tds-scope.tds-presentation-controls .tds-presentation-control-label{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}}
@media(prefers-reduced-motion:reduce){.tds-scope :is(.tds-spinner,.tds-overlay,.tds-dialog-surface,.tds-menu-surface,.tds-tooltip,[data-platform-motion="feedback"],[data-platform-motion="selection"]){animation:none!important}.tds-scope :is(.tds-button,.tds-switch-thumb,.tds-tab,.tds-card[data-interactive="true"]){transition-duration:.001ms!important}.tds-scope :is(.tds-button:not(:disabled):active,.tds-card[data-interactive="true"]:hover){transform:none}}
`
