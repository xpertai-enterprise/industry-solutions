import type { PluginMarketplaceContribution } from '@xpert-ai/contracts'
import { bindings, roleKeys } from './capabilities.js'
import { jobRoles } from './job-roles.js'
import { TITLE, DESCRIPTION, ICON } from './workbench.js'

export const financeApp = {
 type:'app',name:'finance',displayName:TITLE,description:DESCRIPTION,icon:ICON,appRoles:jobRoles,
 projectTypes:[{key:'general-ledger',title:{zh_Hans:'月度财务结账',en_US:'Monthly financial close'},icon:ICON,binding:{kind:'project'}}],
 appConfig:{
   scope:'organization',assistantTemplateKey:'finance-director',
   assistantSuite:{version:'1',coordinatorAgentKey:bindings.director.agent,coordinatorRoleKeys:roleKeys.filter(k=>k!=='director'),roles:roleKeys.filter(k=>k!=='director').map(k=>({
     key:k,templateKey:'finance-'+k,primaryAgentKey:bindings[k].agent,title:jobRoles.find(r=>r.key===k)!.title
   }))},
   workspace:{mode:'dedicated',name:TITLE,description:DESCRIPTION,sharing:'organization'},
   knowledgebases:[],modelRequirements:{primary:true}
 }
} satisfies PluginMarketplaceContribution
