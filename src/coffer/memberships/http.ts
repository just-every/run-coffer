import { campaigns } from '../giving/campaigns'
import { givingBody, givingRedirect } from '../giving/http'
import { checkout } from '../giving/checkout'
import { givingConnection } from '../giving/connections'
import type { GivingEnv } from '../giving/stripe'
import { runGiftRules } from '../gift-rules'
import { listDonors } from '../donors'
import { fail, one, type Context } from '../db'
import { page } from '../ui/common'
import { membershipJoinPage, membershipSettings, membershipsPage, offlineJoinPanel, offlinePaymentForm, offlinePaymentPanel } from './ui'
import { createMembershipLevel, membershipLevel, membershipStaff, membershipState, prepareMembershipReminders, retireMembershipLevel } from './service'
import { offlinePayment, offlineRenewal, recordOfflineMembership } from './offline'

const membershipsPath = '/app/giving/memberships'

export async function publicMembershipResponse(request:Request,env:GivingEnv):Promise<Response|null>{
 const match=new URL(request.url).pathname.match(/^\/giving\/memberships\/([a-z0-9-]+)(\/checkout)?$/)
 if(!match)return null
 const level=await membershipLevel({db:env.DB},match[1])
 if(request.method==='GET'&&!match[2]){
  const security=await givingConnection(env,'turnstile'),nonce=crypto.randomUUID().replaceAll('-','')
  const response=await page('Join '+level.name,membershipJoinPage(level,security?.siteKey??'')+`<script nonce="${nonce}" src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`)
  response.headers.set('content-security-policy',response.headers.get('content-security-policy')!.replace("form-action 'self'","form-action 'self' https://checkout.stripe.com")+`; script-src 'nonce-${nonce}' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com`)
  return response
 }
 if(request.method!=='POST'||!match[2])fail('METHOD','Use the membership form.',405)
 if(!request.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))fail('FORM','Send the membership form.',415)
 const input=Object.fromEntries(new URLSearchParams(await givingBody(request)))
 if(input.authorizeRenewal!=='yes')fail('AUTHORIZATION','Explicitly authorize this recurring membership before continuing.',400)
 if(String(level.version)!==input.levelVersion)fail('LEVEL_CHANGED','Reload the level before authorizing its terms.',409)
 const session=await checkout(env,request,level.campaign_slug,input,undefined,level)
 if(typeof session.url!=='string'||new URL(session.url).hostname!=='checkout.stripe.com')fail('CHECKOUT','The secure checkout is not available.',409)
 return givingRedirect(session.url)
}
export async function membershipResponse(request:Request,c:Context,read:()=>Promise<Record<string,any>>):Promise<Response|null>{
 const url=new URL(request.url),path=url.pathname,api=path==='/api/coffer/memberships',config=path==='/app/settings/memberships'
 if(!api&&!config&&path!==membershipsPath)return null
 membershipStaff(c)
 if(request.method==='POST'){
  const p=await read()
  if(!config&&(p.action==='join'||p.action==='renew')){
   const result=await recordOfflineMembership(c,p,p.action)
   await runGiftRules(c.env!,result.giftId)
   return api?Response.json(result,{headers:{'cache-control':'no-store'}}):givingRedirect(membershipsPath+'?payment='+encodeURIComponent(result.giftId))
  }
  const result=p.action==='create'?await createMembershipLevel(c,p):p.action==='retire'?await retireMembershipLevel(c,p):p.action==='reminders'?await prepareMembershipReminders(c):fail('INPUT','Choose a membership action.',400)
  return api?Response.json(result,{headers:{'cache-control':'no-store'}}):givingRedirect(config?'/app/settings/memberships':membershipsPath)
 }
 if(request.method!=='GET')fail('METHOD','Use the membership form.',405)
 const paymentId=url.searchParams.get('payment')
 if(!api&&!config&&paymentId)return page('Membership payment',offlinePaymentPanel(await offlinePayment(c,paymentId)),c.actor,200,membershipsPath)
 const state=await membershipState(c)
 if(api)return Response.json(state,{headers:{'cache-control':'no-store'}})
 if(config)return page('Membership settings',membershipSettings(state,await campaigns(c,true)),c.actor,200,'/app/settings')
 const renewId=url.searchParams.get('renew')
 const levels=state.levels.filter(l=>l.active&&l.campaign_active)
 if(renewId){
  const membership=state.memberships.find(m=>m.id===renewId&&!m.subscription_id)
  const level=levels.find(l=>l.id===membership?.level_id)
  const previous=membership&&await offlineRenewal(c,membership.id)
  if(!membership||!level||!previous)fail('NOT_FOUND','This offline membership is unavailable for renewal.',404)
  return page('Record membership renewal',offlinePaymentForm(level,{id:membership.donor_id,name:membership.donor_name},state.asOf,{membershipId:membership.id,previous}),c.actor,200,membershipsPath)
 }
 const donorId=url.searchParams.get('donor'),level=levels.find(l=>l.id===url.searchParams.get('level'))
 const donor=donorId?await one(c,`SELECT d.id,d.name FROM cf_donors d WHERE d.id=? AND d.erased_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM cf_donor_merges m WHERE m.donor_id=d.id)`,donorId):null
 if(donor&&level)return page('Record membership join',offlinePaymentForm(level,donor,state.asOf),c.actor,200,membershipsPath)
 const q=url.searchParams.get('q')??'',matches=q&&!donor?(await listDonors(c,{q})).donors:[]
 return page('Memberships',membershipsPage(state,offlineJoinPanel(levels,q,matches,donor)),c.actor,200,membershipsPath)
}
