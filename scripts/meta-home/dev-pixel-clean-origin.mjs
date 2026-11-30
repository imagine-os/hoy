import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { createServer } from 'node:https';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
const host = 'hoy-pixel-fixture.test';
const url = 'https://'+host+'/';
const verb = "fbq('trackSingle','2139696006940448','PageView');";
const pixel = '2139696006940448';
const sdkPath = 'https://connect.facebook.net/en_US/fbevents.js';
const configPath = 'https://connect.facebook.net/signals/config/'+pixel;
const sdk = await readFile(process.env.HOY_META_LOCAL_SDK);
const vendorConfig = await readFile(process.env.HOY_META_LOCAL_CONFIG);
// QA only: isolate an event queued during SDK/config startup from one sent after startup.
const defer = true;
const script = `(() => {
  const go = document.querySelector('#allow');
  go.addEventListener('click', () => {
    const fbq = window.fbq = window._fbq = function(){if(fbq.callMethod)fbq.callMethod.apply(fbq,arguments);else fbq.queue.push(arguments);};
    fbq.push=fbq;fbq.loaded=true;fbq.version='2.0';fbq.queue=[];
    fbq('set','autoConfig',false,'${pixel}');
    fbq('init','${pixel}');
    ${defer ? '' : verb}
    const tag=document.createElement('script');tag.src='${sdkPath}';tag.referrerPolicy='no-referrer';
    ${defer ? "tag.addEventListener('load',()=>setTimeout(()=>{"+verb+"},1500),{once:true});" : ''}
    document.head.append(tag);
  }, {once:true});
})();`;
const hash = createHash('sha256').update(script).digest('base64');
const dir=await mkdtemp(join(tmpdir(),'hoy-clean-origin-'));
execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=hoy-pixel-fixture.test','-keyout',join(dir,'key.pem'),'-out',join(dir,'cert.pem')],{stdio:'ignore'});
const cors = "default-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; worker-src 'none'; frame-ancestors 'none'; script-src 'sha256-"+hash+"' "+sdkPath+' '+configPath+"; img-src https://www.facebook.com/tr/; connect-src https://www.facebook.com/tr/";
const server=createServer({key:await readFile(join(dir,'key.pem')),cert:await readFile(join(dir,'cert.pem'))},(req,res)=>{
  if(req.method!=='GET'||req.url!=='/')return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':cors,'Referrer-Policy':'no-referrer','Cache-Control':'no-store','Permissions-Policy':'camera=(), microphone=(), geolocation=(), storage-access=()'});
  res.end('<!doctype html><html><meta charset="utf-8"><button id="decline">Do not allow</button><button id="allow">Allow for this visit</button><script>'+script+'</script></html>');
}).listen(0,'127.0.0.1');
await once(server,'listening');
let browser;
try {
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,env:Object.fromEntries(Object.entries(process.env).filter(([k])=>!/proxy/i.test(k))),args:['--no-sandbox','--no-proxy-server',`--host-resolver-rules=MAP ${host} 127.0.0.1:${server.address().port},MAP * ~NOTFOUND,EXCLUDE localhost`]});
 const ctx=await browser.newContext({ignoreHTTPSErrors:true,serviceWorkers:'block'});
 const routes=[];const failures=[];
 await ctx.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.href===url)return route.continue();
   const method=req.method(), cookie=Boolean(await req.headerValue('cookie')), referrer=Boolean(await req.headerValue('referer'));
   if(u.href===sdkPath){routes.push({name:'SDK',cookie,referrer});return route.fulfill({body:sdk,contentType:'application/javascript'});}
   if(u.origin+u.pathname===configPath){routes.push({name:'Config',cookie,referrer,fixtureConfig:true});return route.fulfill({body:vendorConfig,contentType:'application/javascript'});}
   if(u.origin==='https://www.facebook.com'&&/^\/tr\/?$/.test(u.pathname)){
     const params=method==='POST'?new URLSearchParams(req.postData()??''):u.searchParams;
     routes.push({name:'Event',method,keys:[...params.keys()],targetCorrect:params.get('id')===pixel,
       event:params.get('ev'),source:params.get('dl'),referrer,cookie,sentReferrer:Boolean(params.get('rl')),
       hasMatchingOrBrowserIdentifier:[...params.keys()].some(k=>/^(ud|aud|cd)\[|^(fbp|fbc)$/.test(k))});
     return route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':new URL(url).origin}});
   }
   routes.push({name:'Blocked',dest:u.origin+u.pathname});
   return route.abort();
 });
 const page=await ctx.newPage();
 await page.addInitScript(()=>{window.fixtureViolations=[];document.addEventListener('securitypolicyviolation',e=>window.fixtureViolations.push({directive:e.effectiveDirective,uri:e.blockedURI.split('?')[0]}));});
 page.on('pageerror',e=>failures.push(e.message.split('\n')[0]));
 page.on('console',m=>{if(['error','warning'].includes(m.type()))failures.push(m.text().split('\n')[0].slice(0,320));});
 await page.goto(url); assert.deepEqual(routes,[]);
 await page.getByRole("button",{name:"Do not allow",exact:true}).click();
 await page.waitForTimeout(200); assert.deepEqual(routes,[]);
 await page.getByRole('button',{name:'Allow for this visit'}).click();
 await page.getByRole('button',{name:'Allow for this visit'}).click();
 await new Promise(resolve=>setTimeout(resolve,6000));
 console.log('SDK state', JSON.stringify(await page.evaluate(()=>({callMethod:typeof fbq?.callMethod,pixels:fbq?.getState?.()?.pixels?.map(p=>({eventCount:p.eventCount, matching:Object.keys(p.userData??{}).length})),cookieNames:document.cookie.split(';').filter(Boolean).map(x=>x.trim().split('=')[0]),violations:window.fixtureViolations}))));
 console.log(JSON.stringify({routes,failures},null,2));
 const events=routes.filter(x=>x.name==='Event');
 assert.equal(events.length,1);
 assert.equal(events[0].event,'PageView');
 assert.equal(events[0].targetCorrect,true);
 assert.equal(events[0].source,url);
 assert.equal(events[0].cookie,false);
 assert.equal(events[0].referrer,false);
 assert.equal(events[0].sentReferrer,false);
 assert.equal(events[0].hasMatchingOrBrowserIdentifier,false);
} finally {await browser?.close();await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});}
