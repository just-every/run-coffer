import { today, type Context, type Row } from '../db'
import { settings } from '../settings'
import { fundraiserResources, teamAccessState, type ReadResource } from '../team-access'
import { box, e, form, money, page, select, shortDate } from './common'
import { quickLog } from './donor-depth'

export async function teamAccessPage(c:Context) {
 const state=await teamAccessState(c)
 return box('Member access',`<p>Read-only members can view ordinary records and nonconfidential timelines. Fundraisers can view constituents and opportunities and log calls in their assigned portfolios.</p>
  ${state.people.length?state.people.map(p=>box(p.name,form('team.access',
   select('Coffer access','mode',[['native','Native member access'],['read-only','Read-only'],['fundraiser','Portfolio-scoped fundraiser']],
    p.fundraiser?'fundraiser':p.read_only?'read-only':'native')+
   `<fieldset><legend>Fundraiser portfolios</legend>${state.portfolios.length?state.portfolios.map(portfolio=>
    `<label><input type="checkbox" name="portfolioIds" value="${e(portfolio.id)}"${p.portfolioIds.includes(portfolio.id)?' checked':''}>${e(portfolio.name)}</label>`
   ).join(''):'<p><a href="/app/portfolios">Create a portfolio</a> before assigning fundraiser access.</p>'}</fieldset>`,
   'Save member access',{operatorId:p.id,operatorVersion:p.operator_version,version:p.version}))).join(''):'<p>No active native members.</p>'}`)
}
const labels:Record<ReadResource,string>={donors:'Constituents',gifts:'Gifts',pledges:'Pledges',tasks:'Tasks',opportunities:'Opportunities',interactions:'Timeline'}
const fieldNames:Record<string,string>={email:'Email',phone:'Phone',address_line1:'Street address',address_line2:'Address line 2',city:'City',region:'State or region',postal_code:'Postal code',country:'Country',constituent_status:'Constituent status',received_on:'Gift date',amount_cents:'Amount',method:'Payment method',fund:'Fund',kind:'Ledger entry',due_by:'Pledge due',pledged_on:'Pledged on',due_on:'Due date',status:'Task status',owner_name:'Assigned to',stage:'Stage',ask_amount_cents:'Ask amount',expected_close_on:'Expected close',next_step:'Next step'}
export async function restrictedPage(c:Context,resource:ReadResource,result:Row,url:URL) {
 const actor=c.actor,fundraiser=actor.teamAccess?.fundraiser
 const rows=result.data instanceof Array?result.data:[result.data]
 const links=(fundraiser?fundraiserResources:['donors','gifts','pledges','tasks','opportunities'] as const)
  .map(r=>`<a href="/app/${r}">${labels[r]}</a>`).join(' · ')
 const content=rows.map((r:Row)=>`<li><strong><a href="/app/${resource}/${encodeURIComponent(r.id)}">${e(r.name??r.label??r.reason??r.donor_name)}</a></strong>
  ${resource!=='donors'&&r.donor_id?`<p><a href="/app/donors/${encodeURIComponent(r.donor_id)}">${e(r.donor_name)}</a></p>`:''}
  ${Object.entries(r).filter(([k])=>Object.hasOwn(fieldNames,k)).map(([k,v])=>`<div>${fieldNames[k]}: ${e(k.endsWith('_cents')?money(Number(v)):k.endsWith('_on')||k==='due_by'?shortDate(v):v??'—')}</div>`).join('')}</li>`).join('')
 const timeline=result.timeline?`<section class="card" id="timeline"><h2>Nonconfidential timeline</h2><ul class="list">${result.timeline.map((r:Row)=>`<li>${e(r.occurred_on)} · ${e(r.kind)}<p>${e(r.body)}</p></li>`).join('')}</ul></section>`:''
 const call=fundraiser&&resource==='donors'&&result.timeline
  ? quickLog(result.data.id,actor.name,today((await settings(c)).timezone,new Date(c.now)),'call') : ''
 const next=new URLSearchParams(url.search)
 if(result.page?.next)next.set('after',result.page.next)
 return page(labels[resource],`<p role="status">${fundraiser?'Fundraiser · Assigned portfolios':'Read-only access'}</p><p>${links}</p>${box(labels[resource],`<ul class="list">${content||'<li>No current records.</li>'}</ul>`)}${call}${timeline}${result.page?.next?`<p><a href="?${e(next.toString())}">Next page</a></p>`:''}`,actor,200,url.pathname)
}
