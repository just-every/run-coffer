// Browser transport for the real test Worker and public static files.
import {createServer} from 'node:http'
import {readFile} from 'node:fs/promises'
import {resolve,extname} from 'node:path'
import {chromium} from '@playwright/test'

export async function withBrowserWorker(h,journey,{channel}={}) {
 const assets=resolve('public')
 const server=createServer(async(req,res)=>{
  try {
   const path=new URL(req.url,'http://localhost').pathname,file=resolve(assets,'.'+decodeURIComponent(path))
   if(file.startsWith(assets+'/')&&extname(file)){
    try {const bytes=await readFile(file);res.writeHead(200,{'content-type':({'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png'})[extname(file)]??'application/octet-stream'});res.end(bytes);return}catch{}
   }
   const headers=new Headers(Object.entries(req.headers).filter(([,v])=>typeof v==='string'))
   headers.set('host',new URL(h.origin).host)
   if(headers.has('origin'))headers.set('origin',h.origin)
   const chunks=[];for await(const chunk of req)chunks.push(chunk)
   const response=await h.mf.dispatchFetch(h.origin+req.url,{method:req.method,headers,redirect:'manual',...(chunks.length?{body:Buffer.concat(chunks)}:{})})
   const outgoing=new Headers(response.headers),location=outgoing.get('location')
   if(location){const target=new URL(location,h.origin);if(target.origin===new URL(h.origin).origin)outgoing.set('location',target.pathname+target.search+target.hash)}
   res.writeHead(response.status,Object.fromEntries(outgoing));res.end(Buffer.from(await response.arrayBuffer()))
  }catch(error){res.writeHead(500);res.end(String(error))}
 })
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 const origin=`http://127.0.0.1:${server.address().port}`
 let browser
 try {
  browser=await chromium.launch({headless:true,...(process.env.COFFER_CHROMIUM_PATH?{executablePath:process.env.COFFER_CHROMIUM_PATH}:{}),...(channel?{channel}:{}),args:[...(process.env.COFFER_CHROMIUM_PATH?['--no-sandbox']:[]),'--use-mock-keychain','--password-store=basic']})
  const context=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true})
  // Fake only the challenge provider script; the Worker verifies the resulting
  // token against its independently faked provider verification endpoint.
  await context.route('https://challenges.cloudflare.com/turnstile/**',route=>route.fulfill({contentType:'application/javascript',body:`for(const widget of document.querySelectorAll('.cf-turnstile')){const input=document.createElement('input');input.type='hidden';input.name='cf-turnstile-response';input.value='synthetic-coffer-security-token';widget.append(input)}`}))
  // Use the actual native session cookie so authentication survives redirects.
  await context.addCookies(h.owner.split('; ').map(value=>{const at=value.indexOf('=');return {name:value.slice(0,at),value:value.slice(at+1),domain:'127.0.0.1',path:'/',httpOnly:true,secure:true,sameSite:'Lax'}}))
  return await journey(context,origin)
 }finally{
  try { await browser?.close() }
  finally { await new Promise(resolve=>server.close(resolve)) }
 }
}
