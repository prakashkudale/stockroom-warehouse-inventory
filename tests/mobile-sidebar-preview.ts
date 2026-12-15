import { fixture } from './fixture.ts';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
const f=await fixture(resolve('dist'));
const owner=await f.register('mobile-preview@example.test','Mobile Preview');
await owner.account.call('/organizations/'+owner.organization.id+'/categories','POST',{name:'Drinkware'});
f.app.get('/check/mobile-preview',(_req,res)=>{
 res.set('set-cookie',owner.account.cookie()+'; Path=/; HttpOnly; SameSite=Lax');
 res.set('Content-Security-Policy',"default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'");
 res.send(`<style>html,body{margin:0;height:100%;background:#203a3d}iframe{width:425px;height:824px;border:0;display:block;margin:auto}</style><iframe src="/products"></iframe><script>const frame=document.querySelector('iframe');frame.onload=async()=>{const d=frame.contentDocument;for(let i=0;i<80&&!d.querySelector('.app-shell');i++)await new Promise(r=>setTimeout(r,100));d.documentElement.dataset.theme='light';if(location.search.includes('open'))d.querySelector('.mobile-nav-toggle').click();if(location.search.includes('dropdown')){for(let i=0;i<80&&!d.querySelector('.catalog-filters [aria-label="Category"]');i++)await new Promise(r=>setTimeout(r,100));d.querySelector('.catalog-filters [aria-label="Category"]').click();}};</script>`);
});
for(const mode of ['closed','open','dropdown'])await new Promise<void>((done,reject)=>execFile('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless','--no-first-run','--disable-background-networking','--virtual-time-budget=5000','--window-size=425,824','--screenshot='+resolve('data/mobile-sidebar-'+mode+'.png'),f.base.slice(0,-4)+'/check/mobile-preview?'+mode],{timeout:30000,windowsHide:true},error=>error?reject(error):done()));
await f.close();
console.log('Saved mobile sidebar screenshots.');
