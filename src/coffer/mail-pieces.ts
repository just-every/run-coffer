import { mailContactRows } from './mail-contacts'
import { all, choice, guard, newId, sql, today, type Context, type Row, type Stmt } from './db'
import { householdState } from './households'
import { computedHouseholdNames, householdDefaults } from './household-names'
import { settings } from './settings'
import { usd } from './money'

// Older stored pieces may still name a contact erased before piece cleanup.
export const appealPieceContactExists = `(json_extract(cf_appeal_pieces.names,'$._attention') IS NULL OR EXISTS(
 SELECT 1 FROM cf_donors d WHERE d.id=json_extract(cf_appeal_pieces.names,'$._attention') AND d.erased_at IS NULL))`
export const appealPieces = (c: {db: D1Database}, appealId: string) =>
 all(c, `SELECT * FROM cf_appeal_pieces WHERE appeal_id=? AND ${appealPieceContactExists} ORDER BY name,id`, appealId)

/** Use the same frozen piece for the staff preview and the printed letter. */
export function printableAppealPiece(piece: Row, isAsk: boolean) {
 return { recipient_name: piece.name, address: piece.address,
  ...(JSON.parse(piece.snapshot).letter ?? appealLetterText(piece, isAsk)) }
}

function appealLetterText(piece: Row, isAsk: boolean) {
 const { informal_salutation } = JSON.parse(piece.names)
 const greeting = informal_salutation || piece.name
 const message = !isAsk ? 'Thank you for staying connected with our work.'
  : piece.ask_cents == null ? 'Would you consider making a gift to support our work?'
  : `Would you consider a gift of ${usd(piece.ask_cents)} to support our work?`
 return {
  subject: isAsk ? 'An invitation to give' : 'A note from our team',
  body: [`Dear ${greeting},`, message, 'Thank you for being part of our community.',
   `Please include this reply code with your response: ${piece.response_code}`].join('\n\n'),
 }
}

export const householdPieceGuard=(appealId:string)=>guard('NOT EXISTS(SELECT 1 FROM cf_appeal_pieces p WHERE p.appeal_id=? AND p.household_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM cf_households h WHERE h.id=p.household_id AND h.version=p.household_version))','HOUSEHOLD_CHANGED','A household changed after this mailing was prepared. Prepare it again.',appealId)
const addressKey=(raw:string)=>{const a=JSON.parse(raw);return [a.line1,a.line2,a.city,a.region,a.postalCode,String(a.country??'').replace(/^United States$/i,'US')].map(s=>String(s??'').trim().toLowerCase().replace(/\s+/g,' ')).join('|')}
export async function prepareAppealPieces(c:Context,appealId:string,recipients:Row[],input:unknown,options:{addressType?:string;isAsk?:boolean}={}){
 const basis=choice(input??'household',['gift','constituent','household'],'one piece per'),day=today((await settings(c)).timezone,new Date(c.now))
 const donors=await all(c,'SELECT * FROM cf_donors WHERE id IN(SELECT value FROM json_each(?))',JSON.stringify(recipients.map(r=>r.donor_id))),byId=new Map(donors.map(d=>[d.id,d])),groups=new Map<string,Row[]>()
 for(const r of recipients){const d=byId.get(r.donor_id)!;const key=basis==='household'&&d.household_id?d.household_id+'|'+addressKey(r.address):d.id;const group=groups.get(key)??[];group.push(r);groups.set(key,group)}
 const pieces:Row[]=[],guards:Stmt[]=[],defaults=await householdDefaults(c)
 for(const group of groups.values()){
  const d=byId.get(group[0].donor_id)!,household=basis==='household'&&d.household_id?await householdState(c,d.household_id):null
  const allowed=group.map(r=>byId.get(r.donor_id)!),memberIds=group.map(r=>r.donor_id),allLiving=household?.members.filter((m:Row)=>m.constituent_status!=='deceased')??[]
  const allIncluded=household&&allLiving.length===allowed.length&&allLiving.every((m:Row)=>memberIds.includes(m.id))
  const computed=household?computedHouseholdNames(allowed,household.household.head_donor_id,defaults):null
  const names=household?(allIncluded?household.names:computed):JSON.parse(group[0].name_fields??'{}')
  const envelope=household?names.addressee:names.envelope_name??group[0].name
  const giftMembers=household?(await mailContactRows(c,household.members,options)).filter((m:Row)=>addressKey(JSON.stringify({line1:m.address_line1,line2:m.address_line2,city:m.city,region:m.region,postalCode:m.postal_code,country:m.country}))===addressKey(group[0].address)).map((m:Row)=>m.id):memberIds
  const giftIds=await all(c,'SELECT id,donor_id,net_cents,received_on,created_at FROM cf_gift_balances WHERE donor_id IN(SELECT value FROM json_each(?)) AND net_cents>0 ORDER BY received_on,created_at,id',JSON.stringify(giftMembers))
  const copies=basis==='gift'?giftIds.map(g=>[g]):[giftIds]
  const isAsk = options.isAsk !== false
  for (const gifts of copies) {
   const pieceId = newId(), last = gifts.at(-1)
   const piece: Row = {
    appeal_id: appealId, id: pieceId, response_code: 'MAIL-' + pieceId,
    ask_cents: isAsk ? last?.net_cents ?? null : null,
    name: envelope, address: group[0].address,
    names: JSON.stringify(household ? {
     informal_salutation: names.informal, formal_salutation: names.formal, envelope_name: names.addressee,
     household_addressee: names.addressee, household_informal_salutation: names.informal, household_formal_salutation: names.formal,
    } : names),
    members: JSON.stringify(memberIds), household_id: household?.household.id ?? null,
    household_version: household?.household.version ?? null,
   }
   piece.snapshot = JSON.stringify({
    basis, asOf: day, headStatus: household?.headStatus ?? null, overridesReview: !!household?.household.overrides_review,
    askBasis: isAsk && last ? {giftId: last.id, receivedOn: last.received_on, remainingCents: last.net_cents} : null,
    namesSource: allIncluded ? 'household names' : 'consenting members',
    gifts: gifts.map(g => ({id: g.id, donorId: g.donor_id, amountCents: g.net_cents})),
    letter: appealLetterText(piece, isAsk),
   })
   pieces.push(piece)
  }
  if(household)guards.push(guard('EXISTS(SELECT 1 FROM cf_households WHERE id=? AND version=?)','HOUSEHOLD_CHANGED','This household changed while grouping. Prepare again.',household.household.id,household.household.version))
 }
 for(const d of donors)guards.push(guard('EXISTS(SELECT 1 FROM cf_donors WHERE id=? AND version=? AND erased_at IS NULL)','DONOR_CHANGED','A recipient changed while grouping. Prepare again.',d.id,d.version))
 return {basis,pieces,statements:[...guards,...pieces.flatMap(p=>[sql("INSERT INTO cf_appeal_codes(code,name,origin,created_at,mail_appeal_id,mail_piece_id) VALUES(?,?,'staff',?,?,?)",p.response_code,'Mail reply '+p.response_code,c.now,appealId,p.id),sql('INSERT INTO cf_appeal_pieces(appeal_id,id,name,address,names,members,household_id,household_version,snapshot,response_code,ask_cents) VALUES(?,?,?,?,?,?,?,?,?,?,?)',p.appeal_id,p.id,p.name,p.address,p.names,p.members,p.household_id,p.household_version,p.snapshot,p.response_code,p.ask_cents)])]}
}
