'use strict';
(()=>{
const byId=id=>document.getElementById(id);
const form=byId('entry'),box=byId('pass'),notice=byId('message'),go=byId('open'),buttonText=byId('caption'),eye=byId('show'),track=byId('meter');
const enc=new TextEncoder(),dec=new TextDecoder();
let working=false,unlocked=false,wrapped=null;
const bytes=s=>Uint8Array.from(s.match(/../g),x=>parseInt(x,16));
const keyOf=(raw,uses)=>crypto.subtle.importKey('raw',raw,'AES-GCM',false,uses);
const unseal=async(k,u,label)=>new Uint8Array(await crypto.subtle.decrypt(
 {name:'AES-GCM',iv:u.subarray(0,12),additionalData:enc.encode('letter/v1/'+label)},k,u.subarray(12)));
function inform(message,error=false){
 notice.textContent=message;notice.classList.toggle('error',error);box.setAttribute('aria-invalid',String(error))
}
function progress(n){
 track.style.setProperty('--p',n+'%');buttonText.textContent='正在拆信 · '+n+'%'
}
async function request(file,large=false){
 const c=new AbortController(),timeout=setTimeout(()=>c.abort(),120000);
 try{
  const r=await fetch(file,{credentials:'omit',referrerPolicy:'no-referrer',signal:c.signal,redirect:'error'});
  if(!r.ok)throw Error('network');
  const total=Number(r.headers.get('content-length'));
  if(!large||!r.body||!total||total>40e6)return new Uint8Array(await r.arrayBuffer());
  const reader=r.body.getReader(),list=[];let size=0;
  for(;;){
   const {done,value}=await reader.read();if(done)break;
   size+=value.length;list.push(value);progress(Math.min(95,Math.floor(size*95/total)));
  }
  return new Uint8Array(await new Blob(list).arrayBuffer())
 }finally{clearTimeout(timeout)}
}
async function savedGames(k){
 const prefix='haru-letter.saves.1.',store=new Map(),versions=new Map();
 let enabled=true;
 try{
  const test=prefix+'test';localStorage.setItem(test,'1');localStorage.removeItem(test);
  for(const name of ['cfg','slots','gallery']){
   const s=localStorage.getItem(prefix+name);
   if(s)try{
    const packet=Uint8Array.from(atob(s),v=>v.charCodeAt(0));
    const item=await unseal(k,packet,'save/'+name);
    store.set(name,JSON.parse(dec.decode(item)));
   }catch{}
  }
 }catch{enabled=false}
 async function commit(name,snapshot,id){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode('letter/v1/save/'+name)},k,snapshot);
  if(versions.get(name)!==id)return;
  const raw=new Uint8Array(12+data.byteLength);raw.set(iv);raw.set(new Uint8Array(data),12);
  let s='';for(let p=0;p<raw.length;p+=8192)s+=String.fromCharCode(...raw.subarray(p,p+8192));
  localStorage.setItem(prefix+name,btoa(s))
 }
 return {get available(){return enabled},get:name=>store.get(name),
  put(name,value){
   store.set(name,value);if(!enabled)return false;
   const id=(versions.get(name)||0)+1;versions.set(name,id);
   commit(name,enc.encode(JSON.stringify(value)),id).catch(()=>{
    enabled=false;const msg=byId('notice');if(!msg)return;
    msg.textContent='浏览器未能保存进度，请检查存储空间。';msg.classList.add('show');
    setTimeout(()=>msg.classList.remove('show'),3200)
   });
   return true
  }}
}
async function launch(raw,key){
 const indexSize=new DataView(raw.buffer,raw.byteOffset,4).getUint32(0),start=4+indexSize;
 const index=JSON.parse(dec.decode(raw.subarray(4,start)));
 const asset=Object.create(null),parts=Object.create(null);
 let offset=start;
 for(const [name,size,mime] of index){
  if(!Number.isSafeInteger(size)||size<0||offset+size>raw.length)throw Error('invalid');
  const content=raw.subarray(offset,offset+size);offset+=size;
  if(mime)asset[name]=URL.createObjectURL(new Blob([content],{type:mime}));
  else parts[name]=dec.decode(content)
 }
 if(offset!==raw.length||!parts.main||!parts.theme||!parts.content)throw Error('invalid');
 const map=s=>s.replace(/assets\/[\w.\/-]+/g,path=>{
  if(!asset[path])throw Error('incomplete');
  return asset[path]
 });
 const style=document.createElement('style');style.textContent=map(parts.theme);
 const page=document.createElement('template');page.innerHTML=map(parts.content);
 const vault=await savedGames(key);
 const script=document.createElement('script');
 script.src=URL.createObjectURL(new Blob(["((asset,vault)=>{\n",parts.main,"\n})(window.__openLetter.assets,window.__openLetter.saves);"],{type:'text/javascript'}));
 const ready=new Promise((ok,fail)=>{script.onload=ok;script.onerror=fail});
 window.__openLetter={assets:asset,saves:vault};
 document.head.append(style);
 document.body.replaceChildren(page.content);
 byId('entryTheme').remove();document.body.removeAttribute('class');
 document.head.append(script);
 try{await ready;if(!byId('game')?.querySelector('#petals .petal'))throw Error('start')}
 finally{delete window.__openLetter;URL.revokeObjectURL(script.src)}
 unlocked=true;
}
function setVisible(show){
 box.type=show?'text':'password';eye.setAttribute('aria-pressed',String(show));
 eye.setAttribute('aria-label',show?'隐藏密钥':'显示密钥')
}
eye.addEventListener('click',()=>setVisible(box.type==='password'));
box.addEventListener('input',()=>{if(!working)inform('')});
window.addEventListener('pagehide',()=>{box.value='';if(unlocked)document.body.style.visibility='hidden'});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
form.addEventListener('submit',async e=>{
 e.preventDefault();if(working)return;
 if(!window.crypto?.subtle){inform('请用 Safari 或 Chrome 打开原始网址。',true);return}
 let s=box.value.normalize('NFKC').replace(/[\s–—-]/g,'');
 if(!/^[a-f0-9]{32}$/i.test(s)){inform('密钥格式不完整，请粘贴整串密钥。',true);box.focus();return}
 working=true;box.readOnly=true;go.disabled=eye.disabled=true;setVisible(false);inform('');
 form.setAttribute('aria-busy','true');buttonText.textContent='正在核对密钥';
 let stage='fetch';
 try{
  const rawKey=bytes(s);s='';box.value='';
  const k=await keyOf(rawKey,['encrypt','decrypt']);rawKey.fill(0);
  if(!wrapped)wrapped=await request('stamp.bin');
  if(wrapped.length!==60){wrapped=null;throw Error('stamp')}
  stage='verify';
  const contentKey=await unseal(k,wrapped,'key');
  const bodyKey=await keyOf(contentKey,['decrypt']);contentKey.fill(0);
  box.value='';stage='fetch';progress(0);
  const packet=await request('letter.bin',true);progress(96);stage='content';
  const raw=await unseal(bodyKey,packet,'content');progress(100);
  stage='start';await launch(raw,k)
 }catch{
  if(!form.isConnected){
    document.body.replaceChildren();document.body.style.cssText='display:grid;place-content:center;text-align:center;padding:24px;background:#fff;color:#334760';
    const t=document.createElement('p');t.textContent='游戏加载失败。请使用 Safari 或 Chrome 重新打开。';
    const b=document.createElement('button');b.textContent='重新打开';b.onclick=()=>location.reload();document.body.append(t,b);return
  }
  box.readOnly=false;go.disabled=eye.disabled=false;form.removeAttribute('aria-busy');
  buttonText.textContent='拆开来信';track.style.setProperty('--p','0%');working=false;
  if(stage==='verify'){box.value='';inform('密钥不正确，请重新粘贴。',true);box.focus()}
  else if(stage==='fetch')inform('下载中断，请检查网络后重试。',true);
  else {wrapped=null;inform('来信未能完整打开，请刷新页面再试。',true)}
 }
});
})();