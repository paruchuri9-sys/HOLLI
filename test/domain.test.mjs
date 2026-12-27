import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveScan,countShift,parseLong,defaultQty} from '../src/domain.mjs';
const raw=(g='924',p='123456',ticket='029')=>g+p+ticket+'1234567890';
const registerReport={date:'2026-12-23',closeCash:'100',cash:'50',card:'50',check:'0',payOut:'0'};
const boxes=Object.fromEntries(Array.from({length:16},(_,i)=>[i+1,{box:i+1,game:i===0?'924':String(800+i).padStart(3,'0'),prefix:i===0?'924123456':String(800+i).padStart(3,'0')+'123456',upc:'123456789012',qty:150,price:2,ticket:30,status:'ACTIVE'}]));
test('exact 22-digit scans and ticket 000 is unsold',()=>{
 assert.equal(raw().length,22);
 assert.equal(parseLong(raw('924','123456','000')).ticket,0);
 assert.equal(resolveScan(raw('924','123456','000'),'',boxes).ticket,0);
 assert.equal(parseLong('123').status,'BAD_SCAN');
});
test('arbitrary order resolves to the correct assigned box',()=>{assert.equal(resolveScan(raw('815','123456','027'),null,boxes).box,16);assert.equal(resolveScan(raw('801','123456','045'),null,boxes).box,2);});
test('recognized scan matches and unknown requests short UPC',()=>{
 assert.equal(resolveScan(raw(),null,boxes).box,1);
 assert.equal(resolveScan(raw('777','123456','001'),null,boxes).status,'SHORT_NEEDED');
});
test('UPC does not authorize unknown pack assignment',()=>{
 assert.equal(resolveScan(raw('777','123456','001'),'123456789012',boxes,{'123456789012':'777'}).status,'NOT_ACTIVE');
});
test('Close computes cents without floating-point drift',()=>{
 const observations=Array.from({length:16},(_,i)=>({box:i+1,kind:'MANUAL',ticket:'029',reason:'Barcode damaged'}));
 const result=countShift({type:'CLOSE',cashier:'Jane',observations,online:'10.25',onlineCash:'1.10',lt:'0',ht:'0',noTax:'41.05',registerReport},boxes);
 assert.equal(result.ok,true);
 assert.equal(result.pos.scratchCents,3200);
 assert.equal(result.pos.expectedCents,4115);
 assert.equal(result.pos.overShortCents, -10);
});
test('OPEN checks differences but does not record sales',()=>{
 const observations=Array.from({length:16},(_,i)=>({box:i+1,kind:'MANUAL',ticket:'029',reason:'Barcode damaged'}));
 const r=countShift({type:'OPEN',cashier:'Jane',observations,acknowledgedDifferences:true},boxes);
 assert.equal(r.ok,true);assert.equal(r.pos,null);
});
test('partial count is never marked as a completed shift',()=>{
 const r=countShift({type:'CLOSE',cashier:'Jane',observations:[{box:1,kind:'MANUAL',ticket:'029',reason:'Barcode damaged'}],partialReason:'Store closing'},boxes,{partial:true});
 assert.equal(r.ok,true);assert.equal(r.partial,true);assert.equal(r.covered,1);assert.equal(r.pos,null);
});
test('empty at Close counts final ticket, empty at Open requires correction',()=>{
 const b={...boxes};b[1]={...b[1],ticket:0};
 const rest=Array.from({length:15},(_,i)=>({box:i+2,kind:'MANUAL',ticket:'029',reason:'Barcode damaged'}));
 const close=countShift({type:'CLOSE',cashier:'Jane',observations:[{box:1,kind:'EMPTY',confirmSoldOut:true},...rest],online:'0',onlineCash:'0',lt:'0',ht:'0',noTax:'0',registerReport},b);
 assert.equal(close.rows.find(x=>x.box===1).sold,1);
 const open=countShift({type:'OPEN',cashier:'Jane',observations:[{box:1,kind:'EMPTY'},...rest]},b);
 assert.equal(open.ok,false);
});
test('quantity defaults preserved',()=>{assert.equal(defaultQty(1),200);assert.equal(defaultQty(5),60);assert.equal(defaultQty(20),30)});

test('legacy seeded positions cannot authorize a financial Close',()=>{
 const unverified={...boxes,1:{...boxes[1],baselineVerified:false}};
 const observations=Array.from({length:16},(_,i)=>({box:i+1,kind:'MANUAL',ticket:'029',reason:'Barcode damaged'}));
 const r=countShift({type:'CLOSE',cashier:'Jane',observations,online:'0',onlineCash:'0',lt:'0',ht:'0',noTax:'0',registerReport},unverified);
 assert.equal(r.ok,false);assert.match(r.errors.join(' '),/verified opening position/);
});

test('missing previous Close requires review before a new Open',()=>{
 const obs=Array.from({length:16},(_,i)=>({box:i+1,kind:'MANUAL',ticket:'030',reason:'Scanner unavailable'}));
 const blocked=countShift({type:'OPEN',cashier:'Jane',observations:obs},boxes,{lastShiftType:'OPEN'});
 assert.equal(blocked.ok,false);
 const reviewed=countShift({type:'OPEN',cashier:'Jane',acknowledgedDifferences:true,observations:obs},boxes,{lastShiftType:'OPEN'});
 assert.equal(reviewed.ok,true);
});
test('a Close without the preceding Open cannot post sales',()=>{
 const obs=Array.from({length:16},(_,i)=>({box:i+1,kind:'MANUAL',ticket:'029',reason:'Scanner unavailable'}));
 const blocked=countShift({type:'CLOSE',cashier:'Jane',observations:obs,online:'0',onlineCash:'0',lt:'0',ht:'0',noTax:'0',registerReport},boxes,{lastShiftType:'CLOSE'});
 assert.equal(blocked.ok,false);
 assert.match(blocked.errors.join(' '),/verified Open count/);
});
