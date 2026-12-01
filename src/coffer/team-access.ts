import { requireRole, type Actor } from './auth'
import { all, choice, commit, commitResults, event, fail, guard, id, integer, sql, type Context, type Row } from './db'
import { fundraiserPortfolio } from './portfolios'

type TeamMember = {id:string;name:string;operator_version:number;read_only:number;fundraiser:number;version:number;portfolio_ids:string}

export async function teamAccessState(c: Context) {
 requireRole(c.actor, ['owner','admin'], 'manage team access')
 const [people,portfolios]=await Promise.all([
  all<TeamMember>(c,`SELECT o.id,o.display_name AS name,o.version AS operator_version,
   COALESCE(t.read_only,0) AS read_only,COALESCE(t.fundraiser,0) AS fundraiser,COALESCE(t.version,0) AS version,
   (SELECT json_group_array(a.portfolio_id) FROM cf_team_access_portfolios a WHERE a.operator_id=o.id) AS portfolio_ids
   FROM oa_operators o LEFT JOIN cf_team_access t ON t.operator_id=o.id
   WHERE o.status='active' AND o.role='member' ORDER BY lower(o.display_name),o.id`),
  all<{id:string;name:string}>(c,'SELECT id,name FROM cf_portfolios ORDER BY lower(name),id'),
 ])
 return {people:people.map(({portfolio_ids,...p})=>({...p,portfolioIds:JSON.parse(portfolio_ids) as string[]})),portfolios}
}

export async function teamAccessCommand(c: Context, command: string, p: Row): Promise<Row|undefined> {
 if(command!=='team.access')return
 requireRole(c.actor,['owner','admin'],'manage team access')
 if(c.actor.apiKey)fail('SESSION_REQUIRED','Use your native session to manage team access.',403)
 const operatorId=id(p.operatorId,'Member'),version=integer(Number(p.version),'Access version'),
  operatorVersion=integer(Number(p.operatorVersion),'Account version',1)
 const mode=p.mode===undefined
  ? (choice(String(p.readOnly),['0','1'],'member access')==='1'?'read-only':'native')
  : choice(p.mode,['native','read-only','fundraiser'],'member access')
 const readOnly=mode==='read-only',fundraiser=mode==='fundraiser'
 if(fundraiser&&(!Array.isArray(p.portfolioIds)||!p.portfolioIds.length))fail('INPUT','Choose at least one portfolio for the fundraiser.',400)
 const portfolioIds=fundraiser?[...new Set<string>(p.portfolioIds.map((value:unknown)=>id(value,'Portfolio')))]:[]
 const selection=JSON.stringify(portfolioIds)
 await commit(c,[
  guard("EXISTS(SELECT 1 FROM oa_operators WHERE id=? AND status='active' AND role='member' AND version=?)",
   'TEAM_CHANGED','Choose a current active native member.',operatorId,operatorVersion),
  guard('COALESCE((SELECT version FROM cf_team_access WHERE operator_id=?),0)=?',
   'VERSION','This access changed. Refresh before saving.',operatorId,version),
  guard('NOT EXISTS(SELECT 1 FROM json_each(?) j WHERE NOT EXISTS(SELECT 1 FROM cf_portfolios WHERE id=j.value))',
   'PORTFOLIO_CHANGED','Choose current portfolios.',selection),
  sql(`INSERT INTO cf_team_access(operator_id,read_only,version,updated_at,updated_by,fundraiser) VALUES(?,?,?,?,?,?)
   ON CONFLICT(operator_id) DO UPDATE SET read_only=excluded.read_only,version=excluded.version,
   updated_at=excluded.updated_at,updated_by=excluded.updated_by,fundraiser=excluded.fundraiser`,
   operatorId,readOnly?1:0,version+1,c.now,c.actor.id,fundraiser?1:0),
  sql('DELETE FROM cf_team_access_portfolios WHERE operator_id=?',operatorId),
  sql('INSERT INTO cf_team_access_portfolios(operator_id,portfolio_id) SELECT ?,value FROM json_each(?)',operatorId,selection),
  event(c,command,'team_access',operatorId,null,{readOnly,mode,portfolioIds,version:version+1}),
 ])
 return {operatorId,readOnly,mode,portfolioIds,version:version+1}
}

const live="d.erased_at IS NULL AND NOT EXISTS(SELECT 1 FROM cf_donor_merges m WHERE m.donor_id=d.id)"
const resources={
 donors:{table:'cf_donors',columns:'r.id,r.version,r.name,r.email,r.phone,r.address_line1,r.address_line2,r.city,r.region,r.postal_code,r.country,r.constituent_status',parent:'id'},
 gifts:{table:'cf_contribution_ledger',columns:'r.id,r.donor_id,r.received_on,r.amount_cents,r.method,r.fund,r.kind,r.reverses',parent:'donor_id'},
 pledges:{table:'cf_pledges',columns:'r.id,r.donor_id,r.amount_cents,r.pledged_on,r.due_by,r.fund',parent:'donor_id'},
 tasks:{table:'cf_call_tasks',columns:'r.id,r.donor_id,r.reason,r.owner_id,(SELECT display_name FROM oa_operators WHERE id=r.owner_id) AS owner_name,r.due_on,r.status,r.version',parent:'donor_id'},
 opportunities:{table:'cf_prospects',columns:'r.id,r.donor_id,r.label,r.stage,r.owner_id,(SELECT display_name FROM oa_operators WHERE id=r.owner_id) AS owner_name,r.ask_amount_cents,r.expected_close_on,r.next_step,r.version',parent:'donor_id'},
 interactions:{table:'cf_interactions',columns:'r.id,r.donor_id,r.kind,r.occurred_on,r.who,r.notes,r.next_step',parent:'donor_id'},
} as const
export type ReadResource=keyof typeof resources
export const fundraiserResources=['donors','opportunities'] as const
export const restrictedRefusal=(actor:Actor)=>actor.teamAccess?.fundraiser
 ? fail('PORTFOLIO_ACCESS','Your fundraiser access covers constituents, opportunities and call logging in your assigned portfolios.',403)
 : fail('READ_ONLY','Your Coffer access is read-only. Ask an owner or admin to change it.',403)

/** An explicit projection: no document, confidential note, research, provider
 * identifier, export, or preparation service is invoked by a restricted read. */
export async function restrictedRecords(c:Context,resource:string,url:URL,recordId?:string):Promise<Row> {
 const fundraiser=c.actor.teamAccess?.fundraiser
 if(!Object.hasOwn(resources,resource)||fundraiser&&!fundraiserResources.some(r=>r===resource))return restrictedRefusal(c.actor)
 const def=resources[resource as ReadResource],limit=integer(Number(url.searchParams.get('limit')??50),'Limit',1,50),
  after=url.searchParams.get('after')??'',donorId=url.searchParams.get('donorId'),q=url.searchParams.get('q')??''
 const scope=fundraiser?`AND ${fundraiserPortfolio}`:''
 const scopeParams=fundraiser?[c.actor.id]:[]
 const records=sql(`SELECT ${def.columns},d.name AS donor_name FROM ${def.table} r
  JOIN cf_donors d ON d.id=r.${def.parent} WHERE ${live}
  ${scope} AND (? IS NULL OR d.id=?) AND r.id${recordId?'=':'>'}? AND (?='' OR d.name LIKE ?)
  ORDER BY r.id LIMIT ?`,...scopeParams,donorId,donorId,recordId??after,q,'%'+q+'%',recordId?1:limit+1)
 const timeline=resource==='donors'&&recordId?[sql(`SELECT id,kind,occurred_on,body FROM (
   SELECT id,kind,occurred_on,body,donor_id,recorded_at FROM cf_donor_notes WHERE donor_id=? AND confidential=0
   UNION ALL SELECT id,kind,occurred_on,notes AS body,donor_id,recorded_at FROM cf_interactions WHERE donor_id=?
  ) t WHERE EXISTS(SELECT 1 FROM cf_donors d WHERE d.id=t.donor_id AND ${live} ${scope})
  ORDER BY occurred_on DESC,recorded_at DESC,id LIMIT 50`,recordId,recordId,...scopeParams)]:[]
 // Audit only records the caller could read in this same authorization snapshot.
 const visibleRecord=recordId?sql(`EXISTS (${records.sql})`,...records.params):undefined
 const audit=event(c,'team.read',resource,recordId??'list',resource==='donors'?recordId??null:null,{},'cf_access_events',visibleRecord)
 const results=await commitResults(c,[records,...timeline,audit])
 const rows=results![1].results as Row[]
 if(recordId&&!rows.length)fail('NOT_FOUND','That current record is unavailable.',404)
 const result:Row=recordId?{data:rows[0]}:{data:rows.slice(0,limit),page:{next:rows.length>limit?rows[limit-1].id:null}}
 if(timeline.length)result.timeline=results![2].results
 return result
}

/** Every unlisted route, including GET routes with effects, fails closed. */
export async function restrictedRead(c:Context,request:Request):Promise<{resource:ReadResource;result:Row}> {
 if(request.method!=='GET')return restrictedRefusal(c.actor)
 const url=new URL(request.url),path=url.pathname
 const aliases:Record<string,ReadResource>={'/app':'donors','/app/calls':'tasks','/app/pipeline':'opportunities',
  '/api/coffer/prospects':'opportunities','/api/coffer/tasks':'tasks'}
 const match=path.match(/^\/(?:app|api\/coffer)\/(donors|gifts|pledges|tasks|opportunities)(?:\/([^/]+))?$/)
 const resource=(path==='/api/coffer/pipeline'&&c.actor.teamAccess?.fundraiser?'opportunities':aliases[path])??match?.[1]
 if(!resource)return restrictedRefusal(c.actor)
 const result=await restrictedRecords(c,resource,url,match?.[2]?decodeURIComponent(match[2]):undefined)
 return {resource:resource as ReadResource,result}
}
