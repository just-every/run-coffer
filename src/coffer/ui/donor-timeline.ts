import { acknowledgmentStatus } from './gift-acknowledgments'
import { inKindTimelineItem } from './in-kind-ledger'
import { timelineFilter,TIMELINE_KINDS } from '../timeline'
import { today, type Row } from '../db'
import type { DonorInteraction } from '../donor-depth'
import { interactionItem } from './donor-depth'
import { box, e, empty, field,select,longDay, money, when } from './common'

type TimelineItem = { kind: string; day: string; order: string; html: string }
type HouseholdGift = { gift?: Row; credits: Row[]; tribute?: Row }

function newestFirst(items: TimelineItem[]) {
 return items.sort((a,b) => b.day.localeCompare(a.day) || b.order.localeCompare(a.order))
}

function noteItem(n: Row) {
 return `<li><strong>${n.confidential?'Confidential ':''}${n.kind==='visit'?'Visit':'Note'}</strong> · ${longDay(n.occurred_on)}<p>${e(n.body).replace(/\n/g,'<br>')}</p><span class="muted">${n.source==='Coffer'?'Recorded by '+e(n.recorded_by):'Imported from '+e(n.source)}</span></li>`
}

function giftItem(g: Row, timezone: string, showAcknowledgment = true) {
 if(g.source==='in_kind')return inKindTimelineItem(g,timezone)
 return `<li><strong>${g.kind === 'reversal' ? 'Gift reversal' : 'Gift'} · ${money(g.amount_cents)}</strong> · ${longDay(g.received_on)}<p>${e(g.fund)} · ${e(g.method)}${g.appeal ? ` · Appeal: ${e(g.appeal)}` : ''}</p>${g.note ? `<p>${e(g.note)}</p>` : ''}${showAcknowledgment&&g.kind==='gift'?acknowledgmentStatus(g):''}</li>`
}

function giftDay(g: Row, timezone: string) {
 return g.kind==='in_kind_correction'?today(timezone,new Date(g.created_at)):g.received_on
}

function renderTimeline(items: TimelineItem[], message: string) {
 return items.length ? `<ol class="list">${newestFirst(items).map(i=>i.html.replace('<li>',`<li data-timeline-kind="${e(i.kind)}">`)).join('')}</ol>` : empty(message)
}

/** One chronological story joins financial facts and staff conversations. */
export function donorTimeline(h: Row, timezone: string,url?:URL): string {
 const items: TimelineItem[] = []
 for (const i of h.depth.interactions) items.push({ kind:i.kind,day: i.occurred_on, order: i.recorded_at, html: interactionItem(i, timezone) })
 for(const v of h.volunteering?.rows??[])items.push({kind:'volunteering',day:v.occurred_on,order:v.recorded_at,html:`<li><strong>Volunteering · ${e(v.role)}</strong> · ${longDay(v.occurred_on)}<p>${e(v.hours)} hours · ${e(v.source)}</p></li>`})
 for (const n of h.notes ?? []) items.push({ kind:n.kind,day: n.occurred_on, order: n.recorded_at, html: noteItem(n) })
 for (const g of h.gifts) items.push({ kind:'gift',day: giftDay(g,timezone), order: g.created_at, html: giftItem(g,timezone) })
 for(const credit of h.giftDepth?.creditedGifts??[]) {const a=credit.acknowledgment;items.push({kind:'receipt',day:a.acknowledgedOn??credit.received_on,order:credit.created_at??credit.received_on,html:`<li><strong>Soft credit, not a tax receipt</strong> · ${money(credit.recognized_cents)}<p>${e(a.status)}${a.acknowledgedOn?` · ${longDay(a.acknowledgedOn)}`:''}${a.method?` · ${e(a.method)}`:''}</p>${a.link?`<p>Linked ${e(a.link.kind)} · ${e(a.link.content)}</p>`:''}</li>`})}
 for(const g of h.organization?.relatedGifts??[])items.push({kind:'gift',day:g.received_on,order:g.created_at,html:`<li><strong>Related organization ${g.kind==='reversal'?'reversal':'gift'} · ${money(g.amount_cents)}</strong> · ${longDay(g.received_on)}<p><a href="/app/donors/${e(g.donor_id)}">${e(g.organization_name)}</a> · ${e(g.fund)} · credited to the organization only</p></li>`})
 for (const p of h.pledges) items.push({ kind:'pledge',day: p.pledged_on, order: p.created_at, html: `<li><strong>Pledge · ${money(p.amount_cents)}</strong> · ${longDay(p.pledged_on)}<p>${money(p.paid_cents)} paid · ${money(p.remaining_cents)} remaining</p></li>` })
 for (const l of h.letters) if ((l.delivered_at && l.delivery_status==='delivered') || l.sent_on || l.printed_at) {
  const delivered=l.delivery_status==='delivered'?l.delivered_at:null
  const day = delivered ?? l.sent_on ?? l.printed_at
  items.push({ kind:'receipt',day: day.length === 10 ? day : today(timezone,new Date(day)), order: day, html: `<li><a href="/app/letters/${e(l.batch_id)}">${l.kind === 'statement' ? `${e(l.statement_year)} statement` : 'Gift receipt'}</a> · ${delivered ? 'Delivered' : l.printed_at ? 'Printed' : 'Sent'} · ${when(day, timezone)}</li>` })
 }
 for(const m of h.communications??[])items.push({kind:'email',day:today(timezone,new Date(m.created_at)),order:m.created_at,html:`<li><strong>${m.source_kind==='welcome'?'Welcome email':'Appeal email'} · ${e(m.subject)}</strong> · ${e(m.remote_status??m.status)}<p>${e(m.note)}</p></li>`})
 for(const t of h.timelineSources??[]){const day=t.kind!=='appeal'&&t.at?.includes('T')?today(timezone,new Date(t.at)):t.day;items.push({kind:t.kind,day,order:t.at,html:`<li><strong>${e(t.title)}</strong> · ${longDay(day)}<p>${e(t.body)}</p></li>`})}
 const filter=timelineFilter(url),shown=items.filter(i=>(!filter.kind||i.kind===filter.kind)&&(!filter.from||i.day>=filter.from)&&(!filter.to||i.day<=filter.to))
 const controls=`<form method="get" action="/app/donors/${e(h.donor.id)}#timeline" class="fields">${select('Timeline type','timelineKind',[['','All activity'],...TIMELINE_KINDS.map(k=>[k,k[0].toUpperCase()+k.slice(1)] as [string,string])],filter.kind)}${field('Timeline from','timelineFrom','date',filter.from)}${field('Timeline to','timelineTo','date',filter.to)}<button>Filter timeline</button></form>`
 return box('Timeline', controls+renderTimeline(shown,'No activity matches these timeline filters.'), 'timeline')
}

export function householdTimeline(
 members: Row[], history: {
  gifts: Row[]; credits: Row[]; tributes: Row[]; calls: DonorInteraction[]; notes: Row[]
 }, timezone: string,
) {
 const names = new Map<string,string>(members.map(m=>[m.id,m.name]))
 const memberLink = (id: string) => `<a href="/app/donors/${e(id)}">${e(names.get(id))}</a>`
 const items: TimelineItem[] = []
 const append = (html: string, details: string) => html.slice(0,-'</li>'.length)+details+'</li>'
 for(const call of history.calls) {
  items.push({kind:'call',day:call.occurred_on,order:call.recorded_at,
   html:append(interactionItem(call,timezone),`<p>Member · ${memberLink(call.donor_id)}</p>`)})
 }
 for(const note of history.notes) {
  items.push({kind:note.kind,day:note.occurred_on,order:note.recorded_at,
   html:append(noteItem(note),`<p>Member · ${memberLink(note.donor_id)}</p>`)})
 }

 const gifts = new Map<string,HouseholdGift>()
 const group = (id: string) => {
  const found = gifts.get(id)
  if(found)return found
  const entry: HouseholdGift = {credits:[]}
  gifts.set(id,entry)
  return entry
 }
 for(const gift of history.gifts)group(gift.id).gift=gift
 for(const credit of history.credits)group(credit.gift_id).credits.push(credit)
 for(const tribute of history.tributes)group(tribute.gift_id).tribute=tribute

 for(const {gift,credits,tribute} of gifts.values()) {
  const source = gift ?? tribute ?? credits[0]
  const kind = gift?'gift':tribute?'tribute':'soft-credit'
  const day = source.received_on
  const giftLabel = gift?`<p>Gift from ${memberLink(gift.donor_id)}</p>`:''
  let tributeText = ''
  if(tribute) {
   const honoree = names.has(tribute.donor_id) ? ` · Honoree ${memberLink(tribute.donor_id)}` : ''
   const unlinkedName = tribute.donor_id ? '' : ` of ${e(tribute.honoree)}`
   const contact = names.has(tribute.notification_donor_id) ? ` · Family contact ${memberLink(tribute.notification_donor_id)}` : ''
   tributeText = `<p><strong>Tribute</strong> · In ${tribute.kind==='memory'?'memory':'honor'}${unlinkedName}${honoree}${contact}</p>`
  }
  const creditText = credits.sort((a,b)=>names.get(a.donor_id)!.localeCompare(names.get(b.donor_id)!) || a.donor_id.localeCompare(b.donor_id)).map(credit=>`<p><strong>Soft credit</strong> · ${money(credit.recognized_cents)} · ${memberLink(credit.donor_id)}</p>`).join('')
  const detail = giftLabel+tributeText+creditText
  const html = gift?append(giftItem(gift,timezone,false),detail):`<li>${longDay(day)}${detail}</li>`
  items.push({kind,day,order:source.created_at,html})
 }
 return `<section id="household-timeline" aria-labelledby="household-timeline-title"><h3 id="household-timeline-title">Combined household timeline</h3>
  ${renderTimeline(items,'No timeline activity for current household members.')}</section>`
}
