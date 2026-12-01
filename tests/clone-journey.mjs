import {execFileSync,spawn} from 'node:child_process'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {createRequire} from 'node:module'
import {browserJourney} from './browser-journey.mjs'
// Nightly: install and name a fresh clone of this checkout, start it with `rer dev`,
// then the whole first-week journey in Chromium.
const require=createRequire(import.meta.url),launcher=require.resolve('@runeditrun/rer/internal/global/rer.mjs'),directory=await mkdtemp(join(tmpdir(),'coffer-clone-')),checkout=join(directory,'app')
// The clone owns its operation; the verification lease belongs to the source checkout.
const environment={...process.env,RER_BROWSER:'none'}
delete environment.RER_LOCAL_OPERATION
delete environment.RER_ONBOARDING_PROCESS_OWNER
const invoke=args=>new Promise((resolve,reject)=>{const child=spawn(process.execPath,[launcher,...args],{env:environment,stdio:['ignore','ignore','ignore']});child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(new Error(`Fresh-clone command failed (exit ${code}); private launcher log withheld.`)))})
try {
 execFileSync('git',['clone','--quiet','--no-local',resolve('.'),checkout],{stdio:'pipe'})
 const setupName='Ashgrove Library and Community Outreach Foundation'
 const answers='branding-answers.json'
 await invoke(['install','--cwd',checkout])
 await writeFile(join(checkout,answers),JSON.stringify({APP_NAME:setupName,OWNER_EMAIL:'owner@example.test',MAIL_PROVIDER:'development'}),{mode:0o600})
 try{await invoke(['setup','--cwd',checkout,'--answers',answers,'--non-interactive'])}
 finally{await rm(join(checkout,answers),{force:true})}
 await invoke(['dev','--cwd',checkout,'--detach'])
 const open=await readFile(join(checkout,'.rer/local/open-url'),'utf8')
 await browserJourney(open.trim(),{setupName,directory:process.env.COFFER_SCREENSHOTS??'.cache/clone-browser',fixtures:join(checkout,'tests/fixtures/stripe')})
}finally{await invoke(['dev','--cwd',checkout,'--stop']).catch(()=>{});await rm(directory,{recursive:true,force:true})}
