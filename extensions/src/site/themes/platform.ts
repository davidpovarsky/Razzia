import { PRIMITIVE_TOKENS } from "../../platform-ui/tokens"

/** New platform refinements are scoped, token-based and never enter the editor. */
export const sitePlatformStyle = `
.tds-scope .site-game-media{position:relative;width:100%;aspect-ratio:16/9;overflow:hidden;align-self:start}
.tds-scope .site-game-cover,.tds-scope .site-game-list .site-game-cover{display:block;width:100%;height:100%;aspect-ratio:16/9;object-fit:cover}
.tds-scope .site-cover-label{position:absolute;inset-inline-start:var(--tds-space-3);inset-block-end:var(--tds-space-3);padding:var(--tds-space-1) var(--tds-space-2);border:1px solid var(--tds-border);border-radius:var(--tds-radius-round);color:var(--tds-muted-text);background:var(--tds-surface);font-size:var(--tds-type-caption)}
.tds-scope .site-game-body{min-width:0;padding:var(--tds-space-5)}
.tds-scope .site-game-heading{display:flex;justify-content:space-between;align-items:flex-start;gap:var(--tds-space-2)}
.tds-scope .site-game-heading h3{min-width:0;flex:1;margin:0;overflow-wrap:anywhere}
.tds-scope .site-game-heading>.tds-button{flex-shrink:0}
.tds-scope .site-game-body .button-row .btn{min-height:var(--tds-button-min-height);white-space:normal;text-align:center}
.tds-scope .site-game-list .game-card{display:grid;grid-template-columns:180px minmax(0,1fr);align-items:start;overflow:hidden}
.tds-scope .site-games-empty{grid-column:1/-1}
.tds-scope .list-toolbar .tds-field{min-width:10rem}
.tds-scope .list-toolbar .tds-select{margin:0;height:100%;min-height:var(--tds-button-min-height);border-radius:var(--tds-button-radius);font-size:var(--tds-type-label);font-weight:var(--tds-weight-label)}
.tds-scope .list-toolbar .button-row{align-items:stretch}
.tds-scope .site-prepare-panel{max-inline-size:72rem;margin-inline:auto;container-type:inline-size;container-name:tds-prepare}
.tds-scope .site-prepare-fields{display:grid;gap:var(--tds-space-5);min-width:0;width:100%}
.tds-scope .site-prepare-actions{display:flex;align-items:center;flex-wrap:wrap;gap:var(--tds-space-3)}
.tds-scope .site-prepare-actions>.btn{margin:0;white-space:normal;text-align:center}
@container tds-prepare (max-width:28rem){.tds-scope .site-prepare-actions{align-items:stretch;flex-direction:column}.tds-scope .site-prepare-actions>.btn{width:100%}}
.tds-scope .site-prepare-fields .tds-select{margin:0}
.tds-scope .site-prepare-fields>.btn{justify-self:start;margin:0}
.tds-scope .site-contact-form{display:grid;gap:var(--tds-space-5);width:100%;max-width:38rem}
.tds-scope .site-contact-form>.tds-button{justify-self:start}
.tds-scope .site-package-tools>details{border:1px solid var(--tds-border);border-radius:var(--tds-radius-card);background:var(--tds-surface);padding:var(--tds-space-4)}
.tds-scope .site-package-tools summary{display:flex;align-items:center;gap:var(--tds-space-3);list-style:none;color:var(--tds-text);min-height:var(--tds-button-min-height);padding:var(--tds-space-2);cursor:pointer}
.tds-scope .site-package-tools summary::-webkit-details-marker{display:none}
.tds-scope .site-package-tools summary>svg{flex-shrink:0;color:var(--tds-action)}
.tds-scope .site-package-tools summary::after{content:"";margin-inline-start:auto;width:7px;height:7px;flex-shrink:0;border-bottom:2px solid currentColor;border-right:2px solid currentColor;transform:rotate(45deg);transition:transform .16s ease}
.tds-scope .site-package-tools details[open]>summary::after{transform:rotate(225deg)}
.tds-scope .site-package-tools summary span{display:block;color:var(--tds-muted-text);font-size:var(--tds-type-label);margin-block-start:var(--tds-space-1)}
.tds-scope .site-package-tools details[open]>summary{margin-block-end:var(--tds-space-4)}
.tds-scope .side-advanced{padding-inline:11px;margin-top:var(--tds-space-2)}
.tds-scope .side-advanced>summary{display:flex;align-items:center;gap:10px;list-style:none;padding:10px 14px;border-radius:10px;font-size:13px;font-weight:600;color:var(--tds-muted-text);cursor:pointer}
.tds-scope .side-advanced>summary::-webkit-details-marker{display:none}
.tds-scope .side-advanced>summary::after{content:"";margin-inline-start:auto;width:6px;height:6px;flex-shrink:0;border-bottom:2px solid currentColor;border-right:2px solid currentColor;transform:rotate(45deg);transition:transform .16s ease}
.tds-scope .side-advanced[open]>summary::after{transform:rotate(225deg)}
.tds-scope .site-account-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start;gap:var(--tds-space-5);max-width:72rem}
.tds-scope .site-account-card{display:grid;gap:var(--tds-space-4);padding:clamp(1.25rem,2.5vw,2rem)}
.tds-scope .site-account-billing{margin-block-end:var(--tds-space-6,24px)}
.tds-scope .site-account-card :is(h2,p){margin:0;overflow-wrap:anywhere}
.tds-scope .site-account-card h2{font-size:var(--tds-type-title)}
.tds-scope .site-account-card .tds-badge,.tds-scope .site-account-card>.btn{justify-self:start}
.tds-scope .site-account-card select{margin:0}
.tds-scope .sidebar:dir(rtl){left:auto;right:0}
.tds-scope .main:dir(rtl){margin-left:0;margin-right:auto}
@media(max-width:760px){.tds-scope .sidebar:dir(rtl):not(.open){transform:translateX(105%)}}
.tds-scope .studio-profile{display:inline-flex;align-items:center;gap:var(--tds-space-2);min-height:44px;min-width:0;text-decoration:none;color:var(--tds-text);font-size:var(--tds-type-body);font-weight:var(--tds-weight-label);border-radius:var(--tds-radius-round)}
.tds-scope .studio-profile bdi{display:block;max-width:min(14ch,16cqi);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tds-scope .studio-profile .avatar{display:grid;place-items:center;flex:none;width:36px;height:36px;font-size:13px}
.tds-scope .studio-profile:hover .avatar,.tds-scope .studio-profile:focus-visible .avatar{box-shadow:var(--tds-shadow-focus)}
.tds-scope .profile-name-form{display:flex;align-items:end;flex-wrap:wrap;gap:var(--tds-space-2)}
.tds-scope .profile-name-form>:first-child{flex:1 1 10rem;min-width:0}
.tds-scope .profile-name-form [role=alert]{flex-basis:100%}
@container tds-studio-main (max-width:42rem){.tds-scope .studio-profile bdi{max-width:10ch}.tds-scope .top-actions{margin-inline-start:auto}}
@container tds-studio-main (max-width:32rem){.tds-scope .topbar .top-left{min-width:0;flex:1}.tds-scope .top-left strong{white-space:nowrap;text-overflow:ellipsis;overflow:hidden}.tds-scope .topbar .top-actions{flex-wrap:nowrap}.tds-scope .studio-profile bdi{max-width:min(10ch,21cqi)}}
.tds-scope .main{container-name:tds-studio-main;container-type:inline-size}
@container tds-studio-main (max-width:${PRIMITIVE_TOKENS.breakpoint.desktop}px){.tds-scope .top-actions .search-mini{display:none}}
@container tds-studio-main (max-width:${PRIMITIVE_TOKENS.breakpoint.phone}px){.tds-scope .topbar{height:auto;min-height:4.25rem;flex-wrap:wrap;padding:var(--tds-space-4);gap:var(--tds-space-2)}.tds-scope .top-actions{flex-wrap:wrap;gap:var(--tds-space-2)}.tds-scope .games-grid,.tds-scope .site-account-grid,.tds-scope .site-game-list .game-card{grid-template-columns:minmax(0,1fr)}}
.tds-scope .demo-choice-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--tds-space-4);margin-block:var(--tds-space-6)}
.tds-scope .demo-choice{display:flex;align-items:center;gap:var(--tds-space-3);min-height:5rem;padding:var(--tds-space-4);border:1px solid var(--tds-border);border-radius:var(--tds-radius-card);background:var(--tds-surface);color:var(--tds-text);font-size:var(--tds-type-body);font-weight:var(--tds-weight-label);text-align:start;cursor:pointer}
.tds-scope .demo-choice[aria-pressed="true"]{border-color:var(--tds-action);box-shadow:var(--tds-shadow-focus);background:var(--tds-elevated)}
.tds-scope .demo-choice-number{display:grid;place-items:center;flex-shrink:0;min-width:var(--tds-space-8);min-height:var(--tds-space-8);border:1px solid var(--tds-border);border-radius:var(--tds-radius-round);color:var(--tds-action)}
@media(max-width:900px){.tds-scope .site-game-list .game-card{grid-template-columns:140px minmax(0,1fr)}}
@media(max-width:768px){.tds-scope .site-account-grid{grid-template-columns:minmax(0,1fr)}.tds-scope .demo-choice-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:480px){.tds-scope .site-game-list .game-card{display:block}.tds-scope .demo-choice-grid{grid-template-columns:minmax(0,1fr)}}
`
