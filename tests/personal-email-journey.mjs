import assert from 'node:assert/strict'
import {archive, donor, restore, run} from './harness.mjs'

const logging = 'log@example.test'
const staffEmail = 'casey@example.test'
const authenticated = 'Authentication-Results: mx.cloudflare.net; spf=pass; dkim=pass; dmarc=pass'
const donorEmail = 'ada@example.org'
const excerpt = 'Thanks for visiting the reading room. I enjoyed our conversation.'
const title = 'Library tour – thank you'
const bindings = {COFFER_BCC_ADDRESS:logging, COFFER_REPLY_ADDRESS:'replies@example.test'}

async function submit(h, key, {from=staffEmail, envelopeFrom=from, to=`"Reader, Ada" <${donorEmail}>`, authentication=[authenticated], extra=[], destination=logging}={}) {
 const raw = [
  ...authentication, `From: Casey <${from}>`, `To: ${to}`, ...extra,
  `Message-ID: <${key}@example.test>`, 'Subject: =?UTF-8?Q?Library_tour_=E2=80=93_thank_you?=',
  'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary=fixture', '',
  '--fixture', 'Content-Type: text/plain; name=private.txt', 'Content-Disposition: inline; filename=private.txt', '',
  'Omitted inline file',
  '--fixture', 'Content-Type: text/plain; charset=utf-8', '',
  excerpt + ' ' + 'x'.repeat(550) + ' Omitted tail',
  '--fixture', 'Content-Type: text/plain', 'Content-Disposition: attachment; filename=private.txt', '',
  'Omitted attachment', '--fixture--', '',
 ].join('\r\n')
 const params = new URLSearchParams({from:envelopeFrom, to:destination, format:'json'})
 const response = await h.request('/cdn-cgi/local/email?'+params,{method:'POST',raw,as:''})
 assert.equal(response.status,200,await response.clone().text())
 const result = await response.json()
 assert.deepEqual(result.forwards,[])
 assert.deepEqual(result.replies,[])
 return result.rejectReason
}

const timeline = async (h,d) => (await h.get('/api/coffer/donors/'+d.id)).depth.interactions
const options = {bindings,triggerHandlers:true}

export async function personalEmailJourney() {
 await run(async h => {
  const staff = await h.person(staffEmail)
  const household = 'Readers household'
  const ada = await donor(h,'Ada Reader',{email:'ada.primary@example.org', household})
  await h.command('contact.save',{donorId:ada.id,donorVersion:ada.version,kind:'email',type:'work',value:donorEmail})
  const other = await donor(h,'Other Reader',{email:'other@example.org'})
  const page = await h.request('/app/settings',{as:staff.cookie})
  assert.equal(page.status,200)
  assert.match(await page.text(),/<code>log@example\.test<\/code>/)
  assert.match(await submit(h,'spoof',{authentication:['Authentication-Results: mx.cloudflare.net; dmarc=fail header.from=example.test',authenticated]}),/authenticated/)
  assert.match(await submit(h,'comment',{authentication:['Authentication-Results: mx.cloudflare.net; spf=pass (comment; dmarc=pass header.from=example.test); dmarc=fail']}),/authenticated/)
  assert.match(await submit(h,'mismatched-domain',{authentication:[`${authenticated} header.from=other.example`]}),/authenticated/)
  assert.match(await submit(h,'duplicate-from',{extra:['From: Another Sender <another@example.test>']}),/authenticated/)
  assert.match(await submit(h,'outside',{from:'outsider@example.test'}),/active staff/)
  assert.equal((await timeline(h,ada)).length,0)

  assert.deepEqual(await Promise.all([submit(h,'tour',{envelopeFrom:'bounce@mail.example.test'}),submit(h,'tour')]),[undefined,undefined])
  assert.equal(await submit(h,'tour',{authentication:[`${authenticated} header.from=example.test`],extra:[`Bcc: ${logging}`]}),undefined)
  const saved = await timeline(h,ada)
  assert.equal(saved.length,1)
  assert.equal(saved[0].kind,'email')
  assert.equal(saved[0].recorded_by_id,staff.id)
  assert.equal(saved[0].notes,`Personal email · ${title}\n${excerpt} ${'x'.repeat(499-excerpt.length)}`)
  assert.deepEqual(await timeline(h,other),[])
  const donorPage = await h.request(`/app/donors/${ada.id}?timelineKind=email`,{as:staff.cookie})
  assert.equal(donorPage.status,200)
  const html = await donorPage.text()
  assert.match(html,/<li data-timeline-kind="email">.*Personal email · Library tour – thank you<br>Thanks for visiting the reading room\./s)
  assert.doesNotMatch(html,/Omitted tail|Omitted attachment|Omitted inline file/)
  const audit = await h.get(`/api/coffer/audit?record=${ada.id}&action=interaction.emailLogged`)
  assert.equal(audit.rows.length,1)
  assert.equal(audit.rows[0].actor_id,staff.id)
  assert.deepEqual(await h.get('/api/coffer/replies'),[])

  assert.match(await submit(h,'two-recipients',{to:`${donorEmail}, other@example.org`}),/one donor/)
  assert.match(await submit(h,'cc',{extra:['Cc: other@example.org']}),/one donor/)
  assert.match(await submit(h,'duplicate-header',{extra:['To: other@example.org']}),/one donor/)
  assert.match(await submit(h,'wrong-address',{destination:'other-log@example.test'}),/Unknown reply/)
  const limited = await h.person('read-only@example.test')
  const access = (await h.get('/api/coffer/team-access')).people.find(p=>p.id===limited.id)
  await h.command('team.access',{operatorId:limited.id,operatorVersion:access.operator_version,version:access.version,readOnly:'1'})
  assert.match(await submit(h,'read-only',{from:'read-only@example.test',to:'other@example.org'}),/active staff/)
  const shared = await donor(h,'Shared Address',{email:'shared@example.org', household})
  await h.command('contact.save',{donorId:shared.id,donorVersion:shared.version,kind:'email',type:'other',value:donorEmail})
  assert.match(await submit(h,'shared'),/one matching donor/)
  assert.deepEqual(await timeline(h,ada),saved)
  assert.deepEqual(await timeline(h,other),[])
  assert.deepEqual(await timeline(h,shared),[])

  const backup = await archive(h)
  await run(async fresh => {
   await restore(fresh,backup)
   assert.deepEqual(await timeline(fresh,ada),saved)
   assert.match(await submit(fresh,'staff-from-another-installation',{to:'other@example.org'}),/active staff/)
   assert.deepEqual(await timeline(fresh,other),[])
  },options)
  await h.command('donor.erase',{donorId:ada.id,confirm:'ERASE'})
  assert.equal(await submit(h,'tour'),undefined,'An old delivery cannot be reassigned to the remaining record')
  assert.equal(await submit(h,'tour',{to:'other@example.org'}),undefined,'A replay cannot redirect after the original interaction is erased')
  assert.deepEqual(await timeline(h,other),[])
  assert.deepEqual(await timeline(h,shared),[])
  assert.doesNotMatch(JSON.stringify(await archive(h)),/Thanks for visiting the reading room/)
 },options)
}
