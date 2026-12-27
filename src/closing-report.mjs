/* Register closing report is separate from the lottery POS reconciliation.
 * The paper form labels cash counted as Close Cash (C) and register channels
 * Cash, Card, Check, Pay Out. Total (T) = Cash + Card + Check - Pay Out.
 * Register Over/Short = T - C. Blank Pay Out stays null in stored evidence.
 */
import {money} from './domain.mjs';
const optionalMoney=(v,label)=>v===null||v===undefined||String(v).trim()===''?null:money(v,label);
export function calculateClosingReport(report, noTax, {allowIncomplete=false}={}){
 const errors=[],warnings=[];
 if(!report||typeof report!=='object'||Array.isArray(report)){
  return {ok:false,errors:['Daily closing report is needed.'],warnings,report:null};
 }
 const fields=[['closeCash','Close Cash (C)'],['cash','Cash'],['card','Card'],['check','Check']];
 const captured={};
 for(const [key,label] of fields){
  try{captured[key+'Cents']=optionalMoney(report[key],label)}catch(e){errors.push(e.message);captured[key+'Cents']=null}
  if(captured[key+'Cents']===null&&!allowIncomplete)errors.push(label+' was not entered.');
 }
 try{captured.payOutCents=optionalMoney(report.payOut,'Pay Out')}catch(e){errors.push(e.message);captured.payOutCents=null}
 try{captured.noTaxCents=optionalMoney(noTax,'No Tax / POS')}catch(e){errors.push(e.message);captured.noTaxCents=null}
 if(captured.noTaxCents===null&&!allowIncomplete)errors.push('No Tax / POS was not entered.');
 const day=String(report.date||'').trim();
 if(day&&!/^\d{4}-\d{2}-\d{2}$/.test(day))errors.push('The report date must be a valid YYYY-MM-DD date.');
 else if(day&&!Number.isFinite(Date.parse(day+'T12:00:00Z')))errors.push('The report date was not recognized.');
 if(!day&&!allowIncomplete)errors.push('Report date is needed.');
 const all=fields.every(([key])=>captured[key+'Cents']!==null);
 const estimatedPayout=captured.payOutCents===null;
 if(estimatedPayout&&all)warnings.push('Pay Out was left blank; $0.00 was used for the calculation. No Pay Out amount was recorded.');
 const totalCents=all?captured.cashCents+captured.cardCents+captured.checkCents-(captured.payOutCents??0):null;
 const overShortCents=totalCents===null||captured.closeCashCents===null?null:totalCents-captured.closeCashCents;
 return {ok:errors.length===0,errors,warnings,report:{date:day||null,...captured,totalCents,overShortCents,payOutNotEntered:estimatedPayout,calculation:'cash + card + check - payout; blank payout assumed zero for calculation only'}};
}
