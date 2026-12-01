import { all, type Context, type Row } from './db'
import { donorNotes, type DonorInteraction } from './donor-depth'
import { donorTimelineGifts } from './donors'
import { giftCredits, giftTributes } from './gift-depth'

export async function householdTimelineHistory(c: Context, members: Row[]) {
 const ids: string[] = members.map(m=>m.id)
 const [ledger, calls, notes, credits, tributes] = await Promise.all([
  donorTimelineGifts(c,ids),
  all<DonorInteraction>(c,`SELECT * FROM cf_interactions WHERE kind='call'
   AND donor_id IN (SELECT value FROM json_each(?)) ORDER BY occurred_on DESC,recorded_at DESC,id DESC`,JSON.stringify(ids)),
  donorNotes(c,ids),
  giftCredits(c,ids,[]),
  giftTributes(c,ids,true),
 ])
 const corrections = new Map<string,Row>()
 for(const entry of ledger) {
  if(entry.kind!=='in_kind_correction')continue
  const previous = corrections.get(entry.property_id)
  if(!previous || entry.version>previous.version)corrections.set(entry.property_id,entry)
 }
 const gifts = ledger.filter(entry=>entry.kind!=='in_kind_correction').map(entry=>{
  const corrected = corrections.get(entry.id)
  return corrected ? {...entry,property_description:corrected.property_description} : entry
 })
 return {gifts, calls, notes, credits, tributes}
}
