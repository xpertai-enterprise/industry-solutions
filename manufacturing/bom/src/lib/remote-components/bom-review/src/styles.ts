export function injectStyles() {
  const style = document.createElement('style')
  style.textContent = `
.bom-root {
--bom-color-warning: color-mix(in srgb, var(--xui-color-destructive) 48%, var(--xui-color-success));
--bom-color-warning-background: color-mix(in srgb, var(--bom-color-warning) 12%, var(--xui-color-card));
--bom-color-primary-background: color-mix(in srgb, var(--xui-color-primary) 12%, var(--xui-color-card));
--bom-color-success-background: var(--xui-color-success-background);
--bom-color-destructive-background: var(--xui-color-destructive-background);
min-height: 560px;
padding: 0;
color: var(--xui-color-foreground);
}
html, body, #root { min-height: 100%; }
.bom-tabs-bar { position: sticky; top: 0; z-index: 40; margin: 0 0 10px; padding: 0 8px; background: color-mix(in srgb, var(--xui-color-background) 94%, transparent); backdrop-filter: blur(10px); border-bottom: 1px solid var(--xui-color-border); }
.bom-tabs { display: flex; align-items: center; gap: 26px; max-width: 100%; overflow-x: auto; scrollbar-width: none; }
.bom-tabs::-webkit-scrollbar { display: none; }
.bom-tab { position: relative; height: 48px; border: 0; border-bottom: 3px solid transparent; border-radius: 0; padding: 0 2px; background: transparent; color: var(--xui-color-muted-foreground); cursor: pointer; font-weight: 800; white-space: nowrap; transition: color 140ms ease, border-color 140ms ease; }
.bom-tab:hover { color: var(--xui-color-foreground); }
.bom-tab.active { color: var(--xui-color-foreground); border-bottom-color: var(--xui-color-primary); }
.bom-tab:focus-visible { outline: 2px solid var(--xui-color-primary); outline-offset: -2px; }
.bom-page-head { display: flex; justify-content: space-between; gap: 16px; align-items: center; padding: 18px 8px 16px; }
.bom-page-head-compact { justify-content: flex-end; padding: 8px 8px 12px; }
.bom-page-head-hidden { display: none; }
.bom-title { color: var(--xui-color-foreground); font-size: var(--xui-font-size-lg); font-weight: 800; line-height: 1.2; }
.bom-subtitle, .bom-muted { color: var(--xui-color-muted-foreground); font-size: var(--xui-font-size-sm); }
.bom-head-actions, .bom-bottom-actions { display: flex; justify-content: flex-end; gap: 8px; }
.bom-blue { background: var(--xui-color-primary); border-color: var(--xui-color-primary); color: var(--xui-color-primary-foreground); }
.bom-green { background: var(--xui-color-success); border-color: var(--xui-color-success); color: var(--xui-color-primary-foreground); }
.bom-stack { display: grid; gap: 16px; }
.bom-contracts { gap: 12px; }
.bom-process { gap: 14px; }
.bom-process-header { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 16px; padding: 8px 8px 0; }
.bom-process-title-block { display: grid; gap: 6px; min-width: 0; }
.bom-process-title-main { min-width: 0; display: flex; align-items: center; gap: 8px 12px; flex-wrap: wrap; }
.bom-process-title-main .bom-title { flex: 0 0 auto; }
.bom-process-metric-chips { min-width: 0; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.bom-process-metric-chip { max-width: 260px; min-height: 26px; display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--xui-color-border); border-radius: 999px; background: color-mix(in srgb, var(--xui-color-muted) 70%, transparent); color: var(--xui-color-foreground); padding: 3px 9px; font-size: 12px; line-height: 1.2; white-space: nowrap; }
.bom-process-metric-label { min-width: 0; color: var(--xui-color-muted-foreground); font-weight: 800; overflow: hidden; text-overflow: ellipsis; }
.bom-process-metric-value { min-width: 0; color: var(--xui-color-foreground); font-weight: 900; overflow: hidden; text-overflow: ellipsis; }
.bom-process-metric-chip.tone-green { border-color: color-mix(in srgb, var(--xui-color-success) 32%, var(--xui-color-border)); background: var(--bom-color-success-background); }
.bom-process-metric-chip.tone-green .bom-process-metric-value { color: var(--xui-color-success); }
.bom-process-metric-chip.tone-orange { border-color: color-mix(in srgb, var(--bom-color-warning) 32%, var(--xui-color-border)); background: var(--bom-color-warning-background); }
.bom-process-metric-chip.tone-orange .bom-process-metric-value { color: var(--bom-color-warning); }
.bom-process-metric-chip.tone-blue { border-color: color-mix(in srgb, var(--xui-color-primary) 28%, var(--xui-color-border)); background: var(--bom-color-primary-background); }
.bom-process-metric-chip.tone-blue .bom-process-metric-value { color: var(--xui-color-primary); }
.bom-process-controls { display: flex; align-items: end; justify-content: flex-end; gap: 8px; flex-wrap: wrap; min-width: 0; }
.bom-process-contract-select { min-width: 280px; }
.bom-process-flow-wrap { max-width: 100%; margin: 0 8px; overflow-x: auto; border-top: 1px solid var(--xui-color-border); border-bottom: 1px solid var(--xui-color-border); background: var(--xui-color-card); }
.bom-process-flow { min-width: 920px; display: grid; grid-template-columns: repeat(11, auto); align-items: start; gap: 8px; padding: 22px 18px 18px; }
.bom-process-node { width: 116px; display: grid; justify-items: center; gap: 8px; text-align: center; color: var(--xui-color-muted-foreground); }
.bom-process-node-ring { width: 52px; height: 52px; border-radius: 50%; display: grid; place-items: center; border: 4px solid var(--xui-color-border); background: var(--xui-color-background); color: var(--xui-color-muted-foreground); font-size: 12px; font-weight: 900; }
.bom-process-node.done .bom-process-node-ring { border-color: var(--xui-color-success); color: var(--xui-color-success); background: var(--bom-color-success-background); }
.bom-process-node.active .bom-process-node-ring { border-color: var(--xui-color-primary); color: var(--xui-color-primary); background: var(--bom-color-primary-background); }
.bom-process-node.blocked .bom-process-node-ring { border-color: var(--xui-color-destructive); color: var(--xui-color-destructive); background: var(--bom-color-destructive-background); }
.bom-process-node-title { color: var(--xui-color-foreground); font-weight: 900; line-height: 1.25; min-height: 32px; display: flex; align-items: center; }
.bom-process-node-status { font-size: 12px; font-weight: 800; }
.bom-process-arrow { min-width: 28px; height: 52px; display: flex; align-items: center; justify-content: center; color: var(--xui-color-muted-foreground); font-weight: 900; }
.bom-process-cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; padding: 0 8px; }
.bom-process-card { min-height: 136px; display: grid; align-content: start; gap: 10px; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-card); padding: 14px; overflow: hidden; }
.bom-process-card.done { border-color: color-mix(in srgb, var(--xui-color-success) 34%, var(--xui-color-border)); }
.bom-process-card.active { border-color: color-mix(in srgb, var(--xui-color-primary) 38%, var(--xui-color-border)); }
.bom-process-card.blocked { border-color: color-mix(in srgb, var(--xui-color-destructive) 42%, var(--xui-color-border)); }
.bom-process-card-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: start; }
.bom-process-card-head strong, .bom-process-card-head span { display: block; min-width: 0; overflow-wrap: anywhere; }
.bom-process-card-head strong { color: var(--xui-color-foreground); font-size: var(--xui-font-size-md); }
.bom-process-card-head span { margin-top: 4px; color: var(--xui-color-muted-foreground); font-size: var(--xui-font-size-sm); line-height: 1.45; }
.bom-process-status { flex: 0 0 auto; display: inline-flex; align-items: center; min-height: 24px; border-radius: 999px; padding: 0 9px; background: var(--xui-color-muted); color: var(--xui-color-muted-foreground); font-size: 12px; font-weight: 900; white-space: nowrap; }
.bom-process-status.done { color: var(--xui-color-success); background: var(--bom-color-success-background); }
.bom-process-status.active { color: var(--xui-color-primary); background: var(--bom-color-primary-background); }
.bom-process-status.blocked { color: var(--xui-color-destructive); background: var(--bom-color-destructive-background); }
.bom-process-card-count { color: var(--xui-color-foreground); font-weight: 800; }
.bom-process-card-warnings { margin: 0; padding-left: 18px; color: var(--xui-color-destructive); line-height: 1.5; }
.bom-process-swimlane-wrap { max-width: 100%; margin: 0; overflow-x: auto; border: 1px solid var(--xui-color-border); border-left: 0; border-radius: 0 var(--xui-radius-sm) var(--xui-radius-sm) 0; background: var(--xui-color-card); }
.bom-process-swimlane-canvas { --bom-process-lane-width: 292px; position: relative; min-width: calc(var(--bom-process-lane-width) * 6); padding: 22px 16px 30px 0; }
.bom-process-edge-layer { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; overflow: visible; z-index: 1; }
.bom-process-edge-layer marker path { fill: var(--xui-color-primary); }
.bom-process-edge path { fill: none; stroke: var(--xui-color-primary); stroke-width: 2; opacity: 0.78; }
.bom-process-edge-hit { fill: none; stroke: transparent !important; stroke-width: 18; opacity: 1; pointer-events: stroke; cursor: help; }
.bom-process-stage-row { position: relative; z-index: 2; display: grid; grid-template-columns: repeat(6, var(--bom-process-lane-width)); gap: 0; align-items: start; padding-bottom: 22px; transform: translateX(-36px); }
.bom-process-stage-head { position: relative; display: grid; justify-items: center; gap: 8px; text-align: center; min-height: 116px; padding: 0 24px; }
.bom-process-stage-head::after { content: ''; position: absolute; top: 112px; bottom: -720px; left: 50%; border-left: 1px dashed color-mix(in srgb, var(--xui-color-primary) 36%, transparent); pointer-events: none; }
.bom-process-stage-icon { width: 54px; height: 54px; display: grid; place-items: center; border-radius: 50%; border: 5px solid color-mix(in srgb, var(--xui-color-primary) 20%, var(--xui-color-border)); background: var(--xui-color-primary); color: var(--xui-color-primary-foreground); box-shadow: 0 0 0 5px var(--xui-color-card); }
.bom-process-stage-icon svg { width: 27px; height: 27px; display: block; }
.bom-process-stage-head.done .bom-process-stage-icon { background: var(--xui-color-success); border-color: color-mix(in srgb, var(--xui-color-success) 24%, var(--xui-color-border)); }
.bom-process-stage-head.blocked .bom-process-stage-icon { background: var(--xui-color-destructive); border-color: color-mix(in srgb, var(--xui-color-destructive) 24%, var(--xui-color-border)); }
.bom-process-stage-head.pending .bom-process-stage-icon { background: var(--xui-color-muted-foreground); border-color: var(--xui-color-border); }
.bom-process-stage-title { color: var(--xui-color-foreground); font-size: 15px; font-weight: 900; line-height: 1.25; }
.bom-process-stage-summary { width: 100%; min-height: 34px; color: var(--xui-color-muted-foreground); font-size: 12px; line-height: 1.4; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.bom-process-stage-arrow { position: absolute; top: 27px; left: calc(50% + 62px); width: 170px; height: 2px; background: var(--xui-color-primary); }
.bom-process-stage-arrow::after { content: ''; position: absolute; right: -1px; top: -5px; border-left: 10px solid var(--xui-color-primary); border-top: 6px solid transparent; border-bottom: 6px solid transparent; }
.bom-process-lanes { position: relative; z-index: 2; display: grid; grid-template-columns: repeat(6, var(--bom-process-lane-width)); gap: 0; align-items: start; transform: translateX(-36px); }
.bom-process-lane { position: relative; display: grid; justify-items: center; align-content: start; gap: 108px; min-height: 620px; padding: 52px 30px 16px; }
.bom-process-lane-empty { min-height: 78px; display: grid; place-items: center; border: 1px dashed var(--xui-color-border); border-radius: var(--xui-radius-sm); color: var(--xui-color-muted-foreground); background: color-mix(in srgb, var(--xui-color-muted) 60%, transparent); font-weight: 800; }
.bom-process-entity-card { position: relative; z-index: 3; width: 184px; min-height: 82px; display: grid; align-content: start; gap: 7px; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: color-mix(in srgb, var(--xui-color-card) 96%, var(--xui-color-background)); padding: 10px 11px; box-shadow: 0 8px 22px rgba(15, 23, 42, 0.07); overflow: hidden; color: inherit; font: inherit; text-align: left; cursor: pointer; transition: border-color 140ms ease, box-shadow 140ms ease, transform 140ms ease; }
.bom-process-entity-card:hover, .bom-process-entity-card:focus-visible { transform: translateY(-1px); box-shadow: 0 12px 28px rgba(15, 23, 42, 0.12); outline: none; }
.bom-process-entity-card:focus-visible { box-shadow: 0 0 0 2px color-mix(in srgb, var(--xui-color-primary) 55%, transparent), 0 12px 28px rgba(15, 23, 42, 0.12); }
.bom-process-entity-card.selected { border-width: 2px; }
.bom-process-entity-card.tone-green { border-color: color-mix(in srgb, var(--xui-color-success) 54%, var(--xui-color-border)); }
.bom-process-entity-card.tone-blue { border-color: color-mix(in srgb, var(--xui-color-primary) 46%, var(--xui-color-border)); }
.bom-process-entity-card.tone-orange { border-color: color-mix(in srgb, var(--bom-color-warning) 48%, var(--xui-color-border)); }
.bom-process-entity-card.tone-red { border-color: color-mix(in srgb, var(--xui-color-destructive) 54%, var(--xui-color-border)); }
.bom-process-entity-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: start; }
.bom-process-entity-main { min-width: 0; display: grid; gap: 3px; }
.bom-process-entity-title { color: var(--xui-color-foreground); font-size: 14px; font-weight: 900; line-height: 1.22; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bom-process-entity-subtitle { color: var(--xui-color-muted-foreground); font-size: 12px; line-height: 1.35; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bom-process-entity-name { color: var(--xui-color-primary); font-size: 11px; font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: 0.86; }
.bom-process-entity-fields { display: grid; grid-template-columns: minmax(76px, 0.78fr) minmax(0, 1fr); gap: 5px 8px; margin: 0; font-size: 11px; line-height: 1.35; }
.bom-process-entity-fields dt { color: var(--xui-color-muted-foreground); font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bom-process-entity-fields dd { margin: 0; color: var(--xui-color-foreground); overflow-wrap: anywhere; }
.bom-process-entity-badges { display: flex; flex-wrap: wrap; gap: 5px; }
.bom-process-entity-badges .bom-chip { max-width: 100%; height: 21px; border-radius: 4px; padding: 0 6px; font-size: 10px; }
.bom-process-entity-warnings { margin: 0; padding-left: 16px; color: var(--xui-color-destructive); font-size: 11px; line-height: 1.45; }
.bom-process-entity-warning-dot { position: absolute; right: 8px; bottom: 7px; width: 18px; height: 18px; display: grid; place-items: center; border-radius: 50%; color: var(--xui-color-primary-foreground); background: var(--xui-color-destructive); font-size: 11px; font-weight: 900; }
.bom-process-tooltip { position: fixed; z-index: 3000; max-width: min(380px, calc(100vw - 32px)); max-height: min(420px, calc(100dvh - 32px)); transform: translate(14px, 14px); overflow: auto; pointer-events: none; border: 1px solid color-mix(in srgb, var(--xui-color-foreground) 14%, var(--xui-color-border)); border-radius: var(--xui-radius-sm); background: color-mix(in srgb, var(--xui-color-background) 98%, var(--xui-color-foreground)); color: var(--xui-color-foreground); box-shadow: 0 18px 50px rgba(15, 23, 42, 0.22); padding: 10px 12px; white-space: pre-wrap; overflow-wrap: anywhere; font-size: 12px; line-height: 1.55; }
.bom-process-detail-dialog { width: min(760px, calc(100vw - 32px)); }
.bom-process-detail-body { gap: 12px; }
.bom-process-detail-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 14px 16px 16px; gap: 12px 18px; }
.bom-process-detail-fields .bom-field { min-width: 0; }
.bom-process-detail-fields .bom-field-value { font-size: var(--xui-font-size-sm); overflow-wrap: anywhere; }
.bom-process-detail-chips { padding: 14px 16px 16px; }
.bom-process-detail-warning-list { margin: 0; }
.bom-card { background: var(--xui-color-card); border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); color: var(--xui-color-card-foreground); overflow: hidden; }
.bom-card-title { display: flex; align-items: center; gap: 10px; padding: 16px 18px; border-bottom: 1px solid var(--xui-color-border); font-weight: 700; }
.bom-card-title-actions { flex-wrap: wrap; }
.bom-card-actions { margin-left: auto; display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.bom-row-actions { display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; }
.bom-danger-button { color: var(--xui-color-destructive); background: var(--bom-color-destructive-background); border-color: color-mix(in srgb, var(--xui-color-destructive) 40%, var(--xui-color-border)); font-weight: 700; }
.bom-subtle-danger-button { color: var(--xui-color-destructive); background: transparent; border-color: color-mix(in srgb, var(--xui-color-destructive) 28%, var(--xui-color-border)); font-weight: 600; }
.bom-subtle-danger-button:hover:not(:disabled) { background: var(--bom-color-destructive-background); }
.bom-chip { display: inline-flex; align-items: center; height: 24px; border-radius: 999px; padding: 0 10px; background: var(--bom-color-primary-background); color: var(--xui-color-primary); font-size: var(--xui-font-size-xs); font-weight: 700; white-space: nowrap; word-break: keep-all; }
.bom-chip-muted { color: var(--xui-color-muted-foreground); background: var(--xui-color-muted); opacity: 0.72; }
.bom-chip-destructive { color: var(--xui-color-destructive); background: var(--bom-color-destructive-background); }
.bom-source-doc-chip { max-width: 100%; border: 0; font-family: inherit; white-space: nowrap; cursor: pointer; }
button.bom-source-doc-chip:hover { color: var(--xui-color-primary-foreground); background: var(--xui-color-primary); }
button.bom-source-doc-chip:disabled { cursor: wait; opacity: 0.68; }
.bom-source-doc-chip-disabled { cursor: default; opacity: 0.72; }
.bom-contract-status.parsing { color: var(--bom-color-warning); background: var(--bom-color-warning-background); }
.bom-contract-status.parsed { color: var(--xui-color-success); background: var(--bom-color-success-background); }
.bom-reparse-chip.running, .bom-reparse-chip.queued { color: var(--bom-color-warning); background: var(--bom-color-warning-background); }
.bom-reparse-chip.succeeded { color: var(--xui-color-success); background: var(--bom-color-success-background); }
.bom-reparse-chip.failed { color: var(--xui-color-destructive); background: var(--bom-color-destructive-background); }
.bom-reference-chip.resolved { color: var(--xui-color-success); background: var(--bom-color-success-background); }
.bom-reference-chip.warning { color: var(--bom-color-warning); background: var(--bom-color-warning-background); }
.bom-chip-list { display: flex; flex-wrap: wrap; gap: 8px; }
.bom-fields { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 18px 48px; padding: 20px 24px; }
.bom-field-label { color: var(--xui-color-muted-foreground); font-size: var(--xui-font-size-sm); margin-bottom: 8px; }
.bom-field-value { color: var(--xui-color-card-foreground); font-weight: 700; font-size: var(--xui-font-size-md); }
.bom-good { color: var(--xui-color-success); }
.bom-source { margin: 18px 20px 22px; padding: 14px 16px; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); min-height: 120px; max-height: 220px; overflow: auto; background: var(--xui-color-muted); color: var(--xui-color-foreground); line-height: 1.75; }
.bom-source p { margin: 0 0 8px; }
.bom-mark { background: var(--bom-color-warning-background); color: inherit; border-radius: 4px; padding: 1px 3px; }
.bom-table-wrap { border-left: 0; border-right: 0; border-bottom: 0; border-radius: 0; }
.bom-material-table-wrap { max-width: 100%; overflow-x: auto; }
.bom-table { min-width: 980px; }
.bom-table th { background: var(--xui-color-muted); color: var(--xui-color-muted-foreground); font-weight: 700; }
.bom-code { color: var(--xui-color-primary); font-weight: 700; }
.bom-op-tag { display: inline-flex; align-items: center; height: 24px; border-radius: 4px; padding: 0 8px; font-size: 12px; font-weight: 700; white-space: nowrap; word-break: keep-all; }
.bom-tag-add { color: var(--xui-color-success); border: 1px solid color-mix(in srgb, var(--xui-color-success) 36%, transparent); background: var(--bom-color-success-background); }
.bom-tag-modify { color: var(--bom-color-warning); border: 1px solid color-mix(in srgb, var(--bom-color-warning) 36%, transparent); background: var(--bom-color-warning-background); }
.bom-tag-delete { color: var(--xui-color-destructive); border: 1px solid color-mix(in srgb, var(--xui-color-destructive) 36%, transparent); background: var(--bom-color-destructive-background); }
.bom-confidence { display: inline-flex; align-items: center; gap: 8px; min-width: 132px; }
.bom-bar { display: inline-flex; width: 86px; height: 6px; border-radius: 999px; background: var(--xui-color-muted); overflow: hidden; }
.bom-bar span { display: block; height: 100%; border-radius: inherit; background: var(--xui-color-success); }
.bom-bar span.low { background: var(--bom-color-warning); }
.bom-conf-low { color: var(--bom-color-warning); }
.bom-score-cell { display: grid; gap: 6px; min-width: 172px; align-content: start; }
.bom-formula-inline { color: var(--xui-color-muted-foreground); font-size: 12px; }
.bom-formula-inline summary { cursor: pointer; font-weight: 700; color: var(--xui-color-primary); }
.bom-formula-inline .bom-formula-panel { margin-top: 6px; min-width: 260px; }
.bom-formula-card { grid-column: 1 / -1; }
.bom-formula-panels { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; padding: 0 18px 18px; }
.bom-formula-panel { display: grid; gap: 8px; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-card); padding: 10px 12px; }
.bom-formula-title { font-weight: 800; color: var(--xui-color-card-foreground); }
.bom-formula-expression { display: grid; gap: 4px; color: var(--xui-color-muted-foreground); }
.bom-formula-expression code { white-space: normal; word-break: break-word; color: var(--xui-color-card-foreground); background: var(--xui-color-muted); border-radius: 4px; padding: 6px 8px; font-size: 12px; line-height: 1.5; }
.bom-formula-result { display: flex; flex-wrap: wrap; gap: 8px 14px; font-weight: 700; }
.bom-formula-terms { display: grid; gap: 6px; }
.bom-formula-term { display: flex; flex-wrap: wrap; gap: 4px 10px; align-items: center; border-top: 1px solid var(--xui-color-border); padding-top: 6px; font-size: 12px; line-height: 1.45; }
.bom-formula-term-label { font-weight: 800; color: var(--xui-color-card-foreground); }
.bom-formula-term-description { flex-basis: 100%; }
.bom-formula-term-groups { flex-basis: 100%; display: grid; gap: 6px; margin-top: 2px; }
.bom-formula-term-group { display: grid; gap: 4px; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-muted); padding: 6px 8px; }
.bom-formula-term-group-title { display: flex; justify-content: space-between; gap: 8px; font-weight: 800; color: var(--xui-color-card-foreground); }
.bom-formula-term-group ul { margin: 0; padding-left: 18px; color: var(--xui-color-muted-foreground); }
.bom-formula-term-group li { margin: 2px 0; overflow-wrap: anywhere; }
.bom-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.bom-stat-card { background: var(--xui-color-card); border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); min-height: 86px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; }
.bom-stat-value { font-size: 28px; font-weight: 800; }
.bom-stat-value.green { color: var(--xui-color-success); }
.bom-stat-value.orange { color: var(--bom-color-warning); }
.bom-warning { min-height: 52px; display: flex; align-items: center; border: 1px solid color-mix(in srgb, var(--bom-color-warning) 36%, transparent); background: var(--bom-color-warning-background); border-radius: var(--xui-radius-sm); padding: 0 18px; color: var(--bom-color-warning); font-weight: 700; }
.bom-inline-input { width: 190px; font-weight: 700; }
.bom-qty-input { width: 90px; }
.bom-input-warn { border-color: var(--bom-color-warning); background: var(--bom-color-warning-background); }
.xui-actions .xui-button-sm { cursor: pointer; transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, box-shadow 120ms ease, transform 120ms ease; }
.xui-actions .xui-button-sm:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 4px 10px rgba(15, 23, 42, 0.12); }
.xui-actions .xui-button-sm:active:not(:disabled) { transform: translateY(0); box-shadow: none; }
.xui-actions .xui-button-sm:disabled { cursor: not-allowed; opacity: 0.58; }
.bom-approve { color: var(--xui-color-success); background: var(--bom-color-success-background); border-color: color-mix(in srgb, var(--xui-color-success) 28%, transparent); }
.bom-approve:hover:not(:disabled) { color: var(--xui-color-primary-foreground); background: var(--xui-color-success); border-color: var(--xui-color-success); }
.bom-edit { color: var(--bom-color-warning); background: var(--bom-color-warning-background); border-color: color-mix(in srgb, var(--bom-color-warning) 28%, transparent); }
.bom-edit:hover:not(:disabled) { color: var(--xui-color-primary-foreground); background: var(--bom-color-warning); border-color: var(--bom-color-warning); }
.bom-reject { color: var(--xui-color-destructive); background: var(--bom-color-destructive-background); border-color: color-mix(in srgb, var(--xui-color-destructive) 28%, transparent); }
.bom-reject:hover:not(:disabled) { color: var(--xui-color-primary-foreground); background: var(--xui-color-destructive); border-color: var(--xui-color-destructive); }
.bom-review-status { color: var(--xui-color-muted-foreground); }
.bom-review-status.confirmed { color: var(--xui-color-success); }
.bom-review-status.modified { color: var(--bom-color-warning); }
.bom-review-status.rejected { color: var(--xui-color-destructive); }
.bom-learning { border: 1px solid color-mix(in srgb, var(--xui-color-success) 34%, transparent); background: var(--bom-color-success-background); color: var(--xui-color-success); border-radius: var(--xui-radius-sm); padding: 14px 18px; font-weight: 700; }
.bom-empty { padding: 28px; }
.bom-empty-title { font-size: 18px; font-weight: 800; margin-bottom: 8px; }
.bom-work-order-list { display: grid; gap: 8px; margin-top: 18px; }
.bom-work-order-item { display: flex; justify-content: space-between; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); padding: 10px 12px; background: var(--xui-color-card); }
.bom-success { color: var(--xui-color-success); background: var(--bom-color-success-background); border-color: color-mix(in srgb, var(--xui-color-success) 30%, transparent); }
.bom-upload-panel { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 18px; }
.bom-maintenance-file-button { white-space: nowrap; }
.bom-maintenance-action-button, .bom-profile-add-button, .bom-profile-submit-button { white-space: nowrap; color: var(--xui-color-primary); background: var(--bom-color-primary-background); border-color: color-mix(in srgb, var(--xui-color-primary) 40%, var(--xui-color-border)); font-weight: 700; }
.bom-maintenance-action-button:hover:not(:disabled), .bom-profile-add-button:hover:not(:disabled), .bom-profile-submit-button:hover:not(:disabled) { background: color-mix(in srgb, var(--xui-color-primary) 18%, var(--xui-color-card)); }
.bom-file-button input { display: none; }
.bom-file-name { min-width: 220px; color: var(--xui-color-muted-foreground); font-size: var(--xui-font-size-sm); }
.bom-maintenance-fields { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.bom-maintenance-warning { margin: 0 18px 14px; }
.bom-error-list, .bom-warning-list { margin: 0 18px 14px; padding: 12px 14px; border-radius: var(--xui-radius-sm); line-height: 1.7; }
.bom-error-list { color: var(--xui-color-destructive); background: var(--bom-color-destructive-background); border: 1px solid color-mix(in srgb, var(--xui-color-destructive) 28%, transparent); }
.bom-warning-list { color: var(--bom-color-warning); background: var(--bom-color-warning-background); border: 1px solid color-mix(in srgb, var(--bom-color-warning) 28%, transparent); }
.bom-import-list { display: grid; gap: 8px; padding: 14px 18px 18px; }
.bom-import-row { display: grid; grid-template-columns: minmax(0, 1fr) max-content; gap: 10px; align-items: stretch; min-width: 0; }
.bom-import-item { display: grid; grid-template-columns: minmax(120px, 0.9fr) minmax(160px, 1.1fr) minmax(0, 1.8fr) minmax(132px, 0.7fr); gap: 12px; align-items: center; min-width: 0; width: 100%; overflow: hidden; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-card); color: var(--xui-color-foreground); padding: 10px 12px; text-align: left; cursor: pointer; }
.bom-import-item > span { display: block; min-width: 0; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bom-import-item.active { border-color: color-mix(in srgb, var(--xui-color-primary) 42%, var(--xui-color-border)); background: var(--bom-color-primary-background); }
.bom-import-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: nowrap; }
.bom-understand-import { min-width: 82px; color: var(--xui-color-primary); background: var(--bom-color-primary-background); border-color: color-mix(in srgb, var(--xui-color-primary) 40%, var(--xui-color-border)); font-weight: 700; white-space: nowrap; }
.bom-delete-import, .bom-delete-profile { min-width: 72px; color: var(--xui-color-destructive); background: var(--bom-color-destructive-background); border-color: color-mix(in srgb, var(--xui-color-destructive) 40%, var(--xui-color-border)); font-weight: 700; white-space: nowrap; }
.bom-profile-table-wrap { max-width: 100%; overflow-x: auto; }
.bom-profile-table { min-width: 1540px; table-layout: fixed; }
.bom-profile-table th:nth-child(1), .bom-profile-table td:nth-child(1) { width: 190px; }
.bom-profile-table th:nth-child(2), .bom-profile-table td:nth-child(2) { width: 86px; }
.bom-profile-table th:nth-child(3), .bom-profile-table td:nth-child(3) { width: 116px; }
.bom-profile-table th:nth-child(4), .bom-profile-table td:nth-child(4) { width: 112px; }
.bom-profile-table th:nth-child(5), .bom-profile-table td:nth-child(5) { width: 230px; }
.bom-profile-table th:nth-child(6), .bom-profile-table td:nth-child(6) { width: 260px; }
.bom-profile-table th:nth-child(7), .bom-profile-table td:nth-child(7) { width: 190px; }
.bom-profile-table th:nth-child(8), .bom-profile-table td:nth-child(8) { width: 96px; }
.bom-profile-table th:nth-child(9), .bom-profile-table td:nth-child(9) { width: 150px; }
.bom-profile-table th:nth-child(10), .bom-profile-table td:nth-child(10) { width: 410px; }
.bom-profile-table td { vertical-align: top; }
.bom-profile-row-clickable { cursor: pointer; }
.bom-profile-row-clickable:hover td, .bom-profile-row-clickable:focus td { background: var(--bom-color-primary-background); }
.bom-profile-row-clickable:focus { outline: 2px solid var(--xui-color-primary); outline-offset: -2px; }
.bom-profile-preview-hint { margin-left: auto; font-size: var(--xui-font-size-sm); font-weight: 600; }
.bom-profile-root-name, .bom-profile-summary { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bom-profile-attribute-list { display: flex; flex-wrap: wrap; gap: 6px; align-items: flex-start; }
.bom-profile-attribute { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; min-height: 24px; border-radius: 4px; padding: 2px 7px; background: var(--xui-color-muted); color: var(--xui-color-foreground); font-size: 12px; }
.bom-profile-attribute strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 120px; }
.bom-profile-chip-list .bom-chip { max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bom-profile-actions { display: inline-flex; align-items: center; gap: 8px; flex-wrap: nowrap; white-space: nowrap; }
.bom-profile-actions .xui-button { flex: 0 0 auto; }
.bom-material-master-row-actions, .bom-technical-notice-row-actions { flex-wrap: nowrap; white-space: nowrap; min-width: max-content; }
.bom-material-master-row-actions .xui-button, .bom-technical-notice-row-actions .xui-button { flex: 0 0 auto; transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease, box-shadow 120ms ease, transform 120ms ease; }
.bom-material-master-row-actions .xui-button:hover:not(:disabled), .bom-technical-notice-row-actions .xui-button:hover:not(:disabled) { border-color: color-mix(in srgb, var(--xui-color-primary) 42%, var(--xui-color-border)); background: var(--bom-color-primary-background); color: var(--xui-color-primary); box-shadow: 0 4px 12px rgba(15, 23, 42, 0.10); transform: translateY(-1px); }
.bom-material-master-row-actions .xui-button:focus-visible, .bom-technical-notice-row-actions .xui-button:focus-visible { outline: 2px solid var(--xui-color-primary); outline-offset: 2px; }
.bom-material-master-row-actions .xui-button:active:not(:disabled), .bom-technical-notice-row-actions .xui-button:active:not(:disabled) { box-shadow: none; transform: translateY(0); }
.bom-material-master-row-actions .xui-button:disabled, .bom-technical-notice-row-actions .xui-button:disabled { cursor: not-allowed; opacity: 0.58; }
.bom-material-master-ai-button { color: var(--xui-color-primary); background: var(--bom-color-primary-background); border-color: color-mix(in srgb, var(--xui-color-primary) 34%, var(--xui-color-border)); font-weight: 800; }
.bom-material-master-ai-button:hover:not(:disabled) { color: var(--xui-color-primary-foreground); background: var(--xui-color-primary); border-color: var(--xui-color-primary); }
.bom-material-master-recommendation-button { color: var(--xui-color-primary); background: var(--bom-color-primary-background); border-color: color-mix(in srgb, var(--xui-color-primary) 42%, var(--xui-color-border)); font-weight: 800; }
.bom-material-master-recommendation-button:hover:not(:disabled), .bom-material-master-recommendation-button:focus-visible:not(:disabled) { color: var(--xui-color-primary-foreground); background: var(--xui-color-primary); border-color: var(--xui-color-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--xui-color-primary) 14%, transparent); }
.bom-material-master-recommendation-button:active:not(:disabled) { transform: translateY(1px); }
.bom-profile-dialog { position: absolute; top: 50%; left: 50%; width: min(980px, calc(100vw - 32px)); max-height: min(860px, calc(100dvh - 32px)); box-sizing: border-box; transform: translate(-50%, -50%); pointer-events: auto; display: flex; flex-direction: column; overflow: hidden; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-md); background: var(--xui-color-background); color: var(--xui-color-foreground); box-shadow: 0 24px 70px rgba(15, 23, 42, 0.24); padding: 16px; }
.bom-profile-dialog-head { align-items: center; padding: 4px 0 12px; }
.bom-profile-dialog-head .bom-card-title { padding: 0; border: 0; font-size: 18px; }
.bom-profile-dialog-body { min-height: 0; flex: 1 1 auto; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; padding-right: 4px; }
.bom-profile-dialog-section { overflow: visible; border: 0; background: transparent; color: var(--xui-color-foreground); }
.bom-profile-dialog-section .bom-card-title { padding: 0 2px 8px; border: 0; }
.bom-profile-dialog-section-body { overflow: hidden; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-card); color: var(--xui-color-card-foreground); }
.bom-profile-dialog-grid { grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); padding: 14px; }
.bom-profile-dialog-grid .bom-field { min-width: 0; }
.bom-profile-dialog-grid .bom-field-value { overflow-wrap: anywhere; }
.bom-profile-manual-dialog { width: min(840px, calc(100vw - 32px)); }
.bom-profile-manual-form { min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.bom-profile-manual-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 18px; padding: 14px; }
.bom-profile-manual-grid .bom-field-control { min-width: 0; }
.bom-profile-text-field-body { padding: 12px 14px; }
.bom-profile-text-field-body .xui-input { width: 100%; }
.bom-profile-manual-textarea { min-height: 220px; resize: vertical; line-height: 1.6; }
.bom-profile-manual-actions { border-top: 1px solid var(--xui-color-border); padding-top: 12px; }
.bom-material-master-form { min-height: 0; flex: 1 1 auto; display: flex; flex-direction: column; overflow: hidden; gap: 14px; }
.bom-material-master-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.bom-material-merge-candidates { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 10px; padding: 12px; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-card); }
.bom-material-merge-candidate { position: relative; display: block; min-width: 0; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); padding: 10px; background: var(--xui-color-background); }
.bom-material-merge-candidate.selected { border-color: var(--xui-color-primary); background: var(--bom-color-primary-background); }
.bom-material-merge-candidate-main { display: grid; gap: 5px; min-width: 0; }
.bom-material-merge-candidate-title { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; min-width: 0; }
.bom-material-merge-candidate-meta { display: flex; flex-wrap: wrap; gap: 6px 10px; color: var(--xui-color-muted-foreground); font-size: var(--xui-font-size-sm); }
.bom-material-merge-recommendation-chip { height: 22px; padding: 0 8px; }
.bom-material-merge-candidate-reason { color: var(--xui-color-muted-foreground); font-size: var(--xui-font-size-sm); line-height: 1.45; overflow-wrap: anywhere; }
.bom-material-merge-candidate-reason strong { color: var(--xui-color-foreground); font-weight: 800; }
.bom-material-merge-candidate-actions { position: absolute; z-index: 2; top: 10px; right: 10px; display: grid; gap: 8px; justify-items: end; min-width: 128px; padding: 8px; border: 1px solid color-mix(in srgb, var(--xui-color-border) 78%, transparent); border-radius: var(--xui-radius-sm); background: color-mix(in srgb, var(--xui-color-card) 94%, transparent); box-shadow: 0 10px 24px color-mix(in srgb, var(--xui-color-foreground) 12%, transparent); opacity: 0; visibility: hidden; pointer-events: none; transform: translateY(-4px); transition: opacity 120ms ease, visibility 120ms ease, transform 120ms ease; }
.bom-material-merge-candidate:hover .bom-material-merge-candidate-actions, .bom-material-merge-candidate:focus-within .bom-material-merge-candidate-actions { opacity: 1; visibility: visible; pointer-events: auto; transform: translateY(0); }
.bom-material-standard-search { display: flex; gap: 8px; padding: 12px; border-bottom: 1px solid var(--xui-color-border); }
.bom-material-standard-search .xui-input { min-width: 0; flex: 1 1 auto; }
.bom-material-standard-results { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 10px; padding: 12px; }
.bom-material-standard-result { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: start; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-background); padding: 10px; }
.bom-material-standard-result-main { min-width: 0; display: grid; gap: 5px; }
.bom-alert { border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); padding: 10px 12px; font-weight: 700; }
.bom-alert-error { border-color: color-mix(in srgb, var(--xui-color-destructive) 35%, var(--xui-color-border)); color: var(--xui-color-destructive); background: color-mix(in srgb, var(--xui-color-destructive) 8%, var(--xui-color-card)); }
.bom-material-merge-standard-button { border-color: color-mix(in srgb, var(--xui-color-primary) 30%, var(--xui-color-border)); color: var(--xui-color-foreground); background: var(--xui-color-card); transition: border-color 120ms ease, background-color 120ms ease, color 120ms ease, box-shadow 120ms ease, transform 120ms ease; }
.bom-material-merge-standard-button:hover:not(:disabled), .bom-material-merge-standard-button:focus-visible:not(:disabled) { border-color: var(--xui-color-primary); background: var(--bom-color-primary-background); color: var(--xui-color-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--xui-color-primary) 14%, transparent); }
.bom-material-merge-standard-button:active:not(:disabled) { transform: translateY(1px); background: color-mix(in srgb, var(--xui-color-primary) 16%, var(--xui-color-card)); box-shadow: 0 0 0 2px color-mix(in srgb, var(--xui-color-primary) 18%, transparent); }
.bom-material-merge-standard-icon { width: 36px; height: 36px; display: inline-flex; align-items: center; justify-content: center; border: 1px solid var(--xui-color-primary); border-radius: 999px; color: var(--xui-color-primary); background: var(--bom-color-primary-background); box-shadow: 0 0 0 3px color-mix(in srgb, var(--xui-color-primary) 10%, transparent); }
.bom-material-merge-standard-icon svg { width: 18px; height: 18px; fill: currentColor; }
.bom-material-merge-checkbox { white-space: nowrap; }
.bom-material-merge-layout { display: grid; grid-template-columns: minmax(300px, 0.9fr) minmax(420px, 1.25fr); gap: 14px; padding: 14px; align-items: stretch; }
.bom-material-merge-pane { min-width: 0; display: grid; align-content: start; gap: 12px; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-background); padding: 12px; }
.bom-material-merge-pane-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; min-width: 0; }
.bom-material-merge-pane-head strong { display: block; margin-bottom: 3px; }
.bom-material-merge-pane-head .bom-muted { display: block; line-height: 1.45; }
.bom-material-merge-chip-list { display: flex; flex-wrap: wrap; gap: 6px; align-items: flex-start; min-height: 30px; }
.bom-material-merge-chip { max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bom-material-merge-empty { min-height: 30px; display: flex; align-items: center; color: var(--xui-color-muted-foreground); font-size: var(--xui-font-size-sm); }
.bom-material-merge-profile-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.bom-material-merge-field { min-width: 0; align-content: start; }
.bom-material-merge-field .xui-input { min-height: 64px; line-height: 1.5; resize: vertical; }
.bom-material-merge-field-wide { grid-column: 1 / -1; }
.bom-material-master-wide-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.bom-material-master-textarea { min-height: 72px; resize: vertical; }
.bom-material-master-head { align-items: flex-end; }
.bom-material-master-head-actions { align-items: center; flex-wrap: wrap; }
.bom-material-master-head-actions .xui-button { white-space: nowrap; }
.bom-material-master-search { flex-wrap: nowrap; }
.bom-material-master-search .xui-input { min-width: 280px; }
.bom-material-master-standard-toggle { flex: 0 0 auto; white-space: nowrap; }
.bom-material-master-standard-toggle span { white-space: nowrap; }
.bom-material-master-table-wrap { max-height: none; }
.bom-material-master-table { min-width: 1760px; table-layout: auto; }
.bom-material-master-table th, .bom-material-master-table td { white-space: nowrap; word-break: keep-all; }
.bom-material-master-pagination { border-top: 1px solid var(--xui-color-border); }
.bom-material-standard-cell { min-width: 136px; display: grid; align-content: start; gap: 4px; }
.bom-material-standard-cell .bom-code, .bom-material-standard-cell .bom-muted { min-width: 0; max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bom-technical-notice-workspace { gap: 12px; }
.bom-technical-notice-tabs { display: flex; align-items: center; gap: 8px; max-width: 100%; overflow-x: auto; padding: 2px 0 4px; scrollbar-width: thin; }
.bom-technical-notice-tab { min-height: 34px; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-card); color: var(--xui-color-muted-foreground); padding: 0 12px; display: inline-flex; align-items: center; gap: 8px; white-space: nowrap; font: inherit; font-weight: 700; cursor: pointer; }
.bom-technical-notice-tab.active { border-color: var(--xui-color-primary); background: var(--bom-color-primary-background); color: var(--xui-color-foreground); }
.bom-technical-notice-open-tab { padding: 0 6px 0 10px; }
.bom-technical-notice-tab-label { min-width: 0; max-width: 220px; overflow: hidden; text-overflow: ellipsis; border: 0; background: transparent; color: inherit; font: inherit; font-weight: 700; cursor: pointer; padding: 0; white-space: nowrap; }
.bom-technical-notice-tab-close { width: 22px; height: 22px; border: 0; border-radius: 999px; background: transparent; color: var(--xui-color-muted-foreground); display: inline-flex; align-items: center; justify-content: center; cursor: pointer; font: inherit; line-height: 1; }
.bom-technical-notice-tab-close:hover, .bom-technical-notice-tab-close:focus { background: var(--xui-color-muted); color: var(--xui-color-foreground); }
.bom-technical-notice-detail { gap: 16px; }
.bom-technical-notice-list-table-wrap { max-height: 640px; }
.bom-technical-notice-list-table { min-width: 1280px; }
.bom-technical-notice-section-tabs { max-width: 100%; }
.bom-technical-notice-row { cursor: pointer; }
.bom-technical-notice-row:hover td, .bom-technical-notice-row:focus td { background: var(--bom-color-primary-background); }
.bom-technical-notice-row:focus { outline: 2px solid var(--xui-color-primary); outline-offset: -2px; }
.bom-technical-notice-overview-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); }
.bom-technical-notice-requirements { margin-top: 12px; border: 1px solid var(--xui-color-border); border-radius: 8px; padding: 10px; background: var(--xui-color-card); }
.bom-technical-notice-requirements pre { margin: 6px 0 0; white-space: pre-wrap; font-family: inherit; }
.bom-technical-notice-stats { margin-top: 12px; }
.bom-technical-notice-table-wrap { max-height: 560px; }
.bom-technical-notice-table { min-width: 1640px; }
.bom-technical-notice-table th, .bom-technical-notice-table td { vertical-align: top; }
.bom-technical-notice-table th { white-space: nowrap; }
.bom-technical-notice-table th:nth-child(7), .bom-technical-notice-table td:nth-child(7),
.bom-technical-notice-table th:nth-child(8), .bom-technical-notice-table td:nth-child(8) { min-width: 96px; width: 96px; white-space: nowrap; }
.bom-technical-notice-table th:nth-child(10), .bom-technical-notice-table td:nth-child(10) { min-width: 286px; width: 286px; }
.bom-technical-notice-original-bom-wrap { max-height: 560px; }
.bom-technical-notice-original-bom-table { min-width: 1680px; }
.bom-technical-notice-original-bom-header { display: grid; grid-template-columns: auto auto minmax(0, 1fr); gap: 10px 14px; align-items: center; }
.bom-technical-notice-original-bom-title { min-width: 0; }
.bom-technical-notice-original-bom-actions { justify-self: start; }
.bom-technical-notice-info-button { font-weight: 700; }
.bom-technical-notice-original-bom-info-panel { display: grid; gap: 12px; padding: 12px 14px; border-bottom: 1px solid var(--xui-color-border); background: var(--xui-color-card); }
.bom-technical-notice-original-bom-info-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.bom-technical-notice-inline-input { min-width: 128px; margin-bottom: 4px; }
.bom-technical-notice-inline-input.bom-code-input { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; }
.bom-technical-notice-candidate-select { min-width: 180px; margin-top: 4px; }
.bom-technical-notice-filter-tabs { flex: 0 0 auto; max-width: 100%; justify-self: end; }
.bom-technical-notice-filter-tab { min-width: 60px; justify-content: center; }
.bom-technical-notice-line-tools { margin-left: auto; display: flex; align-items: center; justify-content: flex-end; gap: 8px; min-width: 0; }
.bom-technical-notice-match-toolbar { display: flex; align-items: center; gap: 8px; }
.bom-technical-notice-match-select { flex: 1 1 180px; min-width: 150px; max-width: 260px; }
.bom-technical-notice-match-input { flex: 0 1 112px; min-width: 92px; max-width: 132px; }
.bom-technical-notice-match-toolbar .xui-button { flex: 0 0 auto; }
.bom-technical-notice-line-search { flex: 0 1 320px; min-width: 220px; max-width: 360px; }
.bom-technical-notice-evidence { max-width: 100%; max-height: none; overflow: visible; white-space: pre-wrap; color: var(--xui-color-muted-foreground); line-height: 1.55; overflow-wrap: anywhere; }
.bom-col-operation-type { min-width: 148px; width: 148px; }
.bom-col-change-lines { min-width: 720px; width: 720px; }
.bom-technical-notice-bom-row-has-change > td { background: color-mix(in srgb, var(--bom-color-primary-background) 52%, transparent); }
.bom-technical-notice-operation-cell { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.bom-technical-notice-operation-list { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.bom-technical-notice-expand-button { min-height: 28px; padding: 0 8px; font-size: var(--xui-font-size-xs); }
.bom-technical-notice-expanded-row > td { padding: 0; background: color-mix(in srgb, var(--xui-color-muted) 42%, transparent); }
.bom-technical-notice-expanded-content { display: grid; gap: 10px; padding: 12px 14px 14px; border-top: 1px solid var(--xui-color-border); }
.bom-technical-notice-expanded-content .bom-technical-notice-inline-card { width: min(100%, 1280px); }
.bom-technical-notice-line-stack { display: grid; gap: 10px; min-width: 0; }
.bom-technical-notice-inline-card { border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-card); padding: 12px; display: grid; gap: 10px; min-width: 0; }
.bom-technical-notice-inline-card-head { display: grid; gap: 6px; }
.bom-technical-notice-inline-card-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.bom-technical-notice-inline-context { line-height: 1.5; }
.bom-technical-notice-inline-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px; align-items: start; min-width: 0; }
.bom-technical-notice-inline-footer { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; align-items: end; min-width: 0; border-top: 1px solid var(--xui-color-border); padding-top: 10px; }
.bom-technical-notice-inline-field { min-width: 0; }
.bom-technical-notice-inline-field .bom-field-label { margin-bottom: 4px; font-size: 12px; }
.bom-technical-notice-inline-field .xui-input { width: 100%; min-width: 0; margin-bottom: 0; }
.bom-technical-notice-inline-input-row { display: grid; grid-template-columns: minmax(128px, 0.48fr) minmax(160px, 1fr); gap: 8px; min-width: 0; }
.bom-technical-notice-inline-material-field { display: grid; gap: 6px; }
.bom-technical-notice-inline-field-wide { min-width: 0; }
.bom-technical-notice-inline-field-compact { max-width: 280px; }
.bom-technical-notice-inline-quantity-row { grid-template-columns: minmax(112px, 1fr) minmax(72px, 0.58fr); }
.bom-technical-notice-inline-actions { justify-content: flex-end; align-self: end; }
.bom-technical-notice-standalone-row > td { background: color-mix(in srgb, var(--xui-color-muted) 36%, transparent); }
.bom-technical-notice-standalone-cell { vertical-align: top; }
.bom-technical-notice-standalone-title { font-weight: 700; margin-bottom: 4px; }
.bom-operation { display: inline-flex; align-items: center; border: 1px solid var(--xui-color-border); border-radius: 999px; padding: 2px 8px; white-space: nowrap; font-size: 12px; font-weight: 700; }
.bom-operation-replace { color: var(--xui-color-primary); background: var(--bom-color-primary-background); }
.bom-operation-add { color: var(--xui-color-success); background: var(--bom-color-success-background); }
.bom-operation-delete { color: var(--xui-color-destructive); background: var(--bom-color-destructive-background); }
.bom-chip-warning { color: var(--bom-color-warning); border-color: color-mix(in srgb, var(--bom-color-warning) 45%, var(--xui-color-border)); background: var(--bom-color-warning-background); }
.bom-chip-danger { color: var(--xui-color-destructive); border-color: color-mix(in srgb, var(--xui-color-destructive) 45%, var(--xui-color-border)); background: var(--bom-color-destructive-background); }
.bom-row-rejected { opacity: 0.72; }
.bom-profile-preview-pre { max-height: 320px; overflow: auto; white-space: pre-wrap; word-break: break-word; margin: 0; padding: 12px 14px; background: var(--xui-color-muted); color: var(--xui-color-foreground); font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; line-height: 1.55; }
.bom-profile-text-field-body .bom-profile-preview-pre { margin: -12px -14px; }
.bom-profile-text-pre { white-space: pre-wrap; }
.bom-contract-query { padding: 0; }
.bom-contract-toolbar { display: grid; grid-template-columns: minmax(260px, 1fr) minmax(120px, 0.25fr) auto auto; gap: 10px; align-items: end; padding: 0; }
.bom-contract-search { min-height: 36px; }
.bom-page-size { display: grid; gap: 6px; color: var(--xui-color-muted-foreground); font-size: var(--xui-font-size-sm); font-weight: 700; }
.bom-contract-table-wrap, .bom-contract-product-table-wrap { max-width: 100%; overflow-x: auto; }
.bom-contract-table { min-width: 1380px; }
.bom-contract-table th, .bom-contract-table td, .bom-contract-table .bom-chip { white-space: nowrap; }
.bom-contract-table tbody tr { cursor: pointer; }
.bom-contract-table tbody tr:hover td, .bom-selected-row td { background: var(--bom-color-primary-background); }
.bom-pagination { display: flex; align-items: center; justify-content: flex-end; gap: 10px; padding: 14px 18px; border-top: 1px solid var(--xui-color-border); }
.bom-contract-fields { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.bom-contract-product-table-wrap { max-height: 520px; overflow: auto; }
.bom-contract-product-table { min-width: 1360px; }
.bom-contract-product-table thead th { position: sticky; top: 0; z-index: 2; }
.bom-contract-product-table td { vertical-align: top; }
.bom-product-row-clickable { cursor: pointer; }
.bom-product-row-clickable:hover td, .bom-product-row-clickable:focus td { background: var(--bom-color-primary-background); }
.bom-product-row-clickable:focus { outline: 2px solid var(--xui-color-primary); outline-offset: -2px; }
.bom-product-count-cell .bom-chip { justify-content: center; min-width: 38px; }
.bom-detail-drawer.bom-product-technical-drawer { width: min(1260px, 96vw); }
.bom-product-technical-title { display: grid; gap: 6px; min-width: 0; }
.bom-product-technical-title .bom-card-title { padding: 0; border: 0; font-size: 18px; }
.bom-detail-body.bom-product-technical-drawer-body { min-height: 0; flex: 1 1 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; gap: 12px; padding-right: 4px; padding-bottom: 18px; }
.bom-product-technical-section .bom-card-title { padding: 12px 14px; }
.bom-product-technical-fields { grid-template-columns: repeat(4, minmax(0, 1fr)); padding: 12px 14px 14px; gap: 12px 18px; }
.bom-product-technical-fields .bom-field { min-width: 0; }
.bom-product-technical-fields .bom-field-label { margin-bottom: 4px; }
.bom-product-technical-fields .bom-field-value { font-size: var(--xui-font-size-sm); overflow-wrap: anywhere; }
.bom-product-technical-remark { padding: 0 14px 14px; }
.bom-product-technical-remark .bom-field-value { font-size: var(--xui-font-size-sm); line-height: 1.6; }
.bom-product-technical-details { display: grid; gap: 12px; overflow: visible; }
.bom-product-technical-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.bom-product-technical-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; margin-top: 8px; }
.bom-reparse-dialog { width: min(720px, 94vw); }
.bom-reparse-dialog-body { display: grid; gap: 14px; min-height: 0; overflow: auto; padding-right: 4px; }
.bom-reparse-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 0; gap: 14px 18px; }
.bom-reparse-select-field { display: grid; gap: 8px; font-weight: 800; color: var(--xui-color-foreground); }
.bom-checkbox-row { display: flex; align-items: center; gap: 8px; color: var(--xui-color-foreground); font-weight: 700; }
.bom-checkbox-row input { width: 16px; height: 16px; }
.bom-dialog-actions { display: flex; justify-content: flex-end; gap: 10px; padding-top: 4px; }
.bom-product-subtable { border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); overflow-x: auto; background: var(--xui-color-card); }
.bom-product-subtable-title { padding: 12px 14px; border-bottom: 1px solid var(--xui-color-border); font-weight: 800; }
.bom-product-subtable .bom-table { width: 100%; table-layout: fixed; }
.bom-product-subtable th, .bom-product-subtable td { padding: 10px 14px; line-height: 1.5; vertical-align: top; white-space: normal; }
.bom-technical-subtable { min-width: 1080px; }
.bom-technical-subtable th:nth-child(1), .bom-technical-subtable td:nth-child(1) { width: 16%; }
.bom-technical-subtable th:nth-child(2), .bom-technical-subtable td:nth-child(2) { width: 16%; }
.bom-technical-subtable th:nth-child(3), .bom-technical-subtable td:nth-child(3) { width: 20%; }
.bom-technical-subtable th:nth-child(4), .bom-technical-subtable td:nth-child(4) { width: 12%; }
.bom-technical-subtable th:nth-child(5), .bom-technical-subtable td:nth-child(5) { width: 36%; }
.bom-difference-subtable { min-width: 1320px; }
.bom-difference-subtable th:nth-child(1), .bom-difference-subtable td:nth-child(1) { width: 14%; }
.bom-difference-subtable th:nth-child(2), .bom-difference-subtable td:nth-child(2) { width: 12%; }
.bom-difference-subtable th:nth-child(3), .bom-difference-subtable td:nth-child(3) { width: 14%; }
.bom-difference-subtable th:nth-child(4), .bom-difference-subtable td:nth-child(4) { width: 14%; }
.bom-difference-subtable th:nth-child(5), .bom-difference-subtable td:nth-child(5) { width: 28%; }
.bom-difference-subtable th:nth-child(6), .bom-difference-subtable td:nth-child(6) { width: 8%; }
.bom-difference-subtable th:nth-child(7), .bom-difference-subtable td:nth-child(7) { width: 10%; }
.bom-contract-source-docs, .bom-contract-subtable { padding: 0 18px 16px; }
.bom-subsection-title { display: flex; align-items: center; gap: 8px; padding: 14px 0 10px; color: var(--xui-color-foreground); font-weight: 800; }
.bom-technical-table-wrap, .bom-difference-table-wrap { max-width: 100%; overflow-x: auto; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); }
.bom-technical-table { min-width: 1120px; }
.bom-difference-table { min-width: 1280px; }
.bom-technical-table td, .bom-difference-table td { vertical-align: top; }
.bom-inline-actions { display: flex; flex-wrap: wrap; gap: 6px; min-width: 240px; }
.bom-cell-clip { display: inline-block; max-width: 220px; overflow: hidden; text-overflow: ellipsis; vertical-align: middle; white-space: nowrap; }
.bom-cell-wrap { display: inline-block; max-width: 100%; overflow-wrap: anywhere; }
.bom-cell-details { max-width: 100%; }
.bom-cell-details summary { cursor: pointer; color: var(--xui-color-foreground); overflow-wrap: anywhere; }
.bom-cell-details summary:hover { color: var(--xui-color-primary); }
.bom-cell-details-full { margin-top: 8px; padding: 10px 12px; border-radius: var(--xui-radius-sm); background: var(--xui-color-muted); color: var(--xui-color-foreground); line-height: 1.6; overflow-wrap: anywhere; }
.bom-agreement-source-cell { display: grid; gap: 8px; }
.bom-source-location-list { display: flex; flex-wrap: wrap; gap: 6px; align-items: flex-start; }
.bom-source-location { display: inline-flex; max-width: 100%; align-items: center; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-muted); color: var(--xui-color-foreground); padding: 3px 7px; font-size: 12px; font-weight: 700; line-height: 1.35; overflow-wrap: anywhere; text-align: left; }
.bom-source-location-button { cursor: pointer; color: var(--xui-color-primary); background: var(--xui-color-card); }
.bom-source-location-button:hover { border-color: var(--xui-color-primary); background: var(--xui-color-primary-background, var(--xui-color-muted)); }
.bom-long-cell { min-width: 0; }
.bom-contract-json { margin: 14px 18px 18px; }
.bom-contract-json summary { cursor: pointer; color: var(--xui-color-primary); font-weight: 700; }
.bom-contract-json pre { max-height: 280px; overflow: auto; white-space: pre-wrap; margin: 10px 0 0; padding: 12px; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-muted); color: var(--xui-color-muted-foreground); font-size: 12px; }
.bom-empty-plain { border-top: 1px solid var(--xui-color-border); border-radius: 0; }
.bom-material-table { width: max-content; min-width: 100%; table-layout: auto; }
.bom-material-table th, .bom-material-table td { white-space: nowrap; }
.bom-material-table tbody tr:hover td { background: color-mix(in srgb, var(--xui-color-primary) 7%, var(--xui-color-card)); }
.bom-material-table .bom-cell-clip { display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; vertical-align: middle; white-space: nowrap; }
.bom-material-table .bom-row-number-cell { min-width: 68px; max-width: 68px; text-align: center; color: var(--xui-color-muted-foreground); }
.bom-material-table .bom-col-tree-difference { min-width: 220px; max-width: 300px; }
.bom-material-table .bom-col-level { min-width: 92px; max-width: 92px; }
.bom-material-table .bom-col-item-number { min-width: 180px; max-width: 260px; }
.bom-material-table .bom-col-name { min-width: 180px; max-width: 260px; }
.bom-material-table .bom-col-description { min-width: 260px; max-width: 440px; }
.bom-material-table .bom-col-quantity { min-width: 92px; max-width: 120px; }
.bom-material-table .bom-col-unit { min-width: 72px; max-width: 92px; }
.bom-material-table .bom-col-version { min-width: 160px; max-width: 260px; }
.bom-material-table .bom-col-reference { min-width: 220px; max-width: 380px; }
.bom-material-table .bom-col-material-type { min-width: 180px; max-width: 300px; }
.bom-material-table .bom-col-status { min-width: 120px; max-width: 180px; }
.bom-material-table .bom-col-detail { min-width: 92px; max-width: 120px; }
.bom-row-detail summary { cursor: pointer; color: var(--xui-color-primary); font-weight: 700; }
.bom-row-detail pre { max-width: 360px; max-height: 240px; overflow: auto; white-space: pre-wrap; margin: 8px 0 0; font-size: 12px; color: var(--xui-color-muted-foreground); }
.bom-empty-inline { padding: 16px 18px; color: var(--xui-color-muted-foreground); }
.bom-match-workbench { overflow: visible; }
.bom-match-form { display: grid; grid-template-columns: minmax(260px, 1.5fr) minmax(150px, 0.75fr) minmax(130px, 0.65fr) minmax(180px, 1fr) minmax(84px, 0.4fr) auto; gap: 12px; align-items: end; }
.bom-match-form-compact { grid-template-columns: minmax(260px, 1.6fr) minmax(150px, 0.8fr) minmax(84px, 0.35fr) auto; }
.bom-field-control { display: grid; gap: 7px; color: var(--xui-color-muted-foreground); font-size: var(--xui-font-size-sm); font-weight: 700; }
.bom-field-control .xui-input { width: 100%; min-height: 36px; }
.bom-field-wide { padding: 14px 18px 0; }
.bom-field-small { max-width: 120px; }
.bom-json-input { min-height: 130px; resize: vertical; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; line-height: 1.5; }
.bom-match-actions { justify-content: flex-start; flex-wrap: wrap; }
.bom-match-card-title { flex-wrap: wrap; }
.bom-match-filterbar { margin-left: auto; display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.bom-match-filter-select { width: auto; min-width: 148px; min-height: 34px; font-weight: 700; color: var(--xui-color-foreground); background: var(--xui-color-card); }
.bom-match-table-wrap { max-width: 100%; overflow-x: auto; }
.bom-match-table { min-width: 1480px; }
.bom-match-table th { white-space: nowrap; word-break: keep-all; }
.bom-match-table th:first-child { min-width: 84px; }
.bom-match-table td { vertical-align: top; }
.bom-match-table .bom-col-agent-review { min-width: 220px; max-width: 280px; }
.bom-match-product, .bom-match-bom, .bom-diff-summary, .bom-candidate-list { display: grid; gap: 4px; max-width: 280px; }
.bom-diff-stack { display: grid; gap: 8px; max-width: 320px; }
.bom-diff-summary { color: var(--xui-color-muted-foreground); line-height: 1.55; }
.bom-candidate-list { min-width: 180px; }
.bom-candidate-button { display: grid; grid-template-columns: 1fr auto; gap: 8px; align-items: center; width: 100%; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-card); color: var(--xui-color-foreground); cursor: pointer; padding: 6px 8px; text-align: left; }
.bom-candidate-button:hover { border-color: var(--xui-color-primary); background: color-mix(in srgb, var(--xui-color-primary) 7%, var(--xui-color-card)); }
.bom-candidate-button.muted { opacity: 0.72; }
.bom-candidate-score { display: inline-flex; align-items: center; justify-content: flex-end; gap: 4px; white-space: nowrap; }
.bom-agent-review-compact { display: grid; gap: 6px; max-width: 260px; align-content: start; }
.bom-agent-review-compact-head { display: flex; flex-wrap: wrap; gap: 6px 10px; align-items: center; }
.bom-agent-review-pick { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bom-agent-review-preview { color: var(--xui-color-muted-foreground); line-height: 1.45; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; white-space: normal; }
.bom-agent-review-view { justify-self: start; }
.bom-status-stack { display: grid; gap: 6px; justify-items: start; }
.bom-ai-review { color: var(--xui-color-primary); border-color: color-mix(in srgb, var(--xui-color-primary) 32%, transparent); background: var(--bom-color-primary-background); }
.bom-ai-review:hover:not(:disabled) { color: var(--xui-color-primary-foreground); background: var(--xui-color-primary); border-color: var(--xui-color-primary); }
.bom-detail-overlay { position: fixed; inset: 0; z-index: 9999; pointer-events: none; height: 100dvh; max-height: 100dvh; overflow: hidden; }
.bom-detail-backdrop { position: absolute; inset: 0; background: rgba(15, 23, 42, 0.28); pointer-events: auto; }
.bom-detail-drawer { position: absolute; top: 0; right: 0; bottom: 0; width: min(1180px, 96vw); height: 100%; max-height: 100%; box-sizing: border-box; overflow: hidden; pointer-events: auto; background: var(--xui-color-background); border-left: 1px solid var(--xui-color-border); box-shadow: -16px 0 40px rgba(15, 23, 42, 0.18); padding: 16px; display: flex; flex-direction: column; gap: 14px; }
.bom-detail-drawer-header { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.bom-detail-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex: 0 0 auto; padding: 4px 0 12px; background: var(--xui-color-background); border-bottom: 1px solid var(--xui-color-border); }
.bom-detail-head-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
.bom-detail-body { min-height: 0; overflow: hidden; display: flex; flex: 1 1 auto; flex-direction: column; gap: 14px; padding-right: 2px; }
.bom-technical-notice-match-body { overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; padding-right: 4px; }
.bom-agent-review-drawer { width: min(1120px, 96vw); padding: 14px 18px; height: 100%; max-height: 100%; }
.bom-agent-review-drawer .bom-detail-head { align-items: center; padding: 4px 0 10px; }
.bom-agent-review-title { display: grid; gap: 6px; min-width: 0; }
.bom-agent-review-title .bom-card-title { padding: 0; border: 0; font-size: 18px; }
.bom-agent-review-body { min-height: 0; flex: 1 1 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; -webkit-overflow-scrolling: touch; gap: 12px; padding-right: 4px; }
.bom-agent-review-conclusion { flex: 0 0 auto; display: grid; gap: 0; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-card); color: var(--xui-color-card-foreground); overflow: visible; }
.bom-agent-review-conclusion-title { padding: 12px 14px; border-bottom: 1px solid var(--xui-color-border); font-weight: 800; }
.bom-agent-review-conclusion-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px 14px; padding: 12px 14px; }
.bom-agent-review-conclusion-item { min-width: 0; display: grid; gap: 4px; }
.bom-agent-review-conclusion-label { color: var(--xui-color-muted-foreground); font-size: var(--xui-font-size-sm); }
.bom-agent-review-conclusion-value { color: var(--xui-color-card-foreground); font-size: var(--xui-font-size-sm); font-weight: 800; overflow-wrap: anywhere; }
.bom-agent-review-conclusion-summary { padding: 0 14px 14px; line-height: 1.6; color: var(--xui-color-foreground); }
.bom-agent-review-section .bom-card-title { padding: 12px 14px; }
.bom-agent-review-meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px 14px; padding: 12px 14px; }
.bom-agent-review-meta .bom-field { min-width: 0; }
.bom-agent-review-meta .bom-field-label { margin-bottom: 4px; }
.bom-agent-review-meta .bom-field-value { font-size: var(--xui-font-size-sm); overflow-wrap: anywhere; }
.bom-agent-review-long-text { padding: 0 14px 14px; line-height: 1.6; color: var(--xui-color-foreground); }
.bom-agent-review-section { overflow: visible; }
.bom-agent-review-table-wrap { max-width: 100%; max-height: none; overflow-x: auto; overflow-y: visible; }
.bom-agent-review-table { min-width: 980px; table-layout: fixed; border-collapse: separate; border-spacing: 0; }
.bom-agent-review-table tr { height: auto !important; }
.bom-agent-review-table th, .bom-agent-review-table td { height: auto !important; max-height: none !important; overflow: visible !important; padding: 10px 12px; line-height: 1.45; vertical-align: top; white-space: normal; }
.bom-agent-review-table th { white-space: nowrap; }
.bom-agent-review-table th:nth-child(1), .bom-agent-review-table td:nth-child(1) { width: 16%; }
.bom-agent-review-table th:nth-child(2), .bom-agent-review-table td:nth-child(2) { width: 25%; }
.bom-agent-review-table th:nth-child(3), .bom-agent-review-table td:nth-child(3) { width: 18%; }
.bom-agent-review-table th:nth-child(4), .bom-agent-review-table td:nth-child(4) { width: 18%; }
.bom-agent-review-table th:nth-child(5), .bom-agent-review-table td:nth-child(5) { width: 23%; }
.bom-agent-review-reason-table { min-width: 1120px; }
.bom-agent-review-reason-table th:nth-child(1), .bom-agent-review-reason-table td:nth-child(1) { width: 18%; }
.bom-agent-review-reason-table th:nth-child(2), .bom-agent-review-reason-table td:nth-child(2) { width: 11%; }
.bom-agent-review-reason-table th:nth-child(3), .bom-agent-review-reason-table td:nth-child(3) { width: 13%; }
.bom-agent-review-reason-table th:nth-child(4), .bom-agent-review-reason-table td:nth-child(4) { width: 10%; }
.bom-agent-review-reason-table th:nth-child(5), .bom-agent-review-reason-table td:nth-child(5) { width: 31%; }
.bom-agent-review-reason-table th:nth-child(6), .bom-agent-review-reason-table td:nth-child(6) { width: 17%; }
.bom-agent-review-token-list { display: flex; flex-wrap: wrap; gap: 6px; align-items: flex-start; }
.bom-agent-review-token { display: inline-flex; align-items: center; min-height: 22px; border-radius: 4px; padding: 2px 7px; font-size: 12px; font-weight: 700; line-height: 1.35; }
.bom-agent-review-token.good { color: var(--xui-color-success); background: var(--bom-color-success-background); border: 1px solid color-mix(in srgb, var(--xui-color-success) 28%, transparent); }
.bom-agent-review-token.risk { color: var(--xui-color-destructive); background: var(--bom-color-destructive-background); border: 1px solid color-mix(in srgb, var(--xui-color-destructive) 28%, transparent); }
.bom-agent-review-question-list { margin: 0; padding: 10px 18px 14px 38px; line-height: 1.6; }
.bom-agent-review-question-list li + li { margin-top: 6px; }
.bom-detail-tabs { display: inline-flex; flex: 0 0 auto; align-items: center; gap: 4px; padding: 4px; border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); background: var(--xui-color-muted); overflow-x: auto; }
.bom-detail-tab { height: 34px; border: 0; border-radius: 4px; padding: 0 12px; display: inline-flex; align-items: center; gap: 6px; background: transparent; color: var(--xui-color-muted-foreground); cursor: pointer; font-weight: 700; white-space: nowrap; }
.bom-detail-tab.active { background: var(--xui-color-card); color: var(--xui-color-foreground); box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08); }
.bom-detail-tab-count { min-width: 20px; height: 20px; display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; padding: 0 6px; background: var(--bom-color-primary-background); color: var(--xui-color-primary); font-size: 12px; }
.bom-detail-panel { min-height: 0; flex: 1 1 auto; display: flex; flex-direction: column; }
.bom-detail-overview { min-height: 0; overflow: auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; align-content: start; }
.bom-detail-fill-card { min-height: 0; flex: 1 1 auto; display: flex; flex-direction: column; }
.bom-detail-fill-card > .bom-card-title { flex: 0 0 auto; }
.bom-score-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 16px; padding: 0 18px 18px; }
.bom-trace-layout { min-height: 0; overflow: auto; display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; align-content: start; padding-bottom: 4px; }
.bom-trace-layout .bom-card { overflow: visible; }
.bom-trace-layout .bom-detail-fill-card { min-height: auto; flex: 0 0 auto; }
.bom-trace-layout .bom-detail-table-wrap { min-height: auto; max-height: 360px; flex: 0 0 auto; }
.bom-trace-grid { grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); align-items: start; }
.bom-trace-query-grid { grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
.bom-trace-layout .bom-field { min-width: 0; }
.bom-trace-layout .bom-field-value { min-width: 0; overflow-wrap: anywhere; word-break: break-word; line-height: 1.45; }
.bom-trace-layout .bom-cell-wrap,
.bom-trace-layout .bom-cell-details,
.bom-trace-layout .bom-cell-details summary,
.bom-trace-layout .bom-cell-details-full { max-width: 100%; white-space: normal; overflow-wrap: anywhere; word-break: break-word; }
.bom-detail-diff-table { min-width: 1080px; }
.bom-detail-table-wrap { min-height: 0; flex: 1 1 auto; max-height: none; overflow: auto; }
.bom-detail-tree-wrap { max-height: none; }
.bom-detail-table-wrap .bom-table thead th { position: sticky; top: 0; z-index: 1; }
.bom-material-diff-row.destructive td { background: var(--bom-color-destructive-background); }
.bom-material-diff-row.warning td { background: var(--bom-color-warning-background); }
.bom-material-diff-row.matched td { background: var(--bom-color-success-background); }
.bom-material-diff-row.destructive td:first-child { box-shadow: inset 4px 0 var(--xui-color-destructive); }
.bom-material-diff-row.warning td:first-child { box-shadow: inset 4px 0 var(--bom-color-warning); }
.bom-material-diff-row.matched td:first-child { box-shadow: inset 4px 0 var(--xui-color-success); }
.bom-tree-diff-cell { display: grid; gap: 6px; min-width: 220px; }
.bom-tree-diff-cell-line { display: flex; align-items: center; gap: 8px; min-width: 0; }
.bom-tree-diff-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bom-tree-diff-markers { display: grid; gap: 6px; margin-bottom: 8px; min-width: 260px; }
.bom-tree-diff-marker { display: flex; align-items: center; gap: 8px; }
.bom-evidence-list { min-height: 0; flex: 1 1 auto; overflow: auto; display: grid; align-content: start; gap: 10px; padding: 14px 18px 18px; }
.bom-evidence-item { border: 1px solid var(--xui-color-border); border-radius: var(--xui-radius-sm); padding: 10px 12px; background: var(--xui-color-card); }
.bom-evidence-head { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 6px; }
.bom-evidence-text { color: var(--xui-color-foreground); line-height: 1.6; overflow-wrap: anywhere; }
@media (max-width: 900px) {
.bom-page-head { align-items: stretch; flex-direction: column; }
.bom-head-actions { justify-content: flex-start; }
.bom-process-header { grid-template-columns: 1fr; align-items: stretch; }
.bom-process-controls { justify-content: flex-start; }
.bom-process-contract-select { min-width: min(100%, 280px); width: 100%; }
.bom-process-metric-chip { max-width: min(100%, 260px); }
.bom-process-cards { grid-template-columns: 1fr; }
.bom-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 20px; }
.bom-match-form, .bom-match-form-compact { grid-template-columns: 1fr 1fr; }
.bom-profile-manual-grid { grid-template-columns: 1fr; }
 .bom-material-master-grid, .bom-material-master-wide-grid { grid-template-columns: 1fr; }
 .bom-material-merge-layout, .bom-material-merge-profile-fields { grid-template-columns: 1fr; }
 .bom-material-merge-candidate-actions { left: auto; right: 10px; justify-items: end; }
 .bom-material-standard-search, .bom-material-standard-result { grid-template-columns: 1fr; }
 .bom-material-standard-search { display: grid; }
 .bom-material-master-search { flex-wrap: wrap; }
 .bom-material-master-search .xui-input { min-width: min(100%, 240px); }
 .bom-technical-notice-overview-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
 .bom-technical-notice-original-bom-header { grid-template-columns: minmax(0, 1fr); align-items: stretch; }
 .bom-technical-notice-original-bom-actions { justify-self: start; }
 .bom-technical-notice-filter-tabs { justify-self: start; }
 .bom-technical-notice-inline-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
 .bom-contract-toolbar { grid-template-columns: 1fr; }
 .bom-contract-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
 .bom-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
 .bom-import-item { grid-template-columns: 1fr; }
 .bom-import-row { grid-template-columns: 1fr; }
.bom-import-actions { justify-content: flex-start; flex-wrap: wrap; }
.bom-score-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.bom-formula-panels { grid-template-columns: 1fr; }
.bom-agent-review-conclusion-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
 .bom-agent-review-meta { grid-template-columns: repeat(2, minmax(0, 1fr)); }
 .bom-detail-overview { grid-template-columns: 1fr; }
 .bom-detail-drawer { width: 100vw; }
}
@media (max-width: 760px) {
 .bom-technical-notice-inline-grid { grid-template-columns: minmax(0, 1fr); }
}
`
  document.head.appendChild(style)
}
