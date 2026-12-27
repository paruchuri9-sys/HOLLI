import test from 'node:test';import assert from 'node:assert/strict';
import {calculateClosingReport} from '../src/closing-report.mjs';
const report={date:'2026-12-23',closeCash:'4968.67',cash:'1325.00',card:'3349.67',check:'291.48',payOut:''};
test('paper report example reconciles exactly and blank Pay Out is not entered zero',()=>{
 const r=calculateClosingReport(report,'106.00');
 assert.equal(r.ok,true);assert.equal(r.report.totalCents,496615);assert.equal(r.report.overShortCents,-252);
 assert.equal(r.report.closeCashCents,496867);assert.equal(r.report.noTaxCents,10600);
 assert.equal(r.report.payOutCents,null);assert.equal(r.report.payOutNotEntered,true);
 assert.match(r.warnings.join(' '),/left blank/);
});
test('explicit payout reduces reported total',()=>{
 const r=calculateClosingReport({...report,payOut:'10.25'},'106.00');
 assert.equal(r.report.totalCents,495590);assert.equal(r.report.overShortCents,-1277);assert.equal(r.report.payOutCents,1025);
});
test('required fields missing are not silently converted to zeros',()=>{
 const r=calculateClosingReport({...report,card:''},'106.00');
 assert.equal(r.ok,false);assert.equal(r.report.totalCents,null);
 assert.match(r.errors.join(' '),/Card was not entered/);
});
test('invalid amounts and dates are rejected',()=>{
 const r=calculateClosingReport({...report,closeCash:'-1',cash:'1.999',date:'12/23/26'},'106.00');
 assert.equal(r.ok,false);assert.ok(r.errors.length>=3);
});
