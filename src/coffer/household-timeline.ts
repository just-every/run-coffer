import { all, type Context, type Row } from './db'
import { donorNotes, type DonorInteraction } from './donor-depth'
import { donorTimelineGifts } from './donors'
import { donorGiftDepth } from './gift-depth'

export async function householdTimelineHistory(c: Context, members: Row[]) {
 const ids: string[] = members.map(m=>m.id)
 const [gifts, calls, notes, depth] = await Promise.all([
  donorTimelineGifts(c,ids),
  all<DonorInteraction>(c,`SELECT * FROM cf_interactions WHERE kind='call'
   AND donor_id IN (SELECT value FROM json_each(?)) ORDER BY occurred_on DESC,recorded_at DESC,id DESC`,JSON.stringify(ids)),
  donorNotes(c,ids),
  Promise.all(ids.map(id=>donorGiftDepth(c,id))),
 ])
 return {
  gifts, calls, notes,
  credits:depth.flatMap(d=>d.creditedGifts),
  tributes:depth.flatMap(d=>d.tributes),
 }
}
