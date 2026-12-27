/* Fail-closed HOLLI write guard. A non-financial demo may be deployed with
 * read-only checks; production writes require separate, documented approval.
 * Setting GitHub deployment approval flags alone does not enable these writes.
 */
export function writeGate(path, env=process.env){
 const mutation=path==='/shift/submit'||path==='/shift/partial'||path==='/inventory/submit';
 if(!mutation)return {allowed:true};
 const prerequisites={
  release: env.HOLLI_WRITE_APPROVAL==='approved',
  direction:env.HOLLI_TICKET_CONVENTION==='DESCENDING_VERIFIED',
  ledger:env.HOLLI_MIDSHIFT_LEDGER_VERIFIED==='true',
  baseline:env.HOLLI_BASELINE_EVIDENCE_VERIFIED==='true'
 };
 if(Object.values(prerequisites).every(Boolean))return {allowed:true};
 return {allowed:false,status:423,error:'HOLLI financial/inventory submissions are disabled until the accounting and release checks are completed.',unmet:Object.keys(prerequisites).filter(k=>!prerequisites[k])};
}
