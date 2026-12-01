import assert from 'node:assert/strict'
import { donor, reviewed, run, settings } from './harness.mjs'

export function batchReceiptsJourney() {
 return run(async h => {
  await reviewed(h)
  const policy = () => h.get('/api/coffer/settings')
  const readPage = async (path, options) => {
   const response = await h.request(path, options)
   assert.equal(response.status,200)
   return response.text()
  }
  const form = (command, input, options) => h.request('/app/actions', { ...options, method:'POST',
   headers:{'content-type':'application/x-www-form-urlencoded'}, raw:new URLSearchParams({command,...input}).toString() })
  const setReceipts = async batchReceipts => {
   const saved = await form('settings.update',{...settings,version:(await policy()).version,batchReceipts},{as:admin.cookie})
   assert.equal(saved.status,303,await saved.text())
   assert.equal(saved.headers.get('location'),'/app/settings?saved=1')
   assert.equal((await policy()).batch_receipts,batchReceipts)
  }
  const tick = async () => {
   const response = await h.request('/cdn-cgi/local/scheduled?cron=*+*+*+*+*&time='+Date.now(),{as:''})
   assert.equal(response.status,200,await response.text())
  }
  const receipts = () => h.messages.filter(message => message.subject==='Thank you from Riverbend Literacy Project')
  const start = (name,method,expected) => h.command('giftBatch.create',{name,method,expected,receivedOn:'2025-08-10'})
  const add = async (batch,donorId,amount,reference) => {
   const row = await h.command('giftBatch.add',{batchId:batch.id,version:batch.version,donorId,amount,reference,goods:'none'})
   batch.version = row.version
   return row.entryId
  }
  const close = (batch, options) => h.command('giftBatch.close',{batchId:batch.id,version:batch.version},options)
  const donorState = person => h.get(`/api/coffer/donors/${person.id}`)

  const optedOut = await donor(h,'Ana Diaz')
  const updated = await donor(h,'Ben Cole')
  const noEmail = await donor(h,'Cy Park',{email:null})
  await h.command('consent.record',{donorIds:[optedOut.id],channel:'email',status:'granted',method:'paper form',evidence:'Synthetic appeal permission',capturedOn:'2025-01-01'})
  await h.command('consent.record',{donorIds:[optedOut.id],channel:'email',status:'withdrawn',method:'paper form',evidence:'Synthetic appeal unsubscribe',capturedOn:'2025-01-02'})
  const member = await h.person('batch-staff@example.test')
  const admin = await h.person('batch-admin@example.test','admin')
  await h.command('settings.update',{...settings,version:(await policy()).version,batchReceipts:'automatic'},{as:member.cookie,status:403})
  assert.doesNotMatch(await readPage('/app/settings',{as:member.cookie}),/Cash and check batch receipts/)
  assert.match(await readPage('/app/settings'),/Cash and check batch receipts<select name="batchReceipts"[^>]*><option value="off" selected>/)

  const disabled = await start('Receipts disabled','cash','15')
  const disabledGift = await add(disabled,optedOut.id,'15')
  await close(disabled)
  await tick()
  assert.equal(receipts().length,0)
  assert.ok(!(await donorState(optedOut)).letters.some(l => l.gift_id===disabledGift))

  await setReceipts('automatic')
  assert.match(await readPage('/app/settings'),/option value="automatic" selected>Queue emails when a balanced batch closes/)
  const check = await start('Summer checks','check','60')
  const optedOutGift = await add(check,optedOut.id,'19.25','1001')
  await close(check,{status:409})
  await tick()
  assert.equal(receipts().length,0,'An unbalanced close queues nothing')
  const updatedGift = await add(check,updated.id,'20.75','1002')
  const missingGift = await add(check,noEmail.id,'20','1003')
  const closeForm = () => form('giftBatch.close',{batchId:check.id,version:check.version},{as:member.cookie})
  const outcomes = await Promise.all([closeForm(),closeForm()])
  assert.deepEqual(outcomes.map(response => response.status).sort(),[303,409])
  assert.equal(receipts().length,0,'Closing commits the queue before a provider attempt')
  assert.match(await readPage('/app/gifts/batches?id='+check.id),/2 transactional receipts queued for email/)

  // The scheduled submission uses the primary address current at dispatch.
  const latest = await h.command('contact.save',{donorId:updated.id,donorVersion:(await donorState(updated)).donor.version,
   kind:'email',type:'work',value:'ben.current@example.test',primary:true,source:'Synthetic correction',sourceOn:'2025-08-10'})
  await Promise.all([tick(),tick()])
  assert.deepEqual(receipts().flatMap(m => m.to).sort(),['ana.diaz@example.org','ben.current@example.test'])
  const optedOutReceipt = receipts().find(m => m.to.includes('ana.diaz@example.org'))
  assert.match(optedOutReceipt.text,/\$19\.25/)
  assert.match(optedOutReceipt.text,/No goods or services were provided/)
  assert.match(optedOutReceipt.text,/EIN 12-3456789/)
  const letter = (await donorState(updated)).letters.find(l => l.gift_id===updatedGift)
  assert.equal(letter.delivery_status,'submitted')
  const frozen = (await h.get(`/api/coffer/letters/${letter.batch_id}`)).letters[0]
  assert.equal(JSON.parse(frozen.address).emailContactId,latest.id)
  assert.ok((await donorState(optedOut)).letters.some(l => l.gift_id===optedOutGift && l.delivery_status==='submitted'))
  assert.ok(!(await donorState(noEmail)).letters.some(l => l.gift_id===missingGift))
  await close(check,{status:409})
  await close({...check,version:check.version+1},{status:409})
  await tick()
  assert.equal(receipts().length,2)

  const cash = await start('Summer cash','cash','12')
  await add(cash,optedOut.id,'5')
  await add(cash,optedOut.id,'7')
  await close(cash)
  await tick()
  assert.deepEqual(receipts().slice(2).map(m => m.to[0]),['ana.diaz@example.org','ana.diaz@example.org'],'Each cash gift gets its own receipt')

  const paused = await start('Queued before switch-off','cash','15')
  await add(paused,updated.id,'15')
  await close(paused)
  await setReceipts('off')
  await tick()
  await setReceipts('automatic')
  await tick()
  assert.equal(receipts().length,4,'Turning the setting off cancels queued work and never resends or backfills')
 }, {triggerHandlers:true})
}
