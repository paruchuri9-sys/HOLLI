import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedPair,planReceive,planActivate,planSwap} from '../src/inventory.mjs';
const g={924:{game:'924',upc:'814542019242',price:2,qty:150},919:{game:'919',upc:'814542019198',price:1,qty:200}};
const raw=(game,prefix,ticket)=>game+prefix+ticket+'1234567890';
const pair1={upc:g[924].upc,raw:raw('924','123456','004')};
const pair2={upc:g[919].upc,raw:raw('919','223456','007')};
const key1='924-924123456',key2='919-919223456';
const boxes={1:{box:1,status:'ACTIVE',game:'924',prefix:'924123456',bookKey:key1,upc:g[924].upc,ticket:4,qty:150,price:2,baselineVerified:true},2:{box:2,status:'EMPTY',bookKey:null}};
const books={[key1]:{bookKey:key1,status:'ACTIVE',upc:g[924].upc},[key2]:{bookKey:key2,status:'RECEIVED_NOT_ACTIVATED',upc:g[919].upc}};
test('book identity uses game and prefix, not UPC',()=>{
 assert.equal(verifiedPair(pair1.upc,pair1.raw,g).key,key1);
 assert.throws(()=>verifiedPair(pair2.upc,pair1.raw,g),/barcodes do not match/);
});
test('receiving rejects duplicate and existing books',()=>{
 const p=planReceive({cashier:'Jane',receipt:'R1',pairs:[pair1,pair2]},g,{});
 assert.equal(p.items.length,2);
 assert.throws(()=>planReceive({cashier:'Jane',receipt:'R1',pairs:[pair1,pair1]},g,{}),/already recorded/);
 assert.throws(()=>planReceive({cashier:'Jane',receipt:'R1',pairs:[pair1]},g,books),/already recorded/);
});
test('activation requires received incoming book and confirmed ticket quantity',()=>{
 const p=planActivate({cashier:'Jane',box:2,upc:pair2.upc,raw:pair2.raw,confirmQty:200},g,books,boxes);
 assert.equal(p.pair.key,key2);assert.equal(p.box,2);
 assert.throws(()=>planActivate({cashier:'Jane',box:1,upc:pair2.upc,raw:pair2.raw,confirmQty:200},g,books,boxes),/active book/);
 assert.throws(()=>planActivate({cashier:'Jane',box:2,upc:pair2.upc,raw:pair2.raw,confirmQty:5},g,books,boxes),/larger than/);
});
test('swap rejects an open shift and a changed outgoing count',()=>{
 const v={cashier:'Jane',pairs:[{box:1,outgoing:pair1,incoming:pair2,confirmQty:200}]};
 assert.throws(()=>planSwap(v,g,books,boxes,'OPEN'),/shift is open/);
 const result=planSwap(v,g,books,boxes,'CLOSE');assert.equal(result.pairs[0].next.key,key2);
 assert.throws(()=>planSwap(v,g,books,{...boxes,1:{...boxes[1],ticket:3}},'CLOSE'),/last reconciled count/);
 assert.throws(()=>planSwap(v,g,books,{...boxes,1:{...boxes[1],baselineVerified:false}},'CLOSE'),/last reconciled count/);
});
