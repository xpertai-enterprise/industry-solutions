import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function startPreviewHost(options) {
  const configPath = resolve(options.configPath)
  const config = (await import(pathToFileURL(configPath).href)).default
  const requireFromConfig = createRequire(configPath)
  const sdkPath = config.pluginSdkModule ?? requireFromConfig.resolve('@xpert-ai/plugin-sdk')
  const { renderRemoteReactIframeHtml } = await import(pathToFileURL(sdkPath).href)
  const [reactUmd, reactDomUmd] = await Promise.all([
    readPackageFile(requireFromConfig, 'react', 'umd/react.production.min.js'),
    readPackageFile(requireFromConfig, 'react-dom', 'umd/react-dom.production.min.js')
  ])
  const views = config.views ?? { [config.hostContext.manifest.key]: { component: config.component, hostContext: config.hostContext } }
  const components = new Map(await Promise.all(Object.entries(views).map(async ([key, view]) => {
    const [appScript, appCss] = await Promise.all([readFile(join(view.component.root, 'app.js'), 'utf8'), readFile(join(view.component.root, 'app.css'), 'utf8')])
    return [key, renderRemoteReactIframeHtml({ title: config.title, lang: view.hostContext.locale ?? 'en-US', reactUmd, reactDomUmd, appCss, appScript })]
  })))
  const state = structuredClone(config.state ?? {})
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      if (request.method === 'GET' && url.pathname === '/') {
        return send(response, 200, 'text/html; charset=utf-8', hostHtml(config, views))
      }
      if (request.method === 'GET' && url.pathname === '/component') {
        const key = url.searchParams.get('view') ?? config.hostContext.manifest.key
        if (!components.has(key)) return json(response, 404, { error: 'Unknown preview view' })
        return send(response, 200, 'text/html; charset=utf-8', components.get(key))
      }
      if (request.method === 'GET' && url.pathname === '/__xpert/remote-view-preview/state') {
        return json(response, 200, state)
      }
      if (request.method === 'POST' && url.pathname === '/__xpert/remote-view-preview/request') {
        const message = await readJson(request)
        const result = await config.handleRequest(message, { state, config })
        return json(response, 200, result ?? {})
      }
      if (request.method === 'POST' && url.pathname === '/__xpert/remote-view-preview/event') {
        const message = await readJson(request)
        await config.handleEvent?.(message, { state, config })
        return json(response, 200, { success: true })
      }
      return json(response, 404, { error: 'Not found' })
    } catch (error) {
      return json(response, 500, { error: error instanceof Error ? error.message : String(error) })
    }
  })
  const host = options.host ?? '127.0.0.1'
  const port = Number.isInteger(options.port) ? options.port : 0
  await new Promise((resolvePromise, reject) => {
    server.once('error', reject)
    server.listen(port, host, resolvePromise)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Preview host address is unavailable')
  return {
    server,
    state,
    url: `http://${host}:${address.port}`,
    close: () => new Promise((resolvePromise, reject) => {
      server.close((error) => error ? reject(error) : resolvePromise())
    })
  }
}

function hostHtml(config, views) {
  const init = {
    channel: 'xpertai.remote_component',
    protocolVersion: 1,
    instanceId: config.instanceId,
    type: 'init',
    locale: config.hostContext.locale,
    theme: config.hostContext.theme,
    payload: config.hostContext.payload,
    manifest: config.hostContext.manifest,
    initialQuery: config.hostContext.initialQuery
  }
  return `<!doctype html>
<html lang="${escapeHtml(config.hostContext.locale ?? 'en-US')}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(config.title)}</title>
<style>html,body{margin:0;min-height:100%;background:#eef2f6}iframe{display:block;width:100%;min-height:${config.viewportBound ? '100dvh;height:100dvh' : '900px'};border:0;background:#fff}</style></head>
<body><iframe id="remote" title="${escapeHtml(config.title)}"></iframe>
<script>
const channel='xpertai.remote_component',version=1,instanceId=${JSON.stringify(config.instanceId)};
const frame=document.getElementById('remote'),init=${JSON.stringify(init)};
const views=${JSON.stringify(Object.fromEntries(Object.entries(views).map(([key, view]) => [key, view.hostContext])))},navigationEnabled=${Boolean(config.views)};
const themePresets=${JSON.stringify(config.themePresets ?? {})};
let currentView='';
function initialize(){
  const url=new URL(location.href),key=url.searchParams.get('view')||${JSON.stringify(config.hostContext.manifest.key)};
  if(!Object.hasOwn(views,key))throw new Error('Unknown preview view');
  Object.assign(init,views[key]);
  init.initialQuery=structuredClone(views[key].initialQuery||{});
  if(url.searchParams.has('selectionId'))init.initialQuery.selectionId=url.searchParams.get('selectionId');
  init.initialQuery.parameters={...init.initialQuery.parameters};
  for(const [name,value] of url.searchParams)if(name.startsWith('param.'))init.initialQuery.parameters[name.slice(6)]=value;
  if(url.searchParams.get('locale'))init.locale=url.searchParams.get('locale');
  if(url.searchParams.get('theme')){const mode=url.searchParams.get('theme')==='dark'?'dark':'light';init.theme=themePresets[mode]||{...init.theme,mode}};
  if(currentView!==key){currentView=key;frame.src='/component?view='+encodeURIComponent(key)}else frame.contentWindow.postMessage(init,location.origin);
}
window.addEventListener('popstate',initialize);
initialize();
window.XpertRemoteViewPreview={emitHostEvent(event){frame.contentWindow.postMessage({...event,channel,protocolVersion:version,instanceId},'*')}};
window.addEventListener('message',async(event)=>{
  if(event.source!==frame.contentWindow||!event.data||event.data.channel!==channel||event.data.protocolVersion!==version)return;
  const message=event.data;
  if(message.type==='ready'){frame.contentWindow.postMessage(init,'*');return}
  if(message.type==='resize'){if(!${Boolean(config.viewportBound)}&&Number.isFinite(message.height))frame.style.height=Math.max(720,message.height)+'px';await fetch('/__xpert/remote-view-preview/event',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(serializable(message))});return}
  if(!message.requestId)return;
  try{
    const response=await fetch('/__xpert/remote-view-preview/request',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(serializable({...message,viewKey:currentView}))});
    const result=await response.json();
    if(!response.ok||result.error)throw new Error(result.error||'Preview request failed');
    frame.contentWindow.postMessage({channel,protocolVersion:version,instanceId,requestId:message.requestId,type:'response',...result},'*');
    if(navigationEnabled&&message.commandKey==='workbench.navigation.open'&&result.success!==false&&result.result?.success!==false){
      const payload=message.payload;
      if(payload?.target!=='workbench.view'||!Object.hasOwn(views,payload.viewKey))return;
      const url=new URL(location.href);
      for(const key of [...url.searchParams.keys()])if(key.startsWith('param.')||key==='selectionId')url.searchParams.delete(key);
      url.searchParams.set('view',payload.viewKey);
      if(payload.selectionId)url.searchParams.set('selectionId',payload.selectionId);
      for(const [key,value] of Object.entries(payload.parameters||{}))if(value!==undefined&&value!==null)url.searchParams.set('param.'+key,String(value));
      if(url.href!==location.href)history.pushState(null,'',url);
      initialize();
    }
  }catch(error){
    frame.contentWindow.postMessage({channel,protocolVersion:version,instanceId,requestId:message.requestId,type:'error',message:error.message},'*');
  }
});
function serializable(value){
  if(value instanceof ArrayBuffer)return {byteLength:value.byteLength};
  if(Array.isArray(value))return value.map(serializable);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,serializable(item)]));
  return value;
}
</script></body></html>`
}

async function readPackageFile(requireFromConfig, packageName, file) {
  const packageJson = requireFromConfig.resolve(`${packageName}/package.json`)
  return readFile(join(dirname(packageJson), file), 'utf8')
}

async function readJson(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
}

function send(response, status, contentType, body) {
  response.writeHead(status, {
    'content-type': contentType,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff'
  })
  response.end(body)
}

function json(response, status, body) {
  send(response, status, 'application/json; charset=utf-8', JSON.stringify(body))
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character])
}
