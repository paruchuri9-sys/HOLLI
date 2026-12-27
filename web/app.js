let apiUrl='',storeKey='',boxes={},observations={},selected=1,checked=null,pendingRaw=null,working=false;
const $=id=>document.getElementById(id);
const FIELDS=['online','onlineCash','lt','ht','noTax'];
const REGISTER_FIELDS=['closeCash','cash','card','checkAmount','payOut','report-date'];
const DRAFT='HOLLI-DRAFT-v1';
const type=()=>document.querySelector('input[name="type"]:checked').value;
function show(id,visible){$(id).classList.toggle('hidden',!visible)}
function message(text,kind=''){const el=$('scan-message');el.textContent=text;el.className='message '+kind}
function recheck(){checked=null;show('print-close',false);$('print-close').textContent='Print Closing Report';previewRegister();show('difference-details',false);$('check').textContent='Check Counts';$('summary').textContent='';show('summary',false);draft();draw()}
function draft(){
 const d={cashier:$('cashier').value,type:type(),observations,notes:$('notes').value,pos:Object.fromEntries(FIELDS.map(k=>[k,$(k).value])),register:Object.fromEntries(REGISTER_FIELDS.map(k=>[k,$(k).value]))};
 localStorage.setItem(DRAFT,JSON.stringify(d));
}
function restore(){
 try{const d=JSON.parse(localStorage.getItem(DRAFT)||'{}');$('cashier').value=d.cashier||'';observations=d.observations||{};$('notes').value=d.notes||'';if(d.type)document.querySelector('input[name="type"][value="'+d.type+'"]').checked=true;for(const k of FIELDS)$(k).value=d.pos?.[k]||'';for(const k of REGISTER_FIELDS)$(k).value=d.register?.[k]||''}catch{}
 if(!$('report-date').value){const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const p=Object.fromEntries(parts.map(p=>[p.type,p.value]));$('report-date').value=p.year+'-'+p.month+'-'+p.day;}
 show('pos-panel',type()==='CLOSE');show('register-panel',type()==='CLOSE');previewRegister();
}
function draw(){
 const grid=$('grid');grid.replaceChildren();
 for(let n=1;n<=16;n++){
  const o=observations[n],state=o?(o.kind==='EMPTY'?'empty':o.kind==='MANUAL'?'manual':'scanned'):'pending';
  const tile=document.createElement('button');tile.type='button';tile.className='tile '+state+(selected===n?' active':'');
  tile.setAttribute('aria-label','Box '+n+', '+(o?(o.kind==='EMPTY'?'empty':o.kind==='MANUAL'?'entered by hand':'scanned'):'not scanned'));
  const number=document.createElement('strong');number.textContent='Box '+n;const status=document.createElement('span');status.className='status';status.textContent=state==='pending'?'Not scanned':state==='scanned'?'✓ Scanned':state==='manual'?'✎ By hand':'Empty';
  const value=document.createElement('span');value.className='ticket';value.textContent=o?.kind==='EMPTY'?'Empty':o?.ticket===undefined?'—':String(o.ticket).padStart(3,'0');
  tile.append(number,value,status);tile.onclick=()=>{selected=n;$('selected-label').textContent='Box '+n+' is selected.';draw()};grid.append(tile);
 }
 const done=Object.keys(observations).length;$('count').textContent=done+' of 16 done';$('left').textContent=(16-done)+' left';$('bar').style.width=done/16*100+'%';
}
async function request(path,body){
 const r=await fetch(apiUrl+path,{method:body?'POST':'GET',headers:{'content-type':'application/json','x-store-key':storeKey},body:body?JSON.stringify(body):undefined});
 const result=await r.json();if(!r.ok)throw Error(result.error||'Connection failed');return result;
}
function registerInput(){return {date:$('report-date').value,closeCash:$('closeCash').value,cash:$('cash').value,card:$('card').value,check:$('checkAmount').value,payOut:$('payOut').value}}
function cents(value){if(String(value??'').trim()==='')return null;const n=Number(value);return Number.isFinite(n)&&n>=0&&Math.abs(n*100-Math.round(n*100))<1e-7?Math.round(n*100):null}
function fmt(c){return c===null?'Not entered':new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(c/100)}
function previewRegister(){
 const r=registerInput();const cash=cents(r.cash),card=cents(r.card),check=cents(r.check),close=cents(r.closeCash),pay=cents(r.payOut);
 const total=[cash,card,check].some(x=>x===null)?null:cash+card+check-(pay??0);
 const over=total===null||close===null?null:total-close;
 $('register-preview').textContent='Total (T): '+fmt(total)+'\nOver/Short (T − C): '+fmt(over)+(r.payOut.trim()===''?'\nPay Out was left blank. $0 is assumed for the preview; no Pay Out amount will be recorded.':'');
 return {total,over,payoutNotEntered:r.payOut.trim()===''};
}
function renderPrintReport(register,pos,cashierName=$('cashier').value.trim()){
 const report=$('print-report');report.replaceChildren();
 const heading=document.createElement('h2');heading.textContent='OLLI Liquor | Daily Closing Report';report.append(heading);
 const note=document.createElement('p');note.textContent='Date: '+(register?.date||'')+ '    Name: '+cashierName;report.append(note);
 const labels=[['Close Cash (C)',register?.closeCashCents],['Cash',register?.cashCents],['Card',register?.cardCents],['Check',register?.checkCents],['Pay Out',register?.payOutCents],['Total (T)',register?.totalCents],['Over/Short (T − C)',register?.overShortCents],['No Tax',register?.noTaxCents]];
 const table=document.createElement('table');for(const [name,val] of labels){const tr=document.createElement('tr'),th=document.createElement('th'),td=document.createElement('td');th.textContent=name;td.textContent=fmt(val??null);tr.append(th,td);table.append(tr)}report.append(table);
 const warning=document.createElement('p');warning.textContent=register?.payOutNotEntered?'Pay Out was not entered. A zero-dollar payout was assumed only for the total calculation.':'';report.append(warning);
 const lottery=document.createElement('p');lottery.textContent='Lottery expected: '+fmt(pos?.expectedCents??null)+' | Lottery Over/Short: '+fmt(pos?.overShortCents??null);report.append(lottery);
}
function payload(extra={}){
 return {cashier:$('cashier').value.trim(),type:type(),notes:$('notes').value,acknowledgedDifferences:$('ack').checked,observations:Object.values(observations),registerReport:registerInput(),...Object.fromEntries(FIELDS.map(k=>[k,$(k).value])),...extra};
}
async function processScan(raw,upc){
 if(working)return;working=true;
 try{
  const result=await request('/scan/resolve',{raw,upc});
  if(result.status==='SHORT_NEEDED'){pendingRaw=raw;show('short-panel',true);message(result.message,'warning');$('short').focus();return}
  show('short-panel',false);pendingRaw=null;
  if(result.status!=='MATCHED'){message(result.message||'The scan could not be counted.','error');return}
  const n=result.box,prior=observations[n];
  if(prior&&prior.raw===result.raw){message('Box '+n+' was already counted.');return}
  if(prior&&!confirm('Box '+n+' was already counted. Should its count be replaced?'))return;
  observations[n]={box:n,kind:'SCAN',ticket:result.ticket,raw:result.raw,scannedAt:new Date().toISOString()};
  selected=n;message('✓ Box '+n+' was scanned. Ticket '+String(result.ticket).padStart(3,'0')+'.');recheck();
 }catch(e){message(e.message,'error')}finally{working=false;if(!pendingRaw)$('scan').focus()}
}
function saveManual(){
 const s=$('manual-ticket').value.trim(),reason=$('manual-reason').value.trim();
 if(!/^\d{1,3}$/.test(s)||reason.length<3)return message('A ticket number and reason are needed.','warning');
 if(!boxes[selected]||boxes[selected].status!=='ACTIVE')return message('An active book was not found in this box.','error');
 if(Number(s)>=Number(boxes[selected].qty))return message('The ticket number is outside this book.','error');
 observations[selected]={box:selected,kind:'MANUAL',ticket:Number(s),reason};
 show('box-edit',false);message('Box '+selected+' was entered by hand.');recheck();
}
function showDifferences(list){
 const host=$('difference-details');host.replaceChildren();
 if(!list?.length){show('difference-details',false);return}
 const heading=document.createElement('h3');heading.textContent=list.length+' box(es) have different ticket counts.';
 const detail=document.createElement('details');const summary=document.createElement('summary');summary.textContent='Show ticket differences and last count times';detail.append(summary);
 for(const d of list){
  const p=document.createElement('p');
  let source=d.sourceType==='OPEN'||d.sourceType==='CLOSE'?d.sourceType+' Shift':d.sourceMethod==='MANUAL'?'Manual count':'Saved inventory position (not a verified scan)';
  let at=d.sourceAt?new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',year:'numeric',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(d.sourceAt)):'Time not recorded';
  p.textContent='Box '+d.box+': '+String(d.previous).padStart(3,'0')+' → '+String(d.current).padStart(3,'0')+'. Last source: '+source+'; '+at+'.';
  detail.append(p);
 }
 host.append(heading,detail);show('difference-details',true);
}
async function checkOrSubmit(){
 if(working)return;working=true;
 try{
  const data=payload();
  if(!checked){
   const r=await request('/shift/check',data);
   show('summary',true);showDifferences(r.differences);if(r.register?.totalCents!==null&&r.register){renderPrintReport(r.register,r.pos);show('print-close',r.ok&&type()==='CLOSE')}
   $('summary').textContent=(r.errors.length?'Needs attention:\n'+r.errors.join('\n'):'All counts were checked.')+(r.warnings.length?'\n\nReview:\n'+r.warnings.join('\n'):'')+(r.pos?'\n\nLottery Scratch-off '+fmt(r.pos.scratchCents)+'\nLottery Expected '+fmt(r.pos.expectedCents)+'\nLottery Over/Short '+fmt(r.pos.overShortCents):'')+(r.register?.totalCents!==null&&r.register?'\n\nRegister Total (T): '+fmt(r.register.totalCents)+'\nRegister Over/Short (T - C): '+fmt(r.register.overShortCents):'');
   show('ack-panel',r.errors.some(e=>e.includes('acknowledged')||e.includes('reviewed'))||(r.differences||[]).length>0);
   if(r.ok){checked=crypto.randomUUID();$('check').textContent='Submit Shift';message('Counts were checked. Submit may now be selected.')}else message('Some counts need attention.','warning');
  }else{
   const result=await request('/shift/submit',{...data,requestId:checked});
   if(result.error)throw Error(result.errors?.join('; ')||result.error);
   message('Shift was saved.','');
   alert('Shift was saved.');
   observations={};checked=null;$('ack').checked=false;show('ack-panel',false);localStorage.removeItem(DRAFT);$('check').textContent='Check Counts';show('summary',false);for(const k of [...FIELDS,...REGISTER_FIELDS])if(k!=='report-date')$(k).value='';show('print-close',false);await load();
  }
 }catch(e){message(e.message,'error')}finally{working=false}
}
async function savePartial(){
 if(!confirm('This count is incomplete. No ticket positions or sales will be updated. Save it for review?'))return;
 try{
  const data=payload({partialReason:$('partial-reason').value.trim(),requestId:crypto.randomUUID()});
  const r=await request('/shift/partial',data);if(r.error)throw Error(r.errors?.join('; ')||r.error);
  message('Partial count was saved for review.');show('partial-panel',false);alert('Partial count was saved for review.');
 }catch(e){message(e.message,'error')}
}
function showRecentReports(recent){
 const host=$('recent-close-list');host.replaceChildren();
 const reports=(recent||[]).filter(r=>r.type==='CLOSE'&&r.status==='COMMITTED'&&r.register);
 show('recent-close-panel',type()==='CLOSE');
 if(!reports.length){const p=document.createElement('p');p.textContent='No saved closing reports were found.';host.append(p);return}
 for(const r of reports){
  const line=document.createElement('div');line.className='recent-line';
  const label=document.createElement('span');label.textContent=(r.register.date||'Date not recorded')+' · '+r.cashier+' · Total '+fmt(r.register.totalCents);
  const btn=document.createElement('button');btn.className='secondary';btn.type='button';btn.textContent='View / Print';
  btn.onclick=()=>{renderPrintReport(r.register,r.pos,r.cashier);show('print-close',true);$('print-close').textContent='Print Saved Report';message('Saved closing report was opened for printing.')};
  line.append(label,btn);host.append(line);
 }
}
async function load(){
 const state=await request('/state');boxes=state.boxes||{};showRecentReports(state.recent||[]);draw();
}
async function start(){
 try{const config=await fetch('config.json',{cache:'no-store'}).then(x=>x.json());apiUrl=String(config.apiUrl||'').replace(/\/$/,'');if(!apiUrl)throw Error('The server address has not been configured.');
 storeKey=sessionStorage.getItem('HOLLI_STORE_KEY')||prompt('Store access code')||'';
 if(!storeKey)throw Error('A store access code is needed.');
 sessionStorage.setItem('HOLLI_STORE_KEY',storeKey);restore();await load();message('Scanner ready. A ticket may be scanned.');
 }catch(e){message(e.message,'error');return}
 $('scan').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();const raw=$('scan').value.trim();$('scan').value='';if(raw)processScan(raw)}});
 $('short').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('short-check').click()}});
 $('short-check').onclick=()=>{const upc=$('short').value.trim();$('short').value='';if(pendingRaw)processScan(pendingRaw,upc)};
 $('short-cancel').onclick=()=>{pendingRaw=null;show('short-panel',false);$('scan').focus()};
 $('manual').onclick=()=>{show('empty-edit',false);show('box-edit',true);$('edit-title').textContent='Box '+selected+' count';$('manual-ticket').focus()};
 $('save-manual').onclick=saveManual;
 $('mark-empty').onclick=()=>{show('box-edit',false);show('empty-edit',true);$('empty-title').textContent='Box '+selected+' empty';$('empty-hint').textContent=boxes[selected]?.status==='ACTIVE'?'This box has an active book. At Close, a sold-out book must be confirmed.':'This box was already empty.'};
 $('save-empty').onclick=()=>{if(boxes[selected]?.status==='ACTIVE'&&(type()!=='CLOSE'||!$('confirm-sold').checked))return message('A sold-out book must be confirmed at Close.','warning');observations[selected]={box:selected,kind:'EMPTY',confirmSoldOut:!!$('confirm-sold').checked};show('empty-edit',false);$('confirm-sold').checked=false;message('Box '+selected+' was marked empty.');recheck()};
 $('rescan').onclick=()=>{delete observations[selected];recheck();message('Box '+selected+' is ready to be scanned.');$('scan').focus()};
 $('check').onclick=checkOrSubmit;$('partial').onclick=()=>show('partial-panel',true);$('cancel-partial').onclick=()=>show('partial-panel',false);$('confirm-partial').onclick=savePartial;
 $('ack').addEventListener('change',recheck);
 for(const field of ['cashier','notes',...FIELDS,...REGISTER_FIELDS])$(field).addEventListener('input',recheck);
 document.querySelectorAll('input[name="type"]').forEach(r=>r.addEventListener('change',()=>{show('pos-panel',type()==='CLOSE');show('register-panel',type()==='CLOSE');show('recent-close-panel',type()==='CLOSE');recheck()}));
 $('print-close').onclick=()=>window.print();
 $('scan').focus();
}
start();
+(r.pos.scratchCents/100).toFixed(2)+'\nLottery Expected 
   show('ack-panel',r.errors.some(e=>e.includes('acknowledged')||e.includes('reviewed'))||(r.differences||[]).length>0);
   if(r.ok){checked=crypto.randomUUID();$('check').textContent='Submit Shift';message('Counts were checked. Submit may now be selected.')}else message('Some counts need attention.','warning');
  }else{
   const result=await request('/shift/submit',{...data,requestId:checked});
   if(result.error)throw Error(result.errors?.join('; ')||result.error);
   message('Shift was saved.','');
   alert('Shift was saved.');
   observations={};checked=null;$('ack').checked=false;show('ack-panel',false);localStorage.removeItem(DRAFT);$('check').textContent='Check Counts';show('summary',false);for(const k of FIELDS)$(k).value='';await load();
  }
 }catch(e){message(e.message,'error')}finally{working=false}
}
async function savePartial(){
 if(!confirm('This count is incomplete. No ticket positions or sales will be updated. Save it for review?'))return;
 try{
  const data=payload({partialReason:$('partial-reason').value.trim(),requestId:crypto.randomUUID()});
  const r=await request('/shift/partial',data);if(r.error)throw Error(r.errors?.join('; ')||r.error);
  message('Partial count was saved for review.');show('partial-panel',false);alert('Partial count was saved for review.');
 }catch(e){message(e.message,'error')}
}
async function load(){
 const state=await request('/state');boxes=state.boxes||{};draw();
}
async function start(){
 try{const config=await fetch('config.json',{cache:'no-store'}).then(x=>x.json());apiUrl=String(config.apiUrl||'').replace(/\/$/,'');if(!apiUrl)throw Error('The server address has not been configured.');
 storeKey=sessionStorage.getItem('HOLLI_STORE_KEY')||prompt('Store access code')||'';
 if(!storeKey)throw Error('A store access code is needed.');
 sessionStorage.setItem('HOLLI_STORE_KEY',storeKey);restore();await load();message('Scanner ready. A ticket may be scanned.');
 }catch(e){message(e.message,'error');return}
 $('scan').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();const raw=$('scan').value.trim();$('scan').value='';if(raw)processScan(raw)}});
 $('short').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('short-check').click()}});
 $('short-check').onclick=()=>{const upc=$('short').value.trim();$('short').value='';if(pendingRaw)processScan(pendingRaw,upc)};
 $('short-cancel').onclick=()=>{pendingRaw=null;show('short-panel',false);$('scan').focus()};
 $('manual').onclick=()=>{show('empty-edit',false);show('box-edit',true);$('edit-title').textContent='Box '+selected+' count';$('manual-ticket').focus()};
 $('save-manual').onclick=saveManual;
 $('mark-empty').onclick=()=>{show('box-edit',false);show('empty-edit',true);$('empty-title').textContent='Box '+selected+' empty';$('empty-hint').textContent=boxes[selected]?.status==='ACTIVE'?'This box has an active book. At Close, a sold-out book must be confirmed.':'This box was already empty.'};
 $('save-empty').onclick=()=>{if(boxes[selected]?.status==='ACTIVE'&&(type()!=='CLOSE'||!$('confirm-sold').checked))return message('A sold-out book must be confirmed at Close.','warning');observations[selected]={box:selected,kind:'EMPTY',confirmSoldOut:!!$('confirm-sold').checked};show('empty-edit',false);$('confirm-sold').checked=false;message('Box '+selected+' was marked empty.');recheck()};
 $('rescan').onclick=()=>{delete observations[selected];recheck();message('Box '+selected+' is ready to be scanned.');$('scan').focus()};
 $('check').onclick=checkOrSubmit;$('partial').onclick=()=>show('partial-panel',true);$('cancel-partial').onclick=()=>show('partial-panel',false);$('confirm-partial').onclick=savePartial;
 $('ack').addEventListener('change',recheck);
 for(const field of ['cashier','notes',...FIELDS])$(field).addEventListener('input',recheck);
 document.querySelectorAll('input[name="type"]').forEach(r=>r.addEventListener('change',()=>{show('pos-panel',type()==='CLOSE');recheck()}));
 $('scan').focus();
}
start();
+(r.pos.expectedCents/100).toFixed(2)+'\nLottery Over / Short 
   show('ack-panel',r.errors.some(e=>e.includes('acknowledged')||e.includes('reviewed'))||(r.differences||[]).length>0);
   if(r.ok){checked=crypto.randomUUID();$('check').textContent='Submit Shift';message('Counts were checked. Submit may now be selected.')}else message('Some counts need attention.','warning');
  }else{
   const result=await request('/shift/submit',{...data,requestId:checked});
   if(result.error)throw Error(result.errors?.join('; ')||result.error);
   message('Shift was saved.','');
   alert('Shift was saved.');
   observations={};checked=null;$('ack').checked=false;show('ack-panel',false);localStorage.removeItem(DRAFT);$('check').textContent='Check Counts';show('summary',false);for(const k of FIELDS)$(k).value='';await load();
  }
 }catch(e){message(e.message,'error')}finally{working=false}
}
async function savePartial(){
 if(!confirm('This count is incomplete. No ticket positions or sales will be updated. Save it for review?'))return;
 try{
  const data=payload({partialReason:$('partial-reason').value.trim(),requestId:crypto.randomUUID()});
  const r=await request('/shift/partial',data);if(r.error)throw Error(r.errors?.join('; ')||r.error);
  message('Partial count was saved for review.');show('partial-panel',false);alert('Partial count was saved for review.');
 }catch(e){message(e.message,'error')}
}
async function load(){
 const state=await request('/state');boxes=state.boxes||{};draw();
}
async function start(){
 try{const config=await fetch('config.json',{cache:'no-store'}).then(x=>x.json());apiUrl=String(config.apiUrl||'').replace(/\/$/,'');if(!apiUrl)throw Error('The server address has not been configured.');
 storeKey=sessionStorage.getItem('HOLLI_STORE_KEY')||prompt('Store access code')||'';
 if(!storeKey)throw Error('A store access code is needed.');
 sessionStorage.setItem('HOLLI_STORE_KEY',storeKey);restore();await load();message('Scanner ready. A ticket may be scanned.');
 }catch(e){message(e.message,'error');return}
 $('scan').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();const raw=$('scan').value.trim();$('scan').value='';if(raw)processScan(raw)}});
 $('short').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('short-check').click()}});
 $('short-check').onclick=()=>{const upc=$('short').value.trim();$('short').value='';if(pendingRaw)processScan(pendingRaw,upc)};
 $('short-cancel').onclick=()=>{pendingRaw=null;show('short-panel',false);$('scan').focus()};
 $('manual').onclick=()=>{show('empty-edit',false);show('box-edit',true);$('edit-title').textContent='Box '+selected+' count';$('manual-ticket').focus()};
 $('save-manual').onclick=saveManual;
 $('mark-empty').onclick=()=>{show('box-edit',false);show('empty-edit',true);$('empty-title').textContent='Box '+selected+' empty';$('empty-hint').textContent=boxes[selected]?.status==='ACTIVE'?'This box has an active book. At Close, a sold-out book must be confirmed.':'This box was already empty.'};
 $('save-empty').onclick=()=>{if(boxes[selected]?.status==='ACTIVE'&&(type()!=='CLOSE'||!$('confirm-sold').checked))return message('A sold-out book must be confirmed at Close.','warning');observations[selected]={box:selected,kind:'EMPTY',confirmSoldOut:!!$('confirm-sold').checked};show('empty-edit',false);$('confirm-sold').checked=false;message('Box '+selected+' was marked empty.');recheck()};
 $('rescan').onclick=()=>{delete observations[selected];recheck();message('Box '+selected+' is ready to be scanned.');$('scan').focus()};
 $('check').onclick=checkOrSubmit;$('partial').onclick=()=>show('partial-panel',true);$('cancel-partial').onclick=()=>show('partial-panel',false);$('confirm-partial').onclick=savePartial;
 $('ack').addEventListener('change',recheck);
 for(const field of ['cashier','notes',...FIELDS])$(field).addEventListener('input',recheck);
 document.querySelectorAll('input[name="type"]').forEach(r=>r.addEventListener('change',()=>{show('pos-panel',type()==='CLOSE');recheck()}));
 $('scan').focus();
}
start();
+(r.pos.overShortCents/100).toFixed(2):'')+(r.register?.totalCents!==null&&r.register?'\n\nRegister Total (T): '+fmt(r.register.totalCents)+'\nRegister Over/Short (T − C): '+fmt(r.register.overShortCents):'');
   show('ack-panel',r.errors.some(e=>e.includes('acknowledged')||e.includes('reviewed'))||(r.differences||[]).length>0);
   if(r.ok){checked=crypto.randomUUID();$('check').textContent='Submit Shift';message('Counts were checked. Submit may now be selected.')}else message('Some counts need attention.','warning');
  }else{
   const result=await request('/shift/submit',{...data,requestId:checked});
   if(result.error)throw Error(result.errors?.join('; ')||result.error);
   message('Shift was saved.','');
   alert('Shift was saved.');
   observations={};checked=null;$('ack').checked=false;show('ack-panel',false);localStorage.removeItem(DRAFT);$('check').textContent='Check Counts';show('summary',false);for(const k of FIELDS)$(k).value='';await load();
  }
 }catch(e){message(e.message,'error')}finally{working=false}
}
async function savePartial(){
 if(!confirm('This count is incomplete. No ticket positions or sales will be updated. Save it for review?'))return;
 try{
  const data=payload({partialReason:$('partial-reason').value.trim(),requestId:crypto.randomUUID()});
  const r=await request('/shift/partial',data);if(r.error)throw Error(r.errors?.join('; ')||r.error);
  message('Partial count was saved for review.');show('partial-panel',false);alert('Partial count was saved for review.');
 }catch(e){message(e.message,'error')}
}
async function load(){
 const state=await request('/state');boxes=state.boxes||{};draw();
}
async function start(){
 try{const config=await fetch('config.json',{cache:'no-store'}).then(x=>x.json());apiUrl=String(config.apiUrl||'').replace(/\/$/,'');if(!apiUrl)throw Error('The server address has not been configured.');
 storeKey=sessionStorage.getItem('HOLLI_STORE_KEY')||prompt('Store access code')||'';
 if(!storeKey)throw Error('A store access code is needed.');
 sessionStorage.setItem('HOLLI_STORE_KEY',storeKey);restore();await load();message('Scanner ready. A ticket may be scanned.');
 }catch(e){message(e.message,'error');return}
 $('scan').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();const raw=$('scan').value.trim();$('scan').value='';if(raw)processScan(raw)}});
 $('short').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('short-check').click()}});
 $('short-check').onclick=()=>{const upc=$('short').value.trim();$('short').value='';if(pendingRaw)processScan(pendingRaw,upc)};
 $('short-cancel').onclick=()=>{pendingRaw=null;show('short-panel',false);$('scan').focus()};
 $('manual').onclick=()=>{show('empty-edit',false);show('box-edit',true);$('edit-title').textContent='Box '+selected+' count';$('manual-ticket').focus()};
 $('save-manual').onclick=saveManual;
 $('mark-empty').onclick=()=>{show('box-edit',false);show('empty-edit',true);$('empty-title').textContent='Box '+selected+' empty';$('empty-hint').textContent=boxes[selected]?.status==='ACTIVE'?'This box has an active book. At Close, a sold-out book must be confirmed.':'This box was already empty.'};
 $('save-empty').onclick=()=>{if(boxes[selected]?.status==='ACTIVE'&&(type()!=='CLOSE'||!$('confirm-sold').checked))return message('A sold-out book must be confirmed at Close.','warning');observations[selected]={box:selected,kind:'EMPTY',confirmSoldOut:!!$('confirm-sold').checked};show('empty-edit',false);$('confirm-sold').checked=false;message('Box '+selected+' was marked empty.');recheck()};
 $('rescan').onclick=()=>{delete observations[selected];recheck();message('Box '+selected+' is ready to be scanned.');$('scan').focus()};
 $('check').onclick=checkOrSubmit;$('partial').onclick=()=>show('partial-panel',true);$('cancel-partial').onclick=()=>show('partial-panel',false);$('confirm-partial').onclick=savePartial;
 $('ack').addEventListener('change',recheck);
 for(const field of ['cashier','notes',...FIELDS])$(field).addEventListener('input',recheck);
 document.querySelectorAll('input[name="type"]').forEach(r=>r.addEventListener('change',()=>{show('pos-panel',type()==='CLOSE');recheck()}));
 $('scan').focus();
}
start();
