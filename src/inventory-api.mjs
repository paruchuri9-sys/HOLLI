/* DynamoDB atomic inventory operations. Public callers must go through
   the authenticated Lambda handler. No direct external invocation allowed.
 */
import {createHash,randomUUID} from 'node:crypto';
import {QueryCommand,GetCommand,TransactWriteCommand} from '@aws-sdk/lib-dynamodb';
import {planReceive,planActivate,planSwap} from './inventory.mjs';
const STORE='STORE#OLLI';
const bsk=n=>'BOX#'+String(n).padStart(2,'0');
async function query(db,table,prefix){
 const items=[];let start;
 do{const r=await db.send(new QueryCommand({TableName:table,KeyConditionExpression:'PK = :p AND begins_with(SK,:s)',ExpressionAttributeValues:{':p':STORE,':s':prefix},ExclusiveStartKey:start,ConsistentRead:true}));items.push(...(r.Items||[]));start=r.LastEvaluatedKey}while(start);
 return items;
}
async function get(db,table,sk){
 const r=await db.send(new GetCommand({TableName:table,Key:{PK:STORE,SK:sk},ConsistentRead:true}));return r.Item||null;
}
async function context(db,table){
 const [allBooks,allGames,allBoxes,shift]=await Promise.all([query(db,table,'BOOK#'),query(db,table,'GAME#'),query(db,table,'BOX#'),get(db,table,'STATE#SHIFT')]);
 const games=Object.fromEntries(allGames.map(g=>[String(g.game),g]));
 const books=Object.fromEntries(allBooks.map(b=>[b.bookKey,b]));
 const boxes=Object.fromEntries(allBoxes.map(b=>[Number(b.box),b]));
 return {games,books,boxes,shift};
}
export async function inventoryPreview(db,table,action,input){
 const ctx=await context(db,table);
 if(action==='RECEIVE')return planReceive(input,ctx.games,ctx.books);
 if(action==='ACTIVATE')return planActivate(input,ctx.games,ctx.books,ctx.boxes);
 if(action==='SWAP')return planSwap(input,ctx.games,ctx.books,ctx.boxes,ctx.shift?.lastType);
 throw Error('The inventory action was not recognized.');
}
function receiptKey(s){return 'RECEIPT#'+createHash('sha256').update(s).digest('hex')}
function idem(id){if(!/^[a-f0-9-]{20,60}$/i.test(String(id||'')))throw Error('The submission ID is invalid.');return 'IDEMP#'+id}
const put=(table,item)=>({Put:{TableName:table,Item:item,ConditionExpression:'attribute_not_exists(PK)'}});
const event=(action,who,data,now)=>({PK:STORE,SK:'EVENT#'+now+'#'+randomUUID(),action,cashier:who,at:now,...data});
function shiftGuard(table,state){
 if(!state)return null;
 return {ConditionCheck:{TableName:table,Key:{PK:STORE,SK:'STATE#SHIFT'},ConditionExpression:'lastType <> :open AND lastAt = :at',ExpressionAttributeValues:{':open':'OPEN',':at':state.lastAt}}};
}
export async function inventorySubmit(db,table,action,input){
 const key=idem(input.requestId),previous=await get(db,table,key);
 if(previous)return {status:previous.status,existing:true,id:input.requestId};
 const ctx=await context(db,table),plan=action==='RECEIVE'?planReceive(input,ctx.games,ctx.books):action==='ACTIVATE'?planActivate(input,ctx.games,ctx.books,ctx.boxes):action==='SWAP'?planSwap(input,ctx.games,ctx.books,ctx.boxes,ctx.shift?.lastType):null;
 if(!plan)throw Error('The inventory action was not recognized.');
 const now=new Date().toISOString(),who=plan.cashier,tx=[put(table,{PK:STORE,SK:key,status:'COMMITTED',action,at:now})];
 if(action==='RECEIVE'){
  if(await get(db,table,receiptKey(plan.receipt)))throw Error('This shipment receipt was already received.');
  tx.push(put(table,{PK:STORE,SK:receiptKey(plan.receipt),receipt:plan.receipt,at:now,cashier:who,bookCount:plan.items.length}));
  for(const b of plan.items){
   tx.push(put(table,{PK:STORE,SK:'BOOK#'+b.key,bookKey:b.key,game:b.game,prefix:b.prefix,upc:b.upc,raw:b.raw,shipmentReceiptKey:receiptKey(plan.receipt),qty:b.qty,status:'RECEIVED_NOT_ACTIVATED',box:null,receivedAt:now,origin:'HOLLI_RECEIPT_SCAN'}));
   tx.push(put(table,event('RECEIVE',who,{bookKey:b.key,shipment:receiptKey(plan.receipt)},now)));
  }
 }
 if(action==='ACTIVATE'){
  const {pair,box,qty,previous:old}=plan;
  tx.push({Update:{TableName:table,Key:{PK:STORE,SK:bsk(box)},
   UpdateExpression:'SET game = :game, prefix = :prefix, bookKey = :book, upc = :upc, price = :price, qty = :qty, ticket = :ticket, #status = :active, updatedAt = :at, baselineVerified = :false, origin = :origin',
   ConditionExpression:'#status = :was AND bookKey = :old',
   ExpressionAttributeNames:{'#status':'status'},
   ExpressionAttributeValues:{':game':pair.game,':prefix':pair.prefix,':book':pair.key,':upc':pair.upc,':price':pair.price,':qty':qty,':ticket':pair.ticket,':active':'ACTIVE',':was':old.status,':old':old.bookKey??null,':at':now,':false':false,':origin':'HOLLI_ACTIVATE_SCAN'}}});
  tx.push({Update:{TableName:table,Key:{PK:STORE,SK:'BOOK#'+pair.key},
   UpdateExpression:'SET #status = :active, box = :box, qty = :qty, activatedAt = :at',
   ConditionExpression:'#status = :received',
   ExpressionAttributeNames:{'#status':'status'},
   ExpressionAttributeValues:{':active':'ACTIVE',':received':'RECEIVED_NOT_ACTIVATED',':box':box,':qty':qty,':at':now}}});
  tx.push(put(table,event('ACTIVATE',who,{bookKey:pair.key,box,qty,previousBookKey:old.bookKey||null},now)));
 }
 if(action==='SWAP'){
  const guard=shiftGuard(table,ctx.shift);if(guard)tx.push(guard);
  for(const pair of plan.pairs){
   const {box,old,out,next,qty}=pair;
   tx.push({Update:{TableName:table,Key:{PK:STORE,SK:bsk(box)},
    UpdateExpression:'SET game = :game, prefix = :prefix, bookKey = :book, upc = :upc, price = :price, qty = :qty, ticket = :ticket, #status = :active, updatedAt = :at, baselineVerified = :false, origin = :origin',
    ConditionExpression:'#status = :oldStatus AND bookKey = :oldBook AND ticket = :oldTicket',
    ExpressionAttributeNames:{'#status':'status'},
    ExpressionAttributeValues:{':game':next.game,':prefix':next.prefix,':book':next.key,':upc':next.upc,':price':next.price,':qty':qty,':ticket':next.ticket,':active':'ACTIVE',':oldStatus':old.status,':oldBook':old.bookKey,':oldTicket':old.ticket,':at':now,':false':false,':origin':'HOLLI_SWAP_SCAN'}}});
   tx.push({Update:{TableName:table,Key:{PK:STORE,SK:'BOOK#'+out.key},
    UpdateExpression:'SET #status = :removed, box = :none, removedAt = :at',
    ConditionExpression:'#status = :prior',
    ExpressionAttributeNames:{'#status':'status'},
    ExpressionAttributeValues:{':removed':'REMOVED',':prior':old.status,':none':null,':at':now}}});
   tx.push({Update:{TableName:table,Key:{PK:STORE,SK:'BOOK#'+next.key},
    UpdateExpression:'SET #status = :active, box = :box, qty = :qty, activatedAt = :at',
    ConditionExpression:'#status = :received',
    ExpressionAttributeNames:{'#status':'status'},
    ExpressionAttributeValues:{':active':'ACTIVE',':received':'RECEIVED_NOT_ACTIVATED',':box':box,':qty':qty,':at':now}}});
   tx.push(put(table,event('SWAP_OUT',who,{bookKey:out.key,box,verifiedTicket:out.ticket,notes:plan.notes},now)));
   tx.push(put(table,event('SWAP_IN',who,{bookKey:next.key,box,initialTicket:next.ticket,notes:plan.notes},now)));
  }
 }
 if(tx.length>100)throw Error('Too many inventory changes were requested in one operation.');
 try{await db.send(new TransactWriteCommand({TransactItems:tx,ClientRequestToken:String(input.requestId).slice(0,36)}))}
 catch(e){
  if(e.name==='TransactionCanceledException'){
   const done=await get(db,table,key);if(done)return {status:done.status,existing:true,id:input.requestId};
   throw Error('Inventory changed since this operation was checked. It was not completed. Review the affected packs.');
  }
  throw e;
 }
 return {status:'COMMITTED',id:input.requestId,action,bookCount:action==='RECEIVE'?plan.items.length:action==='SWAP'?plan.pairs.length:1};
}
