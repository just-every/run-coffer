import { all, fail, object, text, type Context } from '../db'
import type { Definition } from './definition'

function campaignFilters(d: Definition) {
 return d.recordType==='gifts'
  ?d.filters.filter(f=>f.field==='campaign_id'&&(f.operator==='eq'||f.operator==='neq'))
  :[]
}

export async function exportCampaignSlugs(c: Context,d: Definition) {
 const ids=campaignFilters(d).map(f=>f.value)
 if(!ids.length)return {}
 const rows=await all<{id:string;slug:string}>(c,'SELECT id,slug FROM cf_campaigns WHERE id IN (SELECT value FROM json_each(?))',JSON.stringify(ids))
 return rows.length?{campaignSlugs:Object.fromEntries(rows.map(({id,slug})=>[id,slug]))}:{}
}

export async function importCampaignFilters(c: Context,d: Definition,source: unknown): Promise<Definition> {
 if(source===undefined)return d
 const slugs=object(source,'Campaign page addresses')
 const references=campaignFilters(d).filter(f=>Object.hasOwn(slugs,f.value))
 if(!references.length)return d
 const requested=new Map(references.map(f=>[f,text(slugs[f.value],'Campaign page address',80)]))
 const rows=await all<{id:string;slug:string}>(c,'SELECT id,slug FROM cf_campaigns WHERE slug IN (SELECT value FROM json_each(?))',JSON.stringify([...requested.values()]))
 const localIds=new Map(rows.map(({id,slug})=>[slug,id]))
 const filters=d.filters.map(f=>{
  const slug=requested.get(f)
  if(!slug)return f
  const value=localIds.get(slug)
  if(!value)fail('REPORT_CAMPAIGN_MISSING',`Create a campaign with the page address "${slug}" before importing this report.`,400)
  return {...f,value}
 })
 return {...d,filters}
}
