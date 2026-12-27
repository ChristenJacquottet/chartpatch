import type { CompleteChartToolResult } from "@chartpatch/agent";
import {
  type AreaSpec,
  type BarSpec,
  type ChartDataset,
  type ChartInsights,
  type ChartRow,
  type ChartSpec,
  type ComboSpec,
  type DonutSpec,
  type Field,
  type FunnelSpec,
  formatInstant,
  formatValue,
  type HeatmapSpec,
  isTemporal,
  type KpiSpec,
  LIMITS,
  type LineSpec,
  type Palette,
  type ScatterSpec,
  summarizeInsights,
  temporalKey,
  toPlotNumber,
  type UiInsight,
  type WaterfallSpec,
} from "@chartpatch/core";

export const MCP_APP_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'" as const;

export const MCP_APP_PROTOCOL_VERSION = "2026-01-26" as const;

/**
 * Static, CSP-safe inline script embedded in both the preloadable MCP Apps shell and
 * per-result chart views. Implements the MCP Apps JSON-RPC postMessage handshake
 * (`ui/initialize` -> `ui/notifications/initialized`), theme sync
 * (`ui/notifications/host-context-changed`), live host `resources/read` fetching for
 * `ui/notifications/tool-result` with strict DOMParser allowlist mounting (zero `eval`,
 * zero unsafe HTML injection, zero script execution), and the Chart / Table view toggle.
 */
const MCP_APP_SCRIPT = `(function(){
var PROTOCOL="2026-01-26";
var INIT_ID="cp-ui-init-1";
var SVG_NS="http://www.w3.org/2000/svg";
var initialized=false;
var readSeq=0;
var pendingReadId=null;
var pendingReadUri=null;
var HTML_TAGS={figure:1,header:1,div:1,h1:1,p:1,span:1,strong:1,ul:1,li:1,section:1,button:1,table:1,caption:1,thead:1,tbody:1,tr:1,th:1,td:1,footer:1};
var SVG_TAGS={svg:1,rect:1,line:1,polyline:1,path:1,circle:1,text:1,title:1,g:1};
var SAFE_ATTRS={class:1,id:1,role:1,hidden:1,tabindex:1,type:1,scope:1,colspan:1,"aria-label":1,"aria-labelledby":1,"aria-pressed":1,"aria-hidden":1,"data-view-btn":1,"data-view-panel":1,"data-severity":1,"data-axis":1,viewbox:1,x:1,y:1,x1:1,y1:1,x2:1,y2:1,width:1,height:1,rx:1,ry:1,r:1,cx:1,cy:1,d:1,points:1,fill:1,"fill-opacity":1,stroke:1,"stroke-width":1,"stroke-dasharray":1,"text-anchor":1};
var SWATCH_STYLE_RE=/^background:var\\(--cp-(?:[1-9]|1[0-2])\\)$/;
function setHidden(el,hide){
if(!el)return;
el.hidden=hide;
if(hide){if(typeof el.setAttribute==="function"){el.setAttribute("hidden","");}}
else if(typeof el.removeAttribute==="function"){el.removeAttribute("hidden");}
}
function bindViewToggles(root){
if(!root||typeof root.querySelectorAll!=="function")return;
var btns=root.querySelectorAll("[data-view-btn]");
var panels=root.querySelectorAll("[data-view-panel]");
function setView(v){
for(var i=0;i<btns.length;i++){btns[i].setAttribute("aria-pressed",btns[i].getAttribute("data-view-btn")===v?"true":"false");}
for(var j=0;j<panels.length;j++){setHidden(panels[j],panels[j].getAttribute("data-view-panel")!==v);}
}
for(var k=0;k<btns.length;k++){(function(btn){btn.addEventListener("click",function(){setView(btn.getAttribute("data-view-btn"));});})(btns[k]);}
}
bindViewToggles(document);
function applyHostContext(ctx){
if(!ctx||typeof ctx!=="object"||Array.isArray(ctx))return;
if(ctx.theme==="dark"||ctx.theme==="light"){document.documentElement.setAttribute("data-theme",ctx.theme);}
}
function extractPayload(params){
if(!params||typeof params!=="object"||Array.isArray(params))return null;
if(params.structuredContent&&typeof params.structuredContent==="object"&&!Array.isArray(params.structuredContent)){return params.structuredContent;}
if(Array.isArray(params.content)){
for(var i=0;i<params.content.length;i++){
var item=params.content[i];
if(item&&typeof item==="object"&&item.type==="text"&&typeof item.text==="string"){
try{var parsed=JSON.parse(item.text);if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))return parsed;}catch(_e){}
}
}
}
return null;
}
function isValidChartUri(uri){
if(typeof uri!=="string")return false;
if(uri.indexOf("ui://chartpatch/chart/")!==0)return false;
var rest=uri.slice(22);
if(!rest)return false;
return rest.indexOf("{")===-1&&rest.indexOf("}")===-1&&rest.indexOf("/")===-1&&rest.indexOf("?")===-1&&rest.indexOf("#")===-1&&!/\\s/.test(rest);
}
function extractResultUri(params,payload){
if(payload&&isValidChartUri(payload.uiResourceUri))return payload.uiResourceUri;
if(params&&typeof params==="object"&&params._meta&&typeof params._meta==="object"&&params._meta.ui&&typeof params._meta.ui==="object"&&isValidChartUri(params._meta.ui.resourceUri)){return params._meta.ui.resourceUri;}
return null;
}
function clearNode(el){while(el&&el.firstChild){el.removeChild(el.firstChild);}}
function clearMounted(){
var mounted=document.querySelector("[data-cp-mounted]");
var shell=document.querySelector("[data-cp-shell]");
if(mounted){clearNode(mounted);setHidden(mounted,true);}
if(shell){setHidden(shell,false);}
}
function showMountError(code){
clearMounted();
var shell=document.querySelector("[data-cp-shell]");
if(!shell)return;
var statusEl=shell.querySelector("[data-cp-status]");
var metaEl=shell.querySelector("[data-cp-meta]");
if(statusEl){statusEl.textContent="Unable to load authorized chart view.";}
if(metaEl){
var errLi=document.createElement("li");
errLi.className="cp-pill";
errLi.setAttribute("data-severity","caution");
errLi.textContent=typeof code==="number"?"Resource unavailable ("+String(code)+")":"Resource unavailable";
metaEl.appendChild(errLi);
}
}
function sanitizeNode(node){
if(!node)return null;
if(node.nodeType===3){
return typeof document.createTextNode==="function"?document.createTextNode(node.nodeValue||""):null;
}
if(node.nodeType!==1)return null;
var tag=String(node.tagName||node.nodeName||"").toLowerCase();
var isSvg=SVG_TAGS[tag]===1;
var isHtml=HTML_TAGS[tag]===1;
if(!isSvg&&!isHtml)return null;
var el=isSvg?document.createElementNS(SVG_NS,tag):document.createElement(tag);
var attrs=node.attributes;
if(attrs&&typeof attrs.length==="number"){
for(var i=0;i<attrs.length;i++){
var a=attrs[i];
if(!a||typeof a.name!=="string")continue;
var lower=a.name.toLowerCase();
if(lower.indexOf("on")===0)continue;
var val=typeof a.value==="string"?a.value:String(a.value||"");
if(lower==="style"){
if(tag==="span"&&SWATCH_STYLE_RE.test(val.trim())){el.setAttribute("style",val.trim());}
continue;
}
if(SAFE_ATTRS[lower]!==1)continue;
if(lower==="hidden"){setHidden(el,true);continue;}
var outName=lower==="viewbox"?"viewBox":lower;
el.setAttribute(outName,val);
}
}
var kids=node.childNodes;
if(kids&&typeof kids.length==="number"){
for(var j=0;j<kids.length;j++){
var safeChild=sanitizeNode(kids[j]);
if(safeChild)el.appendChild(safeChild);
}
}
return el;
}
function mountChartHtml(htmlText){
var mounted=document.querySelector("[data-cp-mounted]");
var shell=document.querySelector("[data-cp-shell]");
if(!mounted||typeof htmlText!=="string"||!htmlText||typeof DOMParser!=="function")return false;
var doc;
try{doc=new DOMParser().parseFromString(htmlText,"text/html");}catch(_e){return false;}
if(!doc)return false;
var card=typeof doc.querySelector==="function"?doc.querySelector("figure.cp-card"):null;
if(!card)return false;
var safeCard=sanitizeNode(card);
if(!safeCard)return false;
clearNode(mounted);
mounted.appendChild(safeCard);
setHidden(mounted,false);
if(shell)setHidden(shell,true);
bindViewToggles(mounted);
return true;
}
function renderShellResult(params,payload){
clearMounted();
var shell=document.querySelector("[data-cp-shell]");
var mounted=document.querySelector("[data-cp-mounted]");
if(shell&&payload){
var titleEl=shell.querySelector("[data-cp-title]")||document.getElementById("cp-title");
var statusEl=shell.querySelector("[data-cp-status]");
var metaEl=shell.querySelector("[data-cp-meta]");
var fieldsEl=shell.querySelector("[data-cp-fields]");
var svgHost=shell.querySelector("[data-cp-badge-svg]");
var status=typeof payload.status==="string"?payload.status:"ready";
var specType=payload.spec&&typeof payload.spec.type==="string"?payload.spec.type:"";
var datasetId=payload.dataset&&typeof payload.dataset.id==="string"?payload.dataset.id:(typeof payload.datasetId==="string"?payload.datasetId:"");
var rowCount=payload.dataset&&typeof payload.dataset.rowCount==="number"?payload.dataset.rowCount:null;
if(titleEl){titleEl.textContent=specType?"Chartpatch "+specType+" view":"Chartpatch MCP App";}
if(statusEl){
var summary="Status: "+status;
if(datasetId)summary+=" · Dataset: "+datasetId;
if(rowCount!==null)summary+=" · "+String(rowCount)+" rows";
statusEl.textContent=summary;
}
if(metaEl){
clearNode(metaEl);
if(typeof payload.uiResourceUri==="string"&&isValidChartUri(payload.uiResourceUri)){
var uriLi=document.createElement("li");
uriLi.className="cp-pill";
uriLi.textContent="Resource: "+payload.uiResourceUri;
metaEl.appendChild(uriLi);
}
if(Array.isArray(payload.modelDescriptors)){
for(var d=0;d<payload.modelDescriptors.length;d++){
if(typeof payload.modelDescriptors[d]==="string"){
var tagLi=document.createElement("li");
tagLi.className="cp-pill";
tagLi.textContent=payload.modelDescriptors[d];
metaEl.appendChild(tagLi);
}
}
}
if(payload.error&&typeof payload.error.code==="string"){
var errLi=document.createElement("li");
errLi.className="cp-pill";
errLi.setAttribute("data-severity","caution");
errLi.textContent=payload.error.code+(typeof payload.error.message==="string"?": "+payload.error.message:"");
metaEl.appendChild(errLi);
}
}
if(fieldsEl){
clearNode(fieldsEl);
var fields=payload.dataset&&Array.isArray(payload.dataset.fields)?payload.dataset.fields:[];
if(fields.length===0){
var emptyTr=document.createElement("tr");
var emptyTd=document.createElement("td");
emptyTd.colSpan=4;
emptyTd.className="cp-empty-cell";
emptyTd.textContent="No field metadata in result.";
emptyTr.appendChild(emptyTd);
fieldsEl.appendChild(emptyTr);
}else{
for(var f=0;f<fields.length;f++){
var fld=fields[f];
if(!fld||typeof fld!=="object"||typeof fld.id!=="string")continue;
var tr=document.createElement("tr");
var cols=[fld.id,typeof fld.type==="string"?fld.type:"",typeof fld.role==="string"?fld.role:"",typeof fld.unit==="string"?fld.unit:""];
for(var c=0;c<cols.length;c++){
var td=document.createElement("td");
td.textContent=cols[c];
tr.appendChild(td);
}
fieldsEl.appendChild(tr);
}
}
}
if(svgHost){
clearNode(svgHost);
var svg=document.createElementNS(SVG_NS,"svg");
svg.setAttribute("class","cp-svg");
svg.setAttribute("role","img");
svg.setAttribute("aria-label",specType?"Chartpatch "+specType+" summary":"Chartpatch MCP App summary");
svg.setAttribute("viewBox","0 0 360 44");
var rect=document.createElementNS(SVG_NS,"rect");
rect.setAttribute("x","1");
rect.setAttribute("y","1");
rect.setAttribute("width","358");
rect.setAttribute("height","42");
rect.setAttribute("rx","8");
rect.setAttribute("fill","none");
rect.setAttribute("stroke","var(--cp-1)");
rect.setAttribute("stroke-width","1.5");
var txt=document.createElementNS(SVG_NS,"text");
txt.setAttribute("class","cp-axis");
txt.setAttribute("x","16");
txt.setAttribute("y","26");
txt.textContent=(specType?specType.toUpperCase():"CHARTPATCH")+" · "+status;
svg.appendChild(rect);
svg.appendChild(txt);
svgHost.appendChild(svg);
}
}
var resultUri=extractResultUri(params,payload);
if((shell||mounted)&&resultUri&&(!payload||payload.status!=="error")){
readSeq+=1;
pendingReadId="cp-res-read-"+String(readSeq);
pendingReadUri=resultUri;
postToHost({jsonrpc:"2.0",id:pendingReadId,method:"resources/read",params:{uri:resultUri}});
}else{
pendingReadId=null;
pendingReadUri=null;
}
}
function handleResourceReadResponse(msg){
var expectedUri=pendingReadUri;
pendingReadId=null;
pendingReadUri=null;
if(msg.error&&typeof msg.error==="object"){
showMountError(msg.error.code);
return;
}
var contents=msg.result&&typeof msg.result==="object"&&Array.isArray(msg.result.contents)?msg.result.contents:null;
if(!contents||contents.length===0){
showMountError();
return;
}
var chosen=null;
for(var i=0;i<contents.length;i++){
var c=contents[i];
if(!c||typeof c!=="object"||typeof c.text!=="string")continue;
if(expectedUri&&typeof c.uri==="string"&&c.uri!==expectedUri)continue;
chosen=c;
break;
}
if(!chosen||!mountChartHtml(chosen.text)){
showMountError();
}
}
function postToHost(msg){
if(window.parent&&window.parent!==window&&typeof window.parent.postMessage==="function"){
window.parent.postMessage(msg,"*");
}
}
window.addEventListener("message",function(event){
if(window.parent&&window.parent!==window&&event.source!==window.parent)return;
var msg=event.data;
if(!msg||typeof msg!=="object"||Array.isArray(msg)||msg.jsonrpc!=="2.0")return;
if(msg.id===INIT_ID&&msg.result&&typeof msg.result==="object"&&!Array.isArray(msg.result)){
applyHostContext(msg.result.hostContext);
if(!initialized){
initialized=true;
postToHost({jsonrpc:"2.0",method:"ui/notifications/initialized",params:{}});
}
return;
}
if(pendingReadId!==null&&msg.id===pendingReadId){
handleResourceReadResponse(msg);
return;
}
if(msg.method==="ui/notifications/host-context-changed"){
applyHostContext(msg.params);
return;
}
if(msg.method==="ui/notifications/tool-result"){
renderShellResult(msg.params,extractPayload(msg.params));
}
});
postToHost({jsonrpc:"2.0",id:INIT_ID,method:"ui/initialize",params:{protocolVersion:PROTOCOL,appInfo:{name:"chartpatch-mcp-app",version:"0.1.0-preview.2"},appCapabilities:{}}});
})();`;

const ALLOWED_SEVERITIES = new Set(["info", "positive", "negative", "caution"]);

const PALETTE_ORDER: Record<Palette, readonly number[]> = {
  default: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  categorical: [1, 4, 2, 5, 3, 6, 8, 10, 7, 9, 11, 12],
  sequential: [6, 7, 8, 9, 10, 11, 12, 1, 2, 3, 4, 5],
  diverging: [1, 12, 3, 10, 5, 8, 2, 11, 4, 9, 6, 7],
};

/** Strictly escape untrusted text for HTML body content and quoted attribute values. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function fmt(n: number): string {
  return Number.isFinite(n) ? n.toFixed(2) : "0";
}

function truncateLabel(text: string, maxLen = 18): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

function seriesColor(spec: ChartSpec, index: number, seriesKey?: string): string {
  const custom = seriesKey ? spec.presentation?.series?.[seriesKey]?.color : undefined;
  if (custom) {
    const match = /^chart-([1-9]|1[0-2])$/.exec(custom);
    if (match) return `var(--cp-${match[1]})`;
  }
  const order = PALETTE_ORDER[spec.presentation?.palette ?? "default"];
  const token = order[index % order.length] ?? 1;
  return `var(--cp-${token})`;
}

function fieldMap(dataset: ChartDataset): Map<string, Field> {
  return new Map(dataset.fields.map((f) => [f.id, f]));
}

function formatAxisTick(field: Field | undefined, value: number): string {
  if (!field) return new Intl.NumberFormat("en-US", { notation: "compact" }).format(value);
  return formatValue(field, value, { compact: true });
}

interface RenderChartAppOptions {
  /** Override computed insights (defaults to `summarizeInsights(result.dataset, result.spec)`). */
  insights?: ChartInsights;
}

/**
 * Render the preloadable, self-contained, CSP-safe MCP Apps shell HTML document
 * served for `ui://chartpatch/app` (and legacy `ui://chartpatch/chart/{resultId}`).
 */
export function renderChartAppShellHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${MCP_APP_CSP}">
<title>Chartpatch MCP App</title>
<style>${STYLES}</style>
</head>
<body>
<div data-cp-mounted hidden></div>
<figure class="cp-card" data-cp-shell="true" aria-labelledby="cp-shell-title">
<header class="cp-header">
<div class="cp-titles">
<h1 id="cp-shell-title" data-cp-title>Chartpatch MCP App</h1>
<p class="cp-desc" data-cp-status>Ready for a validated Chartpatch tool result.</p>
</div>
</header>
<ul class="cp-insights" data-cp-meta aria-label="Result metadata"></ul>
<div data-cp-badge-svg></div>
<div class="cp-table-wrap" tabindex="0">
<table class="cp-table"><caption>Dataset field schema</caption><thead><tr><th scope="col">Field</th><th scope="col">Type</th><th scope="col">Role</th><th scope="col">Unit</th></tr></thead><tbody data-cp-fields><tr><td colspan="4" class="cp-empty-cell">Waiting for tool result…</td></tr></tbody></table>
</div>
</figure>
<script>${MCP_APP_SCRIPT}</script>
</body>
</html>`;
}

/**
 * Render a self-contained, CSP-safe, strictly HTML-escaped MCP Apps HTML document
 * (`text/html;profile=mcp-app`) for a validated `CompleteChartToolResult`.
 */
export function renderChartAppHtml(
  result: CompleteChartToolResult,
  options: RenderChartAppOptions = {},
): string {
  const { dataset, spec } = result;
  const insights = options.insights ?? summarizeInsights(dataset, spec);
  const title = escapeHtml(spec.title);
  const description = spec.description ? escapeHtml(spec.description) : "";
  const isTableOnly = spec.type === "table";

  const chartMarkup = isTableOnly ? "" : renderVisualization(dataset, spec);
  const tableMarkup = renderExactValueTable(dataset, spec);
  const pillsMarkup = renderInsightPills(insights.uiInsights);
  const warningsMarkup = renderWarnings(dataset, result);
  const completenessMarkup = renderCompletenessBadge(dataset);
  const footerMarkup = renderProvenanceFooter(dataset);

  const toggleControls = isTableOnly
    ? ""
    : `<div class="cp-toggle" role="group" aria-label="View mode">` +
      `<button type="button" class="cp-btn" data-view-btn="chart" aria-pressed="true">Chart</button>` +
      `<button type="button" class="cp-btn" data-view-btn="table" aria-pressed="false">Table</button>` +
      `</div>`;

  const mainPanels = isTableOnly
    ? `<section class="cp-panel" data-view-panel="table">${tableMarkup}</section>`
    : `<section class="cp-panel" data-view-panel="chart">${chartMarkup}</section>` +
      `<section class="cp-panel" data-view-panel="table" hidden>${tableMarkup}</section>`;

  // Static inline script with zero dynamic interpolation, zero eval, and zero innerHTML.
  const appScript = `<script>${MCP_APP_SCRIPT}</script>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${MCP_APP_CSP}">
<title>${title}</title>
<style>${STYLES}</style>
</head>
<body>
<figure class="cp-card" aria-labelledby="cp-title">
<header class="cp-header">
<div class="cp-titles">
<h1 id="cp-title">${title}</h1>
${description ? `<p class="cp-desc">${description}</p>` : ""}
</div>
<div class="cp-actions">
${completenessMarkup}
${toggleControls}
</div>
</header>
${pillsMarkup}
${warningsMarkup}
${mainPanels}
${footerMarkup}
</figure>
${appScript}
</body>
</html>`;
}

function renderInsightPills(insights: readonly UiInsight[]): string {
  if (insights.length === 0) return "";
  const items = insights
    .map((item) => {
      const severity = ALLOWED_SEVERITIES.has(item.severity) ? item.severity : "info";
      return (
        `<li class="cp-pill" data-severity="${severity}">` +
        `<span class="cp-pill-label">${escapeHtml(item.label)}</span>` +
        `<strong class="cp-pill-value">${escapeHtml(item.value)}</strong>` +
        `<span class="cp-pill-detail">${escapeHtml(item.detail)}</span>` +
        `</li>`
      );
    })
    .join("");
  return `<ul class="cp-insights" aria-label="Key takeaways">${items}</ul>`;
}

function renderCompletenessBadge(dataset: ChartDataset): string {
  const { status, returnedRows, totalRows, reason } = dataset.completeness;
  if (status === "complete") return "";
  const detail =
    status === "partial"
      ? totalRows !== undefined
        ? `Partial (${returnedRows} of ${totalRows} rows${reason ? `, ${reason}` : ""})`
        : `Partial (${returnedRows} rows${reason ? `, ${reason}` : ""})`
      : `Completeness unknown (${returnedRows} rows)`;
  return `<span class="cp-badge" role="note">${escapeHtml(detail)}</span>`;
}

function renderWarnings(dataset: ChartDataset, result: CompleteChartToolResult): string {
  const messages: string[] = [
    ...dataset.warnings.map((w) => w.message),
    ...(result.warnings ?? []).map((w) => w.message),
  ];
  if (messages.length === 0) return "";
  const items = messages.map((m) => `<li>${escapeHtml(m)}</li>`).join("");
  return `<ul class="cp-warnings" aria-label="Chart warnings">${items}</ul>`;
}

function renderProvenanceFooter(dataset: ChartDataset): string {
  const parts: string[] = [];
  if (dataset.source.resourceLabel) parts.push(dataset.source.resourceLabel);
  if (dataset.source.modelLabel) parts.push(dataset.source.modelLabel);
  parts.push(`${dataset.rows.length} row${dataset.rows.length === 1 ? "" : "s"}`);
  parts.push(`Retrieved ${formatInstant(dataset.source.retrievedAt)}`);
  return `<footer class="cp-footer">${parts.map((p) => `<span>${escapeHtml(p)}</span>`).join('<span aria-hidden="true">·</span>')}</footer>`;
}

function renderExactValueTable(dataset: ChartDataset, spec: ChartSpec): string {
  const fields = fieldMap(dataset);
  const columns: Field[] =
    spec.type === "table"
      ? spec.columns.map((id) => fields.get(id)).filter((f): f is Field => f !== undefined)
      : dataset.fields;
  const caption = escapeHtml(`${spec.title} — exact values`);
  const headers = columns
    .map((f) => {
      const numeric = f.type === "number" || f.type === "decimal";
      return `<th scope="col"${numeric ? ' class="cp-num"' : ""}>${escapeHtml(f.label)}</th>`;
    })
    .join("");
  const body =
    dataset.rows.length === 0
      ? `<tr><td colspan="${Math.max(1, columns.length)}" class="cp-empty-cell">No rows returned.</td></tr>`
      : dataset.rows
          .map((row) => {
            const cells = columns
              .map((f) => {
                const numeric = f.type === "number" || f.type === "decimal";
                const text = formatValue(f, row[f.id]);
                return `<td${numeric ? ' class="cp-num"' : ""}>${escapeHtml(text)}</td>`;
              })
              .join("");
            return `<tr>${cells}</tr>`;
          })
          .join("");
  return (
    `<div class="cp-table-wrap" tabindex="0">` +
    `<table class="cp-table"><caption>${caption}</caption>` +
    `<thead><tr>${headers}</tr></thead><tbody>${body}</tbody></table></div>`
  );
}

function renderVisualization(dataset: ChartDataset, spec: ChartSpec): string {
  if (dataset.rows.length === 0) {
    return `<div class="cp-empty" role="status">No rows were returned. This is not the same as a zero value.</div>`;
  }
  switch (spec.type) {
    case "bar":
      return renderBarChart(dataset, spec);
    case "line":
    case "area":
      return renderTemporalChart(dataset, spec);
    case "donut":
      return renderDonutChart(dataset, spec);
    case "scatter":
      return renderScatterChart(dataset, spec);
    case "kpi":
      return renderKpiChart(dataset, spec);
    case "combo":
      return renderComboChart(dataset, spec);
    case "funnel":
      return renderFunnelChart(dataset, spec);
    case "waterfall":
      return renderWaterfallChart(dataset, spec);
    case "heatmap":
      return renderHeatmapChart(dataset, spec);
    case "table":
      return "";
  }
}

interface LegendItem {
  label: string;
  color: string;
}

function renderLegend(spec: ChartSpec, items: readonly LegendItem[]): string {
  const mode = spec.presentation?.legend ?? "auto";
  if (mode === "hide") return "";
  if (mode === "auto" && items.length <= 1) return "";
  const html = items
    .map(
      (item) =>
        `<span class="cp-legend-item">` +
        `<span class="cp-swatch" style="background:${item.color}"></span>` +
        `<span>${escapeHtml(item.label)}</span></span>`,
    )
    .join("");
  return `<div class="cp-legend" aria-label="Legend">${html}</div>`;
}

function pivotSeries(
  dataset: ChartDataset,
  dimField: Field,
  measureFields: Field[],
  seriesField: Field | undefined,
  spec: ChartSpec,
): {
  categories: { raw: unknown; label: string; values: (number | null)[] }[];
  series: { key: string; label: string; field: Field; color: string }[];
} {
  if (seriesField && measureFields[0]) {
    const m = measureFields[0];
    const seriesOrder: { key: string; raw: unknown }[] = [];
    const seriesIndex = new Map<string, number>();
    const catOrder: { key: string; raw: unknown; label: string }[] = [];
    const catIndex = new Map<string, number>();
    const grid: Map<string, number | null> = new Map();

    for (const row of dataset.rows) {
      const dimVal = row[dimField.id];
      const serVal = row[seriesField.id];
      if (dimVal === null || dimVal === undefined || serVal === null || serVal === undefined) {
        continue;
      }
      const ck = String(dimVal);
      if (!catIndex.has(ck)) {
        catIndex.set(ck, catOrder.length);
        catOrder.push({ key: ck, raw: dimVal, label: formatValue(dimField, dimVal) });
      }
      const sk = String(serVal);
      if (!seriesIndex.has(sk)) {
        seriesIndex.set(sk, seriesOrder.length);
        seriesOrder.push({ key: sk, raw: serVal });
      }
      grid.set(`${ck}\0${sk}`, toPlotNumber(m, row[m.id]));
    }

    const series = seriesOrder.map((s, idx) => ({
      key: s.key,
      label:
        spec.presentation?.series?.[s.key]?.label ??
        formatValue(seriesField, s.raw as ChartRow[string]),
      field: m,
      color: seriesColor(spec, idx, s.key),
    }));
    const categories = catOrder.map((c) => ({
      raw: c.raw,
      label: c.label,
      values: seriesOrder.map((s) => grid.get(`${c.key}\0${s.key}`) ?? null),
    }));
    return { categories, series };
  }

  const series = measureFields.map((m, idx) => ({
    key: m.id,
    label: spec.presentation?.series?.[m.id]?.label ?? m.label,
    field: m,
    color: seriesColor(spec, idx, m.id),
  }));
  const categories: { raw: unknown; label: string; values: (number | null)[] }[] = [];
  for (const row of dataset.rows) {
    const dimVal = row[dimField.id];
    if (dimVal === null || dimVal === undefined) continue;
    categories.push({
      raw: dimVal,
      label: formatValue(dimField, dimVal),
      values: measureFields.map((m) => toPlotNumber(m, row[m.id])),
    });
  }
  return { categories, series };
}

function renderBarChart(dataset: ChartDataset, spec: BarSpec): string {
  const fields = fieldMap(dataset);
  const catField = fields.get(spec.category);
  const measureFields = spec.measures
    .map((id) => fields.get(id))
    .filter((f): f is Field => f !== undefined);
  const seriesField = spec.series ? fields.get(spec.series) : undefined;
  if (!catField || measureFields.length === 0) return "";

  const pivoted = pivotSeries(dataset, catField, measureFields, seriesField, spec);
  let categories = pivoted.categories;
  const sort = spec.presentation?.sort;
  if (sort) {
    const dir = sort.direction === "asc" ? 1 : -1;
    categories = [...categories].sort((a, b) => {
      if (sort.by === "category") return a.label.localeCompare(b.label) * dir;
      const sumA = a.values.reduce<number>((acc, v) => acc + (v ?? 0), 0);
      const sumB = b.values.reduce<number>((acc, v) => acc + (v ?? 0), 0);
      return (sumA - sumB) * dir;
    });
  }
  categories = categories.slice(0, LIMITS.visibleBarCategories);
  if (categories.length === 0) return `<div class="cp-empty">No plottable categories.</div>`;

  const series = pivoted.series;
  const stacked = spec.stacking === "normal" && series.length > 1;
  let minVal = 0;
  let maxVal = 0;
  for (const cat of categories) {
    if (stacked) {
      const total = cat.values.reduce<number>((acc, v) => acc + (v !== null && v > 0 ? v : 0), 0);
      maxVal = Math.max(maxVal, total);
    } else {
      for (const v of cat.values) {
        if (v === null) continue;
        minVal = Math.min(minVal, v);
        maxVal = Math.max(maxVal, v);
      }
    }
  }
  if (maxVal === minVal) maxVal = minVal + 1;
  const span = maxVal - minVal;
  const primaryMeasure = measureFields[0];
  const W = 640;
  const H =
    spec.orientation === "horizontal"
      ? Math.max(220, Math.min(540, categories.length * 32 + 56))
      : 320;
  const showGrid = spec.presentation?.showGrid !== false;
  const parts: string[] = [];

  if (spec.orientation === "horizontal") {
    const padL = 132;
    const padR = 24;
    const padT = 16;
    const padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const xOf = (v: number) => padL + ((v - minVal) / span) * plotW;
    const zeroX = xOf(0);
    const step = plotH / categories.length;

    if (showGrid) {
      for (let t = 0; t <= 4; t++) {
        const val = minVal + (span * t) / 4;
        const x = xOf(val);
        parts.push(
          `<line class="cp-grid" x1="${fmt(x)}" y1="${fmt(padT)}" x2="${fmt(x)}" y2="${fmt(padT + plotH)}"/>`,
        );
        parts.push(
          `<text class="cp-axis" x="${fmt(x)}" y="${fmt(H - 12)}" text-anchor="middle">${escapeHtml(formatAxisTick(primaryMeasure, val))}</text>`,
        );
      }
    }
    parts.push(
      `<line class="cp-zero" x1="${fmt(zeroX)}" y1="${fmt(padT)}" x2="${fmt(zeroX)}" y2="${fmt(padT + plotH)}"/>`,
    );

    categories.forEach((cat, ci) => {
      const yBase = padT + ci * step;
      const bandH = Math.max(8, step * 0.72);
      const yStart = yBase + (step - bandH) / 2;
      parts.push(
        `<text class="cp-axis" x="${fmt(padL - 8)}" y="${fmt(yBase + step / 2 + 4)}" text-anchor="end">${escapeHtml(truncateLabel(cat.label, 18))}</text>`,
      );
      if (stacked) {
        let acc = 0;
        series.forEach((s, si) => {
          const val = cat.values[si];
          if (val === null || val === undefined || val <= 0) return;
          const x0 = xOf(acc);
          acc += val;
          const x1 = xOf(acc);
          const tip = `${cat.label} — ${s.label}: ${formatValue(s.field, val)}`;
          parts.push(
            `<rect x="${fmt(x0)}" y="${fmt(yStart)}" width="${fmt(Math.max(1, x1 - x0))}" height="${fmt(bandH)}" rx="3" fill="${s.color}"><title>${escapeHtml(tip)}</title></rect>`,
          );
        });
      } else {
        const barH = Math.max(4, bandH / series.length);
        series.forEach((s, si) => {
          const val = cat.values[si];
          if (val === null || val === undefined) return;
          const x1 = xOf(val);
          const x = Math.min(zeroX, x1);
          const w = Math.max(1, Math.abs(x1 - zeroX));
          const y = yStart + si * barH;
          const tip = `${cat.label} — ${s.label}: ${formatValue(s.field, val)}`;
          parts.push(
            `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="${fmt(Math.max(2, barH - 1))}" rx="3" fill="${s.color}"><title>${escapeHtml(tip)}</title></rect>`,
          );
        });
      }
    });
  } else {
    const padL = 68;
    const padR = 20;
    const padT = 18;
    const padB = 46;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const yOf = (v: number) => padT + plotH - ((v - minVal) / span) * plotH;
    const zeroY = yOf(0);
    const step = plotW / categories.length;

    if (showGrid) {
      for (let t = 0; t <= 4; t++) {
        const val = minVal + (span * t) / 4;
        const y = yOf(val);
        parts.push(
          `<line class="cp-grid" x1="${fmt(padL)}" y1="${fmt(y)}" x2="${fmt(padL + plotW)}" y2="${fmt(y)}"/>`,
        );
        parts.push(
          `<text class="cp-axis" x="${fmt(padL - 8)}" y="${fmt(y + 4)}" text-anchor="end">${escapeHtml(formatAxisTick(primaryMeasure, val))}</text>`,
        );
      }
    }
    parts.push(
      `<line class="cp-zero" x1="${fmt(padL)}" y1="${fmt(zeroY)}" x2="${fmt(padL + plotW)}" y2="${fmt(zeroY)}"/>`,
    );

    const labelStep = Math.max(1, Math.ceil(categories.length / 8));
    categories.forEach((cat, ci) => {
      const xBase = padL + ci * step;
      const bandW = Math.max(8, step * 0.7);
      const xStart = xBase + (step - bandW) / 2;
      if (ci % labelStep === 0 || ci === categories.length - 1) {
        parts.push(
          `<text class="cp-axis" x="${fmt(xBase + step / 2)}" y="${fmt(H - 16)}" text-anchor="middle">${escapeHtml(truncateLabel(cat.label, 12))}</text>`,
        );
      }
      if (stacked) {
        let acc = 0;
        series.forEach((s, si) => {
          const val = cat.values[si];
          if (val === null || val === undefined || val <= 0) return;
          const y0 = yOf(acc);
          acc += val;
          const y1 = yOf(acc);
          const tip = `${cat.label} — ${s.label}: ${formatValue(s.field, val)}`;
          parts.push(
            `<rect x="${fmt(xStart)}" y="${fmt(y1)}" width="${fmt(bandW)}" height="${fmt(Math.max(1, y0 - y1))}" rx="3" fill="${s.color}"><title>${escapeHtml(tip)}</title></rect>`,
          );
        });
      } else {
        const barW = Math.max(4, bandW / series.length);
        series.forEach((s, si) => {
          const val = cat.values[si];
          if (val === null || val === undefined) return;
          const y1 = yOf(val);
          const y = Math.min(zeroY, y1);
          const h = Math.max(1, Math.abs(zeroY - y1));
          const x = xStart + si * barW;
          const tip = `${cat.label} — ${s.label}: ${formatValue(s.field, val)}`;
          parts.push(
            `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(Math.max(2, barW - 1))}" height="${fmt(h)}" rx="3" fill="${s.color}"><title>${escapeHtml(tip)}</title></rect>`,
          );
        });
      }
    });
  }

  return (
    renderLegend(
      spec,
      series.map((s) => ({ label: s.label, color: s.color })),
    ) +
    `<svg class="cp-svg" role="img" aria-label="${escapeHtml(spec.title)}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`
  );
}

function renderTemporalChart(dataset: ChartDataset, spec: LineSpec | AreaSpec): string {
  const fields = fieldMap(dataset);
  const xField = fields.get(spec.x);
  const measureFields = spec.measures
    .map((id) => fields.get(id))
    .filter((f): f is Field => f !== undefined);
  const seriesField = spec.series ? fields.get(spec.series) : undefined;
  if (!xField || measureFields.length === 0) return "";

  const pivoted = pivotSeries(dataset, xField, measureFields, seriesField, spec);
  const points = isTemporal(xField)
    ? [...pivoted.categories].sort((a, b) => temporalKey(a.raw) - temporalKey(b.raw))
    : pivoted.categories;
  const series = pivoted.series;
  if (points.length === 0) return `<div class="cp-empty">No plottable points.</div>`;

  let minVal = spec.type === "area" ? 0 : Number.POSITIVE_INFINITY;
  let maxVal = spec.type === "area" ? 0 : Number.NEGATIVE_INFINITY;
  for (const pt of points) {
    for (const v of pt.values) {
      if (v === null) continue;
      minVal = Math.min(minVal, v);
      maxVal = Math.max(maxVal, v);
    }
  }
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    return `<div class="cp-empty">All measure values are missing.</div>`;
  }
  if (maxVal === minVal) {
    minVal -= 1;
    maxVal += 1;
  }
  const span = maxVal - minVal;
  const W = 640;
  const H = 320;
  const padL = 68;
  const padR = 24;
  const padT = 18;
  const padB = 44;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const xOf = (idx: number) =>
    points.length === 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
  const yOf = (v: number) => padT + plotH - ((v - minVal) / span) * plotH;
  const baselineY = yOf(Math.max(minVal, Math.min(maxVal, 0)));
  const primaryMeasure = measureFields[0];
  const parts: string[] = [];

  if (spec.presentation?.showGrid !== false) {
    for (let t = 0; t <= 4; t++) {
      const val = minVal + (span * t) / 4;
      const y = yOf(val);
      parts.push(
        `<line class="cp-grid" x1="${fmt(padL)}" y1="${fmt(y)}" x2="${fmt(padL + plotW)}" y2="${fmt(y)}"/>`,
      );
      parts.push(
        `<text class="cp-axis" x="${fmt(padL - 8)}" y="${fmt(y + 4)}" text-anchor="end">${escapeHtml(formatAxisTick(primaryMeasure, val))}</text>`,
      );
    }
  }

  const labelStep = Math.max(1, Math.ceil(points.length / 6));
  points.forEach((pt, idx) => {
    if (idx % labelStep === 0 || idx === points.length - 1) {
      parts.push(
        `<text class="cp-axis" x="${fmt(xOf(idx))}" y="${fmt(H - 14)}" text-anchor="middle">${escapeHtml(truncateLabel(pt.label, 12))}</text>`,
      );
    }
  });

  const dashed = spec.presentation?.variant === "dashed";
  series.forEach((s, si) => {
    // Split on nulls so gaps remain honest (never connect across missing values).
    let segment: { x: number; y: number; label: string; val: number }[] = [];
    const flush = () => {
      if (segment.length === 0) return;
      if (spec.type === "area" && segment.length >= 2) {
        const first = segment[0]!;
        const last = segment[segment.length - 1]!;
        const d =
          `M ${fmt(first.x)} ${fmt(baselineY)} ` +
          segment.map((p) => `L ${fmt(p.x)} ${fmt(p.y)}`).join(" ") +
          ` L ${fmt(last.x)} ${fmt(baselineY)} Z`;
        parts.push(`<path d="${d}" fill="${s.color}" fill-opacity="0.18"/>`);
      }
      if (segment.length >= 2) {
        const ptsAttr = segment.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(" ");
        parts.push(
          `<polyline fill="none" stroke="${s.color}" stroke-width="2.5"${dashed ? ' stroke-dasharray="6 4"' : ""} points="${ptsAttr}"/>`,
        );
      }
      for (const p of segment) {
        const tip = `${p.label} — ${s.label}: ${formatValue(s.field, p.val)}`;
        parts.push(
          `<circle cx="${fmt(p.x)}" cy="${fmt(p.y)}" r="3.5" fill="${s.color}"><title>${escapeHtml(tip)}</title></circle>`,
        );
      }
      segment = [];
    };

    points.forEach((pt, idx) => {
      const val = pt.values[si];
      if (val === null || val === undefined) {
        flush();
      } else {
        segment.push({ x: xOf(idx), y: yOf(val), label: pt.label, val });
      }
    });
    flush();
  });

  return (
    renderLegend(
      spec,
      series.map((s) => ({ label: s.label, color: s.color })),
    ) +
    `<svg class="cp-svg" role="img" aria-label="${escapeHtml(spec.title)}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`
  );
}

function renderDonutChart(dataset: ChartDataset, spec: DonutSpec): string {
  const fields = fieldMap(dataset);
  const catField = fields.get(spec.category);
  const valField = fields.get(spec.value);
  if (!catField || !valField) return "";

  const slices: { label: string; value: number; color: string }[] = [];
  for (const row of dataset.rows) {
    const num = toPlotNumber(valField, row[valField.id]);
    if (num === null || num <= 0) continue;
    const label = formatValue(catField, row[catField.id]);
    slices.push({ label, value: num, color: seriesColor(spec, slices.length, label) });
  }
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  if (slices.length === 0 || total <= 0) {
    return `<div class="cp-empty">No positive slices to display.</div>`;
  }

  const cx = 190;
  const cy = 150;
  const outerR = 112;
  const innerR = 66;
  const parts: string[] = [];

  if (slices.length === 1) {
    const only = slices[0]!;
    const tip = `${only.label}: ${formatValue(valField, only.value)} (100%)`;
    parts.push(
      `<circle cx="${cx}" cy="${cy}" r="${(outerR + innerR) / 2}" fill="none" stroke="${only.color}" stroke-width="${outerR - innerR}"><title>${escapeHtml(tip)}</title></circle>`,
    );
  } else {
    let angle = -Math.PI / 2;
    for (const s of slices) {
      const sweep = (s.value / total) * Math.PI * 2;
      const end = angle + sweep;
      const large = sweep > Math.PI ? 1 : 0;
      const x1 = cx + outerR * Math.cos(angle);
      const y1 = cy + outerR * Math.sin(angle);
      const x2 = cx + outerR * Math.cos(end);
      const y2 = cy + outerR * Math.sin(end);
      const x3 = cx + innerR * Math.cos(end);
      const y3 = cy + innerR * Math.sin(end);
      const x4 = cx + innerR * Math.cos(angle);
      const y4 = cy + innerR * Math.sin(angle);
      const d = `M ${fmt(x1)} ${fmt(y1)} A ${outerR} ${outerR} 0 ${large} 1 ${fmt(x2)} ${fmt(y2)} L ${fmt(x3)} ${fmt(y3)} A ${innerR} ${innerR} 0 ${large} 0 ${fmt(x4)} ${fmt(y4)} Z`;
      const pct = ((s.value / total) * 100).toFixed(1);
      const tip = `${s.label}: ${formatValue(valField, s.value)} (${pct}%)`;
      parts.push(`<path d="${d}" fill="${s.color}"><title>${escapeHtml(tip)}</title></path>`);
      angle = end;
    }
  }

  parts.push(
    `<text class="cp-donut-total" x="${cx}" y="${cy - 2}" text-anchor="middle">${escapeHtml(formatAxisTick(valField, total))}</text>`,
  );
  parts.push(
    `<text class="cp-axis" x="${cx}" y="${cy + 16}" text-anchor="middle">${escapeHtml(valField.label)}</text>`,
  );

  // Side legend inside SVG
  slices.forEach((s, idx) => {
    const ly = 36 + idx * 28;
    const pct = ((s.value / total) * 100).toFixed(1);
    parts.push(`<rect x="348" y="${ly - 10}" width="12" height="12" rx="3" fill="${s.color}"/>`);
    parts.push(
      `<text class="cp-axis" x="368" y="${ly}">${escapeHtml(truncateLabel(s.label, 18))} (${pct}%)</text>`,
    );
  });

  return `<svg class="cp-svg" role="img" aria-label="${escapeHtml(spec.title)}" viewBox="0 0 600 300">${parts.join("")}</svg>`;
}

function renderScatterChart(dataset: ChartDataset, spec: ScatterSpec): string {
  const fields = fieldMap(dataset);
  const xField = fields.get(spec.x);
  const yField = fields.get(spec.y);
  const colorField = spec.color ? fields.get(spec.color) : undefined;
  const labelField = spec.label ? fields.get(spec.label) : undefined;
  if (!xField || !yField) return "";

  const groupColors = new Map<string, string>();
  const points: { x: number; y: number; color: string; tip: string }[] = [];
  for (const row of dataset.rows) {
    const xv = toPlotNumber(xField, row[xField.id]);
    const yv = toPlotNumber(yField, row[yField.id]);
    if (xv === null || yv === null) continue;
    let color = seriesColor(spec, 0);
    if (colorField) {
      const g = formatValue(colorField, row[colorField.id]);
      let assigned = groupColors.get(g);
      if (!assigned) {
        assigned = seriesColor(spec, groupColors.size, g);
        groupColors.set(g, assigned);
      }
      color = assigned;
    }
    const prefix = labelField ? `${formatValue(labelField, row[labelField.id])} — ` : "";
    const tip = `${prefix}${xField.label}: ${formatValue(xField, row[xField.id])}, ${yField.label}: ${formatValue(yField, row[yField.id])}`;
    points.push({ x: xv, y: yv, color, tip });
  }
  if (points.length === 0) return `<div class="cp-empty">No plottable points.</div>`;

  let minX = Math.min(...points.map((p) => p.x));
  let maxX = Math.max(...points.map((p) => p.x));
  let minY = Math.min(...points.map((p) => p.y));
  let maxY = Math.max(...points.map((p) => p.y));
  if (minX === maxX) {
    minX -= 1;
    maxX += 1;
  }
  if (minY === maxY) {
    minY -= 1;
    maxY += 1;
  }

  const W = 640;
  const H = 320;
  const padL = 68;
  const padR = 24;
  const padT = 18;
  const padB = 46;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const xOf = (v: number) => padL + ((v - minX) / (maxX - minX)) * plotW;
  const yOf = (v: number) => padT + plotH - ((v - minY) / (maxY - minY)) * plotH;
  const parts: string[] = [];

  for (let t = 0; t <= 4; t++) {
    const xv = minX + ((maxX - minX) * t) / 4;
    const yv = minY + ((maxY - minY) * t) / 4;
    const gx = xOf(xv);
    const gy = yOf(yv);
    parts.push(
      `<line class="cp-grid" x1="${fmt(padL)}" y1="${fmt(gy)}" x2="${fmt(padL + plotW)}" y2="${fmt(gy)}"/>`,
    );
    parts.push(
      `<line class="cp-grid" x1="${fmt(gx)}" y1="${fmt(padT)}" x2="${fmt(gx)}" y2="${fmt(padT + plotH)}"/>`,
    );
    parts.push(
      `<text class="cp-axis" x="${fmt(padL - 8)}" y="${fmt(gy + 4)}" text-anchor="end">${escapeHtml(formatAxisTick(yField, yv))}</text>`,
    );
    parts.push(
      `<text class="cp-axis" x="${fmt(gx)}" y="${fmt(H - 14)}" text-anchor="middle">${escapeHtml(formatAxisTick(xField, xv))}</text>`,
    );
  }
  for (const p of points) {
    parts.push(
      `<circle cx="${fmt(xOf(p.x))}" cy="${fmt(yOf(p.y))}" r="5" fill="${p.color}" fill-opacity="0.82"><title>${escapeHtml(p.tip)}</title></circle>`,
    );
  }

  const legend =
    groupColors.size > 0
      ? renderLegend(
          spec,
          [...groupColors.entries()].map(([label, color]) => ({ label, color })),
        )
      : "";
  return (
    legend +
    `<svg class="cp-svg" role="img" aria-label="${escapeHtml(spec.title)}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`
  );
}

function renderKpiChart(dataset: ChartDataset, spec: KpiSpec): string {
  const fields = fieldMap(dataset);
  const valField = fields.get(spec.value);
  if (!valField) return "";

  if (!spec.trend) {
    const row = dataset.rows[0];
    const display = formatValue(valField, row?.[valField.id]);
    return (
      `<div class="cp-kpi">` +
      `<div class="cp-kpi-label">${escapeHtml(valField.label)}</div>` +
      `<div class="cp-kpi-value">${escapeHtml(display)}</div>` +
      `</div>`
    );
  }

  const xField = fields.get(spec.trend.x);
  const sorted = xField
    ? [...dataset.rows].sort((a, b) => temporalKey(a[xField.id]) - temporalKey(b[xField.id]))
    : dataset.rows;
  const latest = sorted[sorted.length - 1];
  const display = formatValue(valField, latest?.[valField.id]);
  const vals = sorted
    .map((r) => toPlotNumber(valField, r[valField.id]))
    .filter((v): v is number => v !== null);

  let spark = "";
  if (vals.length >= 2) {
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const span = max === min ? 1 : max - min;
    const pts = vals
      .map((v, i) => {
        const x = 8 + (i / (vals.length - 1)) * 224;
        const y = 48 - ((v - min) / span) * 40;
        return `${fmt(x)},${fmt(y)}`;
      })
      .join(" ");
    const color = seriesColor(spec, 0, valField.id);
    spark = `<svg class="cp-spark" role="img" aria-label="${escapeHtml(`${spec.title} trend`)}" viewBox="0 0 240 56"><polyline fill="none" stroke="${color}" stroke-width="2.5" points="${pts}"/></svg>`;
  }

  return (
    `<div class="cp-kpi">` +
    `<div class="cp-kpi-label">${escapeHtml(valField.label)}</div>` +
    `<div class="cp-kpi-value">${escapeHtml(display)}</div>` +
    `${spark}</div>`
  );
}

function renderComboChart(dataset: ChartDataset, spec: ComboSpec): string {
  const fields = fieldMap(dataset);
  const catField = fields.get(spec.category);
  const barFields = spec.barMeasures
    .map((id) => fields.get(id))
    .filter((f): f is Field => f !== undefined);
  const lineFields = spec.lineMeasures
    .map((id) => fields.get(id))
    .filter((f): f is Field => f !== undefined);
  if (!catField || barFields.length === 0 || lineFields.length === 0) return "";

  const rows = dataset.rows
    .filter((r) => r[catField.id] !== null)
    .slice(0, LIMITS.visibleBarCategories);
  if (rows.length === 0) return `<div class="cp-empty">No plottable rows.</div>`;

  const barNums = rows.flatMap((r) =>
    barFields.map((f) => toPlotNumber(f, r[f.id])).filter((v): v is number => v !== null),
  );
  const lineNums = rows.flatMap((r) =>
    lineFields.map((f) => toPlotNumber(f, r[f.id])).filter((v): v is number => v !== null),
  );
  const allNums = [...barNums, ...lineNums];
  const barMin = Math.min(0, ...(spec.dualAxis ? barNums : allNums));
  let barMax = Math.max(0, ...(spec.dualAxis ? barNums : allNums));
  if (barMax === barMin) barMax = barMin + 1;
  const lineMin = spec.dualAxis ? Math.min(...(lineNums.length ? lineNums : [0])) : barMin;
  let lineMax = spec.dualAxis ? Math.max(...(lineNums.length ? lineNums : [1])) : barMax;
  if (lineMax === lineMin) lineMax = lineMin + 1;

  const W = 640;
  const H = 320;
  const padL = 68;
  const padR = spec.dualAxis ? 68 : 24;
  const padT = 30;
  const padB = 46;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const yBar = (v: number) => padT + plotH - ((v - barMin) / (barMax - barMin)) * plotH;
  const yLine = (v: number) => padT + plotH - ((v - lineMin) / (lineMax - lineMin)) * plotH;
  const step = plotW / rows.length;
  const zeroY = yBar(0);
  const parts: string[] = [];

  const leftAxisTitle =
    spec.barAxisLabel?.trim() ||
    (barFields[0]?.currency
      ? `${barFields[0].label} (${barFields[0].currency})`
      : barFields[0]?.unit && barFields[0].unit !== "number"
        ? `${barFields[0].label} (${barFields[0].unit})`
        : barFields[0]?.label) ||
    "";
  const rightAxisTitle = spec.dualAxis
    ? spec.lineAxisLabel?.trim() ||
      (lineFields[0]?.currency
        ? `${lineFields[0].label} (${lineFields[0].currency})`
        : lineFields[0]?.unit && lineFields[0].unit !== "number"
          ? `${lineFields[0].label} (${lineFields[0].unit})`
          : lineFields[0]?.label) ||
      ""
    : "";

  if (leftAxisTitle) {
    parts.push(
      `<text class="cp-axis cp-axis-title" data-axis="left" x="${fmt(padL)}" y="14" text-anchor="start">${escapeHtml(leftAxisTitle)}</text>`,
    );
  }
  if (spec.dualAxis && rightAxisTitle) {
    parts.push(
      `<text class="cp-axis cp-axis-title" data-axis="right" x="${fmt(padL + plotW)}" y="14" text-anchor="end">${escapeHtml(rightAxisTitle)}</text>`,
    );
  }

  for (let t = 0; t <= 4; t++) {
    const bv = barMin + ((barMax - barMin) * t) / 4;
    const y = yBar(bv);
    parts.push(
      `<line class="cp-grid" x1="${fmt(padL)}" y1="${fmt(y)}" x2="${fmt(padL + plotW)}" y2="${fmt(y)}"/>`,
    );
    parts.push(
      `<text class="cp-axis" x="${fmt(padL - 8)}" y="${fmt(y + 4)}" text-anchor="end">${escapeHtml(formatAxisTick(barFields[0], bv))}</text>`,
    );
    if (spec.dualAxis) {
      const lv = lineMin + ((lineMax - lineMin) * t) / 4;
      parts.push(
        `<text class="cp-axis" x="${fmt(padL + plotW + 8)}" y="${fmt(y + 4)}" text-anchor="start">${escapeHtml(formatAxisTick(lineFields[0], lv))}</text>`,
      );
    }
  }

  rows.forEach((row, idx) => {
    const label = formatValue(catField, row[catField.id]);
    const xBase = padL + idx * step;
    const bandW = Math.max(8, step * 0.65);
    const barW = bandW / barFields.length;
    parts.push(
      `<text class="cp-axis" x="${fmt(xBase + step / 2)}" y="${fmt(H - 14)}" text-anchor="middle">${escapeHtml(truncateLabel(label, 12))}</text>`,
    );
    barFields.forEach((f, bi) => {
      const val = toPlotNumber(f, row[f.id]);
      if (val === null) return;
      const y1 = yBar(val);
      const y = Math.min(zeroY, y1);
      const h = Math.max(1, Math.abs(zeroY - y1));
      const color = seriesColor(spec, bi, f.id);
      const tip = `${label} — ${f.label}: ${formatValue(f, val)}`;
      parts.push(
        `<rect x="${fmt(xBase + (step - bandW) / 2 + bi * barW)}" y="${fmt(y)}" width="${fmt(Math.max(2, barW - 1))}" height="${fmt(h)}" rx="3" fill="${color}"><title>${escapeHtml(tip)}</title></rect>`,
      );
    });
  });

  lineFields.forEach((f, li) => {
    const color = seriesColor(spec, barFields.length + li, f.id);
    const seg: { x: number; y: number; tip: string }[] = [];
    const flush = () => {
      if (seg.length >= 2) {
        parts.push(
          `<polyline fill="none" stroke="${color}" stroke-width="2.5" points="${seg.map((p) => `${fmt(p.x)},${fmt(p.y)}`).join(" ")}"/>`,
        );
      }
      for (const p of seg) {
        parts.push(
          `<circle cx="${fmt(p.x)}" cy="${fmt(p.y)}" r="3.5" fill="${color}"><title>${escapeHtml(p.tip)}</title></circle>`,
        );
      }
      seg.length = 0;
    };
    rows.forEach((row, idx) => {
      const val = toPlotNumber(f, row[f.id]);
      if (val === null) {
        flush();
        return;
      }
      const label = formatValue(catField, row[catField.id]);
      seg.push({
        x: padL + idx * step + step / 2,
        y: yLine(val),
        tip: `${label} — ${f.label}: ${formatValue(f, val)}`,
      });
    });
    flush();
  });

  const legendItems: LegendItem[] = [
    ...barFields.map((f, i) => ({
      label: spec.presentation?.series?.[f.id]?.label ?? f.label,
      color: seriesColor(spec, i, f.id),
    })),
    ...lineFields.map((f, i) => ({
      label: spec.presentation?.series?.[f.id]?.label ?? f.label,
      color: seriesColor(spec, barFields.length + i, f.id),
    })),
  ];
  return (
    renderLegend(spec, legendItems) +
    `<svg class="cp-svg" role="img" aria-label="${escapeHtml(spec.title)}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`
  );
}

function renderFunnelChart(dataset: ChartDataset, spec: FunnelSpec): string {
  const fields = fieldMap(dataset);
  const stageField = fields.get(spec.stage);
  const valField = fields.get(spec.value);
  if (!stageField || !valField) return "";

  const stages = dataset.rows
    .map((r) => ({
      label: formatValue(stageField, r[stageField.id]),
      value: toPlotNumber(valField, r[valField.id]),
    }))
    .filter((s): s is { label: string; value: number } => s.value !== null && s.value >= 0);
  const max = Math.max(...stages.map((s) => s.value), 1);
  if (stages.length === 0) return `<div class="cp-empty">No funnel stages to plot.</div>`;

  const W = 640;
  const rowH = 38;
  const H = Math.max(180, stages.length * rowH + 24);
  const plotL = 148;
  const plotW = 360;
  const parts: string[] = [];

  stages.forEach((s, idx) => {
    const y = 12 + idx * rowH;
    const w = Math.max(8, (s.value / max) * plotW);
    const x = plotL + (plotW - w) / 2;
    const color = seriesColor(spec, idx, s.label);
    const prev = idx > 0 ? stages[idx - 1]!.value : s.value;
    const conv = prev > 0 ? `${((s.value / prev) * 100).toFixed(1)}%` : "—";
    const rightText =
      spec.showConversion === false || idx === 0
        ? formatValue(valField, s.value)
        : `${formatValue(valField, s.value)} (${conv})`;
    const tip = `${s.label}: ${rightText}`;
    parts.push(
      `<text class="cp-axis" x="${fmt(plotL - 10)}" y="${fmt(y + 18)}" text-anchor="end">${escapeHtml(truncateLabel(s.label, 18))}</text>`,
    );
    parts.push(
      `<rect x="${fmt(x)}" y="${fmt(y)}" width="${fmt(w)}" height="28" rx="4" fill="${color}"><title>${escapeHtml(tip)}</title></rect>`,
    );
    parts.push(
      `<text class="cp-axis" x="${fmt(plotL + plotW + 10)}" y="${fmt(y + 18)}" text-anchor="start">${escapeHtml(rightText)}</text>`,
    );
  });

  return `<svg class="cp-svg" role="img" aria-label="${escapeHtml(spec.title)}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
}

function renderWaterfallChart(dataset: ChartDataset, spec: WaterfallSpec): string {
  const fields = fieldMap(dataset);
  const catField = fields.get(spec.category);
  const valField = fields.get(spec.value);
  const roleField = spec.roleField ? fields.get(spec.roleField) : undefined;
  if (!catField || !valField) return "";

  interface Step {
    label: string;
    start: number;
    end: number;
    raw: number;
    role: string;
  }
  const steps: Step[] = [];
  let running = 0;
  for (const row of dataset.rows) {
    const raw = toPlotNumber(valField, row[valField.id]);
    if (raw === null) continue;
    const label = formatValue(catField, row[catField.id]);
    const role = roleField ? String(row[roleField.id] ?? "delta").toLowerCase() : "delta";
    if (role === "start" || role === "subtotal" || role === "total") {
      steps.push({ label, start: 0, end: raw, raw, role });
      running = raw;
    } else {
      const start = running;
      const end = running + raw;
      steps.push({ label, start, end, raw, role: "delta" });
      running = end;
    }
  }
  if (steps.length === 0) return `<div class="cp-empty">No waterfall steps to plot.</div>`;

  const minVal = Math.min(0, ...steps.flatMap((s) => [s.start, s.end]));
  let maxVal = Math.max(0, ...steps.flatMap((s) => [s.start, s.end]));
  if (maxVal === minVal) maxVal = minVal + 1;

  const W = 640;
  const H = 320;
  const padL = 68;
  const padR = 20;
  const padT = 18;
  const padB = 46;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const yOf = (v: number) => padT + plotH - ((v - minVal) / (maxVal - minVal)) * plotH;
  const stepW = plotW / steps.length;
  const parts: string[] = [];

  for (let t = 0; t <= 4; t++) {
    const v = minVal + ((maxVal - minVal) * t) / 4;
    const y = yOf(v);
    parts.push(
      `<line class="cp-grid" x1="${fmt(padL)}" y1="${fmt(y)}" x2="${fmt(padL + plotW)}" y2="${fmt(y)}"/>`,
    );
    parts.push(
      `<text class="cp-axis" x="${fmt(padL - 8)}" y="${fmt(y + 4)}" text-anchor="end">${escapeHtml(formatAxisTick(valField, v))}</text>`,
    );
  }
  parts.push(
    `<line class="cp-zero" x1="${fmt(padL)}" y1="${fmt(yOf(0))}" x2="${fmt(padL + plotW)}" y2="${fmt(yOf(0))}"/>`,
  );

  steps.forEach((s, idx) => {
    const x = padL + idx * stepW + stepW * 0.18;
    const w = Math.max(6, stepW * 0.64);
    const y1 = yOf(Math.max(s.start, s.end));
    const y2 = yOf(Math.min(s.start, s.end));
    const color =
      s.role === "total" || s.role === "subtotal" || s.role === "start"
        ? seriesColor(spec, 0)
        : s.raw >= 0
          ? seriesColor(spec, 2)
          : seriesColor(spec, 4);
    const tip = `${s.label}: ${formatValue(valField, s.raw)}`;
    parts.push(
      `<rect x="${fmt(x)}" y="${fmt(y1)}" width="${fmt(w)}" height="${fmt(Math.max(2, y2 - y1))}" rx="3" fill="${color}"><title>${escapeHtml(tip)}</title></rect>`,
    );
    parts.push(
      `<text class="cp-axis" x="${fmt(padL + idx * stepW + stepW / 2)}" y="${fmt(H - 14)}" text-anchor="middle">${escapeHtml(truncateLabel(s.label, 12))}</text>`,
    );
  });

  return `<svg class="cp-svg" role="img" aria-label="${escapeHtml(spec.title)}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
}

function renderHeatmapChart(dataset: ChartDataset, spec: HeatmapSpec): string {
  const fields = fieldMap(dataset);
  const xField = fields.get(spec.x);
  const yField = fields.get(spec.y);
  const valField = fields.get(spec.value);
  if (!xField || !yField || !valField) return "";

  const xs: string[] = [];
  const ys: string[] = [];
  const cells = new Map<string, number>();
  for (const row of dataset.rows) {
    const xv = row[xField.id];
    const yv = row[yField.id];
    const num = toPlotNumber(valField, row[valField.id]);
    if (xv === null || yv === null || num === null) continue;
    const xl = formatValue(xField, xv);
    const yl = formatValue(yField, yv);
    if (!xs.includes(xl)) xs.push(xl);
    if (!ys.includes(yl)) ys.push(yl);
    cells.set(`${xl}\0${yl}`, num);
  }
  if (xs.length === 0 || ys.length === 0) return `<div class="cp-empty">No heatmap cells.</div>`;

  const nums = [...cells.values()];
  const minVal = Math.min(...nums);
  const maxVal = Math.max(...nums);
  const span = maxVal === minVal ? 1 : maxVal - minVal;

  const W = 640;
  const padL = 112;
  const padR = 16;
  const padT = 16;
  const padB = 40;
  const cellW = (W - padL - padR) / xs.length;
  const cellH = Math.max(22, Math.min(44, 240 / ys.length));
  const H = padT + ys.length * cellH + padB;
  const baseColor = seriesColor(spec, 0);
  const negColor = seriesColor(spec, 4);
  const parts: string[] = [];

  ys.forEach((yl, yi) => {
    const y = padT + yi * cellH;
    parts.push(
      `<text class="cp-axis" x="${fmt(padL - 8)}" y="${fmt(y + cellH / 2 + 4)}" text-anchor="end">${escapeHtml(truncateLabel(yl, 14))}</text>`,
    );
    xs.forEach((xl, xi) => {
      const x = padL + xi * cellW;
      const val = cells.get(`${xl}\0${yl}`);
      if (val === undefined) return;
      const opacity =
        spec.scale === "diverging"
          ? Math.max(
              0.15,
              Math.min(1, Math.abs(val) / Math.max(Math.abs(minVal), Math.abs(maxVal), 1)),
            )
          : Math.max(0.15, Math.min(1, 0.15 + ((val - minVal) / span) * 0.85));
      const fill = spec.scale === "diverging" && val < 0 ? negColor : baseColor;
      const tip = `${xl} × ${yl}: ${formatValue(valField, val)}`;
      parts.push(
        `<rect x="${fmt(x + 1)}" y="${fmt(y + 1)}" width="${fmt(Math.max(2, cellW - 2))}" height="${fmt(Math.max(2, cellH - 2))}" rx="3" fill="${fill}" fill-opacity="${opacity.toFixed(2)}"><title>${escapeHtml(tip)}</title></rect>`,
      );
    });
  });

  xs.forEach((xl, xi) => {
    parts.push(
      `<text class="cp-axis" x="${fmt(padL + xi * cellW + cellW / 2)}" y="${fmt(H - 14)}" text-anchor="middle">${escapeHtml(truncateLabel(xl, 10))}</text>`,
    );
  });

  return `<svg class="cp-svg" role="img" aria-label="${escapeHtml(spec.title)}" viewBox="0 0 ${W} ${H}">${parts.join("")}</svg>`;
}

const STYLES = `
:root{
  --bg:#ffffff;--surface:#faf8fc;--border:#e5e1ee;--fg:#181423;--muted:#635c75;
  --cp-1:#7c5cff;--cp-2:#3b82f6;--cp-3:#10b981;--cp-4:#f59e0b;--cp-5:#ef4444;--cp-6:#8b5cf6;
  --cp-7:#06b6d4;--cp-8:#14b8a6;--cp-9:#84cc16;--cp-10:#f97316;--cp-11:#ec4899;--cp-12:#6366f1;
}
@media(prefers-color-scheme:dark){
  :root:not([data-theme="light"]){--bg:#12101a;--surface:#1a1726;--border:#2d2840;--fg:#f4f2fa;--muted:#a49db8;}
}
:root[data-theme="dark"]{--bg:#12101a;--surface:#1a1726;--border:#2d2840;--fg:#f4f2fa;--muted:#a49db8;}
:root[data-theme="light"]{--bg:#ffffff;--surface:#faf8fc;--border:#e5e1ee;--fg:#181423;--muted:#635c75;}
*{box-sizing:border-box}
body{margin:0;padding:12px;font:14px/1.45 ui-sans-serif,system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--fg)}
.cp-card{margin:0;padding:16px;border:1px solid var(--border);border-radius:12px;background:var(--surface)}
.cp-header{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:12px}
.cp-titles h1{margin:0;font-size:16px;font-weight:600;line-height:1.3}
.cp-desc{margin:4px 0 0;font-size:13px;color:var(--muted)}
.cp-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.cp-toggle{display:inline-flex;border:1px solid var(--border);border-radius:8px;overflow:hidden;background:var(--bg)}
.cp-btn{border:0;background:transparent;color:var(--muted);padding:5px 10px;font:inherit;font-size:12px;font-weight:500;cursor:pointer}
.cp-btn[aria-pressed="true"]{background:var(--cp-1);color:#fff}
.cp-badge{font-size:11px;padding:3px 8px;border-radius:999px;border:1px solid var(--border);color:var(--muted);background:var(--bg)}
.cp-insights{list-style:none;margin:0 0 12px;padding:0;display:flex;flex-wrap:wrap;gap:8px}
.cp-pill{display:inline-flex;align-items:baseline;gap:6px;padding:4px 10px;border-radius:999px;border:1px solid var(--border);background:var(--bg);font-size:12px}
.cp-pill[data-severity="positive"]{border-color:#10b98166}
.cp-pill[data-severity="negative"]{border-color:#ef444466}
.cp-pill[data-severity="caution"]{border-color:#f59e0b66}
.cp-pill-label{color:var(--muted)}
.cp-pill-value{font-weight:600}
.cp-pill-detail{color:var(--muted);font-size:11px}
.cp-warnings{margin:0 0 12px;padding:8px 12px 8px 26px;border-radius:8px;border:1px solid #f59e0b55;background:#f59e0b14;font-size:12px}
.cp-legend{display:flex;flex-wrap:wrap;gap:12px;margin-bottom:8px;font-size:12px;color:var(--muted)}
.cp-legend-item{display:inline-flex;align-items:center;gap:6px}
.cp-swatch{width:10px;height:10px;border-radius:3px;display:inline-block}
.cp-svg{width:100%;height:auto;display:block}
.cp-grid{stroke:var(--border);stroke-width:1}
.cp-zero{stroke:var(--muted);stroke-width:1.25}
.cp-axis{fill:var(--muted);font-size:11px}
.cp-axis-title{fill:var(--fg);font-weight:600}
.cp-donut-total{fill:var(--fg);font-size:18px;font-weight:600}
.cp-kpi{padding:20px 8px;display:flex;flex-direction:column;gap:8px}
.cp-kpi-label{font-size:13px;color:var(--muted)}
.cp-kpi-value{font-size:32px;font-weight:700;letter-spacing:-0.02em}
.cp-spark{width:240px;height:56px}
.cp-empty{padding:24px;text-align:center;color:var(--muted);font-size:13px}
.cp-table-wrap{overflow:auto;max-height:360px;border:1px solid var(--border);border-radius:8px;background:var(--bg)}
.cp-table{width:100%;border-collapse:collapse;font-size:12.5px}
.cp-table caption{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}
.cp-table th,.cp-table td{padding:7px 10px;border-bottom:1px solid var(--border);text-align:left;white-space:nowrap}
.cp-table th{position:sticky;top:0;background:var(--surface);font-weight:600;color:var(--muted)}
.cp-table .cp-num{text-align:right;font-variant-numeric:tabular-nums}
.cp-empty-cell{text-align:center;color:var(--muted);padding:16px}
.cp-footer{margin-top:12px;display:flex;flex-wrap:wrap;gap:6px;font-size:11.5px;color:var(--muted)}
`;
