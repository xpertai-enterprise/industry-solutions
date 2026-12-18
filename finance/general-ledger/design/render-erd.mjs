// Optional docs tool. Resolve mermaid 11 and playwright from the caller's Node toolchain.
import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
const require = createRequire(import.meta.url)
const {chromium} = require('playwright')
const here = dirname(fileURLToPath(import.meta.url))
const linked = process.argv.includes('--linked')
const markdown = await readFile(join(here,linked ? '11-connected-ledger.md' : '05-domain.md'),'utf8')
const diagrams = [...markdown.matchAll(/!\[([^\]]+)\]\((diagrams\/[\w-]+\.svg)\)\s*<details>[\s\S]*?`{3}mermaid\n([\s\S]*?)\n`{3}/g)]
if (diagrams.length !== (linked ? 2 : 5)) throw Error('Unexpected diagram count')
const browser = await chromium.launch({headless:true})
try {
 const page = await browser.newPage({offline:true,viewport:{width:1700,height:1100}})
 await page.addScriptTag({path:join(dirname(require.resolve('mermaid')),'mermaid.min.js')})
 await page.evaluate(()=>mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:'base',fontFamily:'system-ui, PingFang SC, sans-serif',themeVariables:{primaryColor:'#e9f6f3',primaryTextColor:'#123838',primaryBorderColor:'#34776f',lineColor:'#4c6875',tertiaryColor:'#eef4f6',edgeLabelBackground:'#ffffff',fontSize:'15px'},er:{useMaxWidth:false,nodeSpacing:45,rankSpacing:64}}))
 for(const [i,[,title,target,source]] of diagrams.entries()){
  const svg = await page.evaluate(async ({source,title,i})=>{
    const {svg}=await mermaid.render('financeER'+i,source)
    const xml=new DOMParser().parseFromString(svg,'image/svg+xml')
    const root=xml.documentElement
    if(root.localName!=='svg')throw Error(root.textContent.slice(0,140))
    root.setAttribute('aria-label',title)
    root.style.backgroundColor='#ffffff'
    return new XMLSerializer().serializeToString(root)
  },{source,title,i})
  await writeFile(join(here,target),svg+'\n')
  console.log(target,svg.match(/viewBox="[^"]+"/)?.[0])
 }
} finally {await browser.close()}
