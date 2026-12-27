/* Pure port of the Apps Script v1.6 shift and long-barcode rules.
 * No database calls. Money is counted as integer cents.
 * Pack identity = game + first 9 long-barcode digits.
 * The scan's ticket position is digits 10-12 (zero based slice(9,12)).
 */
import {calculateClosingReport} from './closing-report.mjs';
export const BOX_COUNT=16;
const countsByPrice={1:200,2:150,3:100,5:60,10:30,20:30};
export function packKey(game,prefix){return String(game)+'-'+String(prefix)}
export function parseLong(raw){
 raw=String(raw??'').trim();
 if(!/^\d{22}$/.test(raw))return {status:'BAD_SCAN',message:'The long barcode was not read. Please scan it again.'};
 return {status:'PARSED',raw,game:raw.slice(0,3),prefix:raw.slice(0,9),ticket:Number(raw.slice(9,12))};
}
export function resolveScan(raw,upc,boxes,knownUpcs={}){
 const scan=parseLong(raw);if(scan.status!=='PARSED')return scan;
 const matches=Object.values(boxes).filter(b=>b?.status==='ACTIVE'&&String(b.game)===scan.game&&String(b.prefix)===scan.prefix);
 if(matches.length>1)return {status:'ERROR',message:'The same pack was found in more than one box. A manager check is needed.'};
 if(matches.length===1){
  const b=matches[0],n=Number(b.box);
  if(scan.ticket>=Number(b.qty))return {status:'BAD_SCAN',box:n,message:'The ticket number is outside this book. Please scan it again.'};
  if(upc&&String(upc)!==String(b.upc))return {status:'BAD_SCAN',box:n,message:'The short barcode does not match this pack.'};
  return {status:'MATCHED',box:n,ticket:scan.ticket,game:scan.game,packKey:packKey(scan.game,scan.prefix),raw:scan.raw,upc:String(b.upc),message:'Box '+n+' was scanned.'};
 }
 if(!upc)return {status:'SHORT_NEEDED',raw:scan.raw,game:scan.game,prefix:scan.prefix,message:'This pack was not found. The short barcode is needed.'};
 if(!/^\d{12}$/.test(String(upc)))return {status:'SHORT_NEEDED',raw:scan.raw,message:'The short barcode was not read. Please scan it again.'};
 if(knownUpcs[String(upc)]!==scan.game)return {status:'BAD_SCAN',message:'The two barcodes do not match. Please scan them again.'};
 return {status:'NOT_ACTIVE',raw:scan.raw,upc:String(upc),message:'This pack was not found in an active box. Activation must be checked.'};
}
export function money(value,label){
 if(value===null||value===undefined||value==='')throw Error(label+' was not entered.');
 const n=Number(value);if(!Number.isFinite(n)||n<0||!Number.isInteger(Math.round(n*100))||Math.abs(n*100-Math.round(n*100))>0.0000001)throw Error(label+' must be a nonnegative amount with at most two decimals.');
 return Math.round(n*100);
}
export function countShift(input,boxes,{partial=false,lastShiftType=null}={}){
 const errors=[],warnings=[],rows=[],differences=[],seen=new Set();const type=String(input.type||'').toUpperCase();
 if(!['OPEN','CLOSE'].includes(type))errors.push('An Open or Close selection is needed.');
 if(!String(input.cashier||'').trim()||String(input.cashier).trim().length<2)errors.push('Cashier name is needed.');
 const observations=Array.isArray(input.observations)?input.observations:[];
 for(const o of observations){
  const n=Number(o.box),b=boxes[n],kind=String(o.kind||'').toUpperCase();
  if(!Number.isInteger(n)||n<1||n>BOX_COUNT){errors.push('A valid box number is needed.');continue;}
  if(seen.has(n)){errors.push('Box '+n+' was counted more than once.');continue;}seen.add(n);
  if(!b){errors.push('Box '+n+' was not found in inventory.');continue;}
  if(kind==='EMPTY'){
   if(b.status==='EMPTY'){rows.push({box:n,kind,previous:null,ticket:null,sold:0,amountCents:0,source:'EMPTY_SLOT',bookKey:null});continue;}
   if(b.status==='SOLD_OUT'){rows.push({box:n,kind,previous:-1,ticket:-1,sold:0,amountCents:0,source:'ALREADY_SOLD_OUT',bookKey:packKey(b.game,b.prefix)});continue;}
   if(b.status!=='ACTIVE'){errors.push('Box '+n+' cannot be marked empty.');continue;}
   if(type==='OPEN'){errors.push('Box '+n+' has an active book. Its ticket count is needed at Open.');continue;}
   if(!o.confirmSoldOut){errors.push('Box '+n+': the sold-out book must be confirmed.');continue;}
   const prev=Number(b.ticket);
   if(b.baselineVerified===false||b.ticket===null||!Number.isInteger(prev)||prev<0||prev>=Number(b.qty)){errors.push('Box '+n+': a verified starting ticket count is needed.');continue;}
   rows.push({box:n,kind,previous:prev,ticket:-1,sold:prev+1,amountCents:(prev+1)*Math.round(Number(b.price)*100),source:'CONFIRMED_EMPTY',bookKey:packKey(b.game,b.prefix)});continue;
  }
  if(b.status!=='ACTIVE'){errors.push('Box '+n+' does not have an active book.');continue;}
  let ticket,raw=null,reason='';
  if(kind==='SCAN'){
   const parsed=parseLong(o.raw);
   if(parsed.status!=='PARSED'||parsed.game!==String(b.game)||parsed.prefix!==String(b.prefix)){errors.push('Box '+n+': the scan does not match the active pack.');continue;}
   ticket=parsed.ticket;raw=parsed.raw;
  }else if(kind==='MANUAL'){
   if(!/^\d{1,3}$/.test(String(o.ticket??''))){errors.push('Box '+n+': a ticket number is needed.');continue;}
   ticket=Number(o.ticket);reason=String(o.reason||'').trim();
   if(reason.length<3){errors.push('Box '+n+': a reason for manual entry is needed.');continue;}
   warnings.push('Box '+n+' was entered by hand.');
  }else{errors.push('Box '+n+': an approved count method is needed.');continue;}
  if(ticket<0||ticket>=Number(b.qty)){errors.push('Box '+n+': ticket number is outside the book.');continue;}
  const previous=b.ticket===null||b.ticket===undefined?null:Number(b.ticket);
  if(type==='CLOSE'&&(previous===null||b.baselineVerified===false)){errors.push('Box '+n+': a verified opening position is needed.');continue;}
  const sold=type==='CLOSE'?previous-ticket:0;
  if(type==='CLOSE'&&(sold<0||sold>Number(b.qty))){errors.push('Box '+n+': a pack change or an invalid ticket movement was found.');continue;}
  if(type==='OPEN'&&previous!==null&&previous!==ticket)differences.push({box:n,previous,current:ticket,
   sourceType:b.lastCountType||null,sourceAt:b.lastCountAt||b.updatedAt||null,
   sourceMethod:b.lastCountSource||b.origin||'UNKNOWN',
   isActualScan:b.lastCountSource==='SCAN_LONG'});
  rows.push({box:n,kind,previous,ticket,sold,amountCents:sold*Math.round(Number(b.price)*100),source:kind==='MANUAL'?'MANUAL':'SCAN_LONG',raw,reason,bookKey:packKey(b.game,b.prefix),scannedAt:String(o.scannedAt||'')});
 }
 const missing=Array.from({length:BOX_COUNT},(_,i)=>i+1).filter(n=>!seen.has(n));
 if(differences.length)warnings.push(differences.length+' of 16 boxes differ from the last saved ticket position. Review the dated box details.');
 if(!partial&&missing.length)errors.push(missing.length+' boxes still need counting: '+missing.join(', ')+'.');
 if(!partial&&type==='CLOSE'&&lastShiftType&&lastShiftType!=='OPEN')errors.push('A verified Open count was not recorded for this shift. The count may be saved as Partial, but sales cannot be assigned to this cashier.');
 if(!partial&&type==='OPEN'&&differences.length>0&&!input.acknowledgedDifferences)errors.push('Ticket differences need to be reviewed and acknowledged before opening the shift.');
 if(!partial&&type==='OPEN'&&lastShiftType==='OPEN'&&!input.acknowledgedDifferences)errors.push('The previous Close was not recorded. The new Open must be reviewed before saving.');
 if(partial&&observations.length===0)errors.push('At least one box count is needed.');
 let pos=null,register=null;
 if(type==='CLOSE'&&!partial){
  const closing=calculateClosingReport(input.registerReport,input.noTax);
  errors.push(...closing.errors);warnings.push(...closing.warnings);register=closing.report;
  try{
   const online=money(input.online,'Online Sales'),onlineCash=money(input.onlineCash,'Online Cashes'),lt=money(input.lt,'LT Cashes'),ht=money(input.ht,'HT Cashes'),noTax=money(input.noTax,'No Tax / POS');
   const scratch=rows.reduce((sum,r)=>sum+r.amountCents,0),cashes=onlineCash+lt+ht,expected=scratch+online-cashes;
   pos={scratchCents:scratch,onlineCents:online,cashesCents:cashes,expectedCents:expected,noTaxCents:noTax,overShortCents:noTax-expected};
  }catch(e){errors.push(e.message)}
 }
 if(type==='CLOSE'&&partial&&input.registerReport){
  const closing=calculateClosingReport(input.registerReport,input.noTax,{allowIncomplete:true});
  register=closing.report;errors.push(...closing.errors);warnings.push(...closing.warnings);
 }
 if(partial&&String(input.partialReason||'').trim().length<3)errors.push('A reason is needed to save a partial count.');
 return {ok:errors.length===0,errors,warnings,differences,rows,missing,pos,register,partial,covered:seen.size};
}
export function defaultQty(price){return countsByPrice[Number(price)]??null}
