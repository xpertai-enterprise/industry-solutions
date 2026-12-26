import type { PluginMarketplaceContribution } from '@xpert-ai/contracts'
import { bindings, roleKeys } from './capabilities.js'
import { jobRoles } from './job-roles.js'
import { TITLE, DESCRIPTION, ICON } from './workbench.js'

export const financeApp = {
 type:'app',name:'finance',displayName:TITLE,description:DESCRIPTION,icon:ICON,appRoles:jobRoles,
 projectPipelines:{
   scenarios:[
     {
       sopKey:'finance.month_close@1',
       title:{zh_Hans:'月度财务结账 · 协作账',en_US:'Monthly financial close · shared ledger'},
       launchAssistant:{primary:true,viewKey:'finance__finance-workbench'},
       targets:[{contributionKey:'finance',templateRef:'finance.month_close@1.0.0'}]
     },
     {
       sopKey:'finance.month_close_solo@1',
       title:{zh_Hans:'月度财务结账 · 小微企业单人模式',en_US:'Monthly financial close · solo small business'},
       launchAssistant:{memberKey:'solo',viewKey:'finance__finance-workbench'},
       targets:[{contributionKey:'finance',templateRef:'finance.month_close_solo@1.0.0'}]
     }
   ],
   entrypoints:[
     {assistant:{primary:true},projectTypeKey:'general-ledger',sopKeys:['finance.month_close@1']},
     {assistant:{memberKey:'solo'},projectTypeKey:'general-ledger',sopKeys:['finance.month_close_solo@1']}
   ]
 },
 projectTypes:[{key:'general-ledger',title:{zh_Hans:'月度财务结账',en_US:'Monthly financial close'},icon:ICON,binding:{kind:'project'}}],
 appConfig:{
   scope:'organization',assistantTemplateKey:'finance-director',
   assistantSuite:{
     version:'1',
     coordinatorAgentKey:bindings.director.agent,
     coordinatorRoleKeys:roleKeys.filter(k=>k!=='director'),
     roles:roleKeys.filter(k=>k!=='director').map(k=>({
       key:k,templateKey:'finance-'+k,primaryAgentKey:bindings[k].agent,title:jobRoles.find(r=>r.key===k)!.title
     })),
     standaloneAssistants:[{
       key:'solo',
       templateKey:'finance-solo',
       primaryAgentKey:bindings.solo.agent,
       title:jobRoles.find(r=>r.key==='solo')!.title
     }]
   },
   workspace:{mode:'dedicated',name:TITLE,description:DESCRIPTION,sharing:'organization'},
   knowledgebases:[],modelRequirements:{primary:true}
 }
} satisfies PluginMarketplaceContribution
