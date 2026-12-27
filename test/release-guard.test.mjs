import test from 'node:test';import assert from 'node:assert/strict';
import {writeGate} from '../src/release-guard.mjs';
test('all financial and inventory mutations fail closed without evidence',()=>{
 for(const path of ['/shift/submit','/shift/partial','/inventory/submit']){
  const r=writeGate(path,{});
  assert.equal(r.allowed,false);assert.equal(r.status,423);
 }
});
test('a partial set of flags cannot enable writes',()=>{
 const r=writeGate('/shift/submit',{HOLLI_WRITE_APPROVAL:'approved',HOLLI_TICKET_CONVENTION:'DESCENDING_VERIFIED',HOLLI_MIDSHIFT_LEDGER_VERIFIED:'true'});
 assert.equal(r.allowed,false);assert.deepEqual(r.unmet,['baseline']);
});
test('read-only checks remain available for a demo',()=>{
 for(const path of ['/health','/state','/shift/check','/inventory/preview'])assert.equal(writeGate(path,{}).allowed,true);
});
test('all independently verified release settings would be required',()=>{
 const env={HOLLI_WRITE_APPROVAL:'approved',HOLLI_TICKET_CONVENTION:'DESCENDING_VERIFIED',HOLLI_MIDSHIFT_LEDGER_VERIFIED:'true',HOLLI_BASELINE_EVIDENCE_VERIFIED:'true'};
 assert.equal(writeGate('/shift/submit',env).allowed,true);
});
