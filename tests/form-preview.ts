import { fixture } from './fixture.ts';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
const f=await fixture(resolve('dist'));
const owner=await f.register('layout@example.test','Layout Preview');
const base='/organizations/'+owner.organization.id;
await owner.account.call(base+'/warehouses','POST',{name:'Main Warehouse',code:'MAIN',city:'Surat',requestId:randomUUID()});
await owner.account.call(base+'/suppliers','POST',{name:'Example Supplier'});
f.app.get('/check/preview',(req,res)=>{
  res.set('set-cookie',owner.account.cookie()+'; Path=/; HttpOnly; SameSite=Lax');
  res.set('Content-Security-Policy',"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'");
  res.send(`<style>html,body{margin:0;height:100%}iframe{width:${req.query.viewport==='390'?'390px':'100%'};height:100%;border:0;display:block}</style><iframe src="/purchase-orders"></iframe><script>
  const frame=document.querySelector('iframe');frame.onload=async()=>{const pause=()=>new Promise(r=>setTimeout(r,100));const d=frame.contentDocument;
    for(let i=0;i<80&&![...d.querySelectorAll('button')].some(b=>b.textContent==='New Purchase Order'&&!b.disabled);i++)await pause();
    d.documentElement.dataset.theme=${JSON.stringify(req.query.theme==='dark'?'dark':'light')};
    [...d.querySelectorAll('button')].find(b=>b.textContent==='New Purchase Order').click();
  };</script>`);
});
for(const [name,width,height,theme] of [['desktop',1440,1000,'light'],['mobile',390,844,'dark']] as const){
  await new Promise<void>((done,reject)=>execFile('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless','--no-first-run','--disable-background-networking','--virtual-time-budget=5000','--window-size='+width+','+height,'--screenshot='+resolve('data/purchase-'+name+'.png'),f.base.slice(0,-4)+'/check/preview?theme='+theme+'&viewport='+width],{timeout:30000,windowsHide:true},error=>error?reject(error):done()));
}
await f.close();
console.log('Saved desktop and mobile purchase form previews in data.');
