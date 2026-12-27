let apiUrl='',storeKey='',state=null,received=[],upcs=[],longs=[],ready={};
const $=id=>document.getElementById(id);
const setResponse=(text,error=false)=>{const el=$('response');el.textContent=text;el.style.color=error?'#a52e2e':'#195840';el.classList.remove('hidden')};
const disableAll=()=>{for(const a of ['receive','act','swap']){$(a+'-submit').disabled=true;ready[a]=null}};
const request=async(path,body)=>{
 const r=await fetch(apiUrl+path,{method:body?'POST':'GET',headers:{'content-type':'application/json','x-store-key':storeKey},body:body?JSON.stringify(body):undefined});
 const j=await r.json();if(!r.ok)throw Error(j.error||'The request could not be completed.');return j;
};
const context=()=>({cashier:$('cashier').value.trim()});
function show(panel){
 document.querySelectorAll('.inv-panel').forEach(x=>x.classList.toggle('hidden',x.id!==panel));
 document.querySelectorAll('.inv-tab').forEach(x=>x.classList.toggle('primary',x.dataset.panel===panel));
 disableAll();$('response').classList.add('hidden');
}
function acceptBarcode(text){
 const token=String(text||'').trim();if(!/^\d{12}$/.test(token)&&!/^\d{22}$/.test(token))throw Error('A complete 12-digit or 22-digit barcode is needed.');
 if(token.length===12)upcs.push(token);else longs.push(token);
 pairPending();
}
function pairPending(){
 for(let i=longs.length-1;i>=0;i--){
  const token=longs[i],game=token.slice(0,3);
  const index=upcs.findIndex(u=>state.games.some(g=>String(g.game)===game&&String(g.upc)===u));
  if(index<0)continue;
  const upc=upcs.splice(index,1)[0];received.push({upc,raw:token});longs.splice(i,1);
 }
 $('receive-items').textContent=received.length+' complete book(s). '+upcs.length+' short barcode(s) and '+longs.length+' long barcode(s) still need a match.';
}
async function preview(action,data,button){
 try{const r=await request('/inventory/preview',{action,...context(),...data});ready[button]={action,...context(),...data,requestId:crypto.randomUUID()};$(button+'-submit').disabled=false;
 setResponse('Ready to save: '+(action==='RECEIVE'?r.items.length+' book(s)':action==='ACTIVATE'?'Box '+r.box+' / '+r.pair.key:r.pairs.length+' box(es)')+'. No changes were made yet.');
 }catch(e){ready[button]=null;$(button+'-submit').disabled=true;setResponse(e.message,true)}
}
async function submit(button){
 const data=ready[button];if(!data)return;
 if(!confirm('The checked inventory changes will now be saved. Continue?'))return;
 try{const r=await request('/inventory/submit',data);setResponse('Inventory was saved. Reference: '+r.id);ready[button]=null;$(button+'-submit').disabled=true;
  if(button==='receive'){received=[];upcs=[];longs=[];pairPending();$('receipt').value=''}
  state=await request('/inventory/state');
 }catch(e){setResponse(e.message,true)}
}
function makePair(){
 const panel=document.createElement('div');panel.className='editor swap-pair';panel.innerHTML='<label>Box <input class="sp-box" inputmode="numeric" placeholder="1 to 16"></label><label>Outgoing short barcode <input class="sp-out-upc" inputmode="numeric" placeholder="12 digits"></label><label>Outgoing long barcode <input class="sp-out-long" inputmode="numeric" placeholder="22 digits"></label><label>Incoming short barcode <input class="sp-in-upc" inputmode="numeric" placeholder="12 digits"></label><label>Incoming long barcode <input class="sp-in-long" inputmode="numeric" placeholder="22 digits"></label><label>Incoming ticket quantity <input class="sp-qty" inputmode="numeric" placeholder="Confirmed quantity"></label><button type="button" class="secondary sp-remove">Remove this box</button>';
 panel.querySelector('.sp-remove').onclick=()=>{panel.remove();disableAll()};
 panel.querySelectorAll('input').forEach(i=>i.addEventListener('input',disableAll));
 $('swap-rows').append(panel);
}
function swapData(){return {pairs:Array.from(document.querySelectorAll('.swap-pair')).map(p=>({box:p.querySelector('.sp-box').value,outgoing:{upc:p.querySelector('.sp-out-upc').value,raw:p.querySelector('.sp-out-long').value},incoming:{upc:p.querySelector('.sp-in-upc').value,raw:p.querySelector('.sp-in-long').value},confirmQty:p.querySelector('.sp-qty').value})),notes:$('swap-notes').value}}
async function start(){
 try{const config=await fetch('config.json',{cache:'no-store'}).then(x=>x.json());apiUrl=String(config.apiUrl||'').replace(/\/$/,'');storeKey=sessionStorage.getItem('HOLLI_STORE_KEY')||prompt('Store access code')||'';if(!storeKey)throw Error('A store access code is needed.');sessionStorage.setItem('HOLLI_STORE_KEY',storeKey);state=await request('/inventory/state')}
 catch(e){setResponse(e.message,true);return}
 document.querySelectorAll('.inv-tab').forEach(b=>b.onclick=()=>show(b.dataset.panel));
 $('receive-scan').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();const t=e.target.value.trim();e.target.value='';try{acceptBarcode(t);disableAll();setResponse('The barcode was recorded.')}catch(err){setResponse(err.message,true)}}});
 $('receive-check').onclick=()=>{if(upcs.length||longs.length)return setResponse('Some barcode pairs are incomplete. Scan the missing barcodes.',true);preview('RECEIVE',{receipt:$('receipt').value,pairs:received},'receive')};
 $('receive-clear').onclick=()=>{if(confirm('Unsaved shipment scans will be cleared. Continue?')){received=[];upcs=[];longs=[];pairPending();disableAll()}};
 $('act-check').onclick=()=>preview('ACTIVATE',{box:$('act-box').value,upc:$('act-upc').value,raw:$('act-long').value,confirmQty:$('act-qty').value,previousFullySold:$('act-sold').checked},'act');
 $('swap-check').onclick=()=>preview('SWAP',swapData(),'swap');
 $('swap-add').onclick=makePair;makePair();
 for(const a of ['receive','act','swap'])$(a+'-submit').onclick=()=>submit(a);
 document.querySelectorAll('input,textarea').forEach(i=>i.addEventListener('input',()=>{if(!i.matches('#receive-scan'))disableAll()}));
 $('receive-scan').focus();show('receive-panel');
}
start();
