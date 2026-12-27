import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {DynamoDBDocumentClient,QueryCommand,TransactWriteCommand,GetCommand} from '@aws-sdk/lib-dynamodb';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {resolveScan,countShift,BOX_COUNT} from './domain.mjs';
import {inventoryPreview,inventorySubmit} from './inventory-api.mjs';
import {writeGate} from './release-guard.mjs';
const TABLE=process.env.TABLE_NAME;
const STORE='STORE#OLLI';
const ddb=DynamoDBDocumentClient.from(new DynamoDBClient({}),{marshallOptions:{removeUndefinedValues:true}});
const json=(status,body)=>({statusCode:status,headers:{'content-type':'application/json','cache-control':'no-store','access-control-allow-origin':'*','access-control-allow-headers':'content-type,x-store-key','access-control-allow-methods':'GET,POST,OPTIONS'},body:JSON.stringify(body)});
const unauthorized=()=>json(401,{error:'Store access is required.'});
function authenticated(event){
 const wanted=String(process.env.STORE_ACCESS_KEY||'');
 if(wanted.length<20)return false;
 const supplied=String(event.headers?.['x-store-key']||event.headers?.['X-Store-Key']||'');
 const a=Buffer.from(wanted),b=Buffer.from(supplied);
 return a.length===b.length&&timingSafeEqual(a,b);
}
async function queryStarts(prefix){
 const result=await ddb.send(new QueryCommand({TableName:TABLE,KeyConditionExpression:'PK = :pk AND begins_with(SK,:sk)',ExpressionAttributeValues:{':pk':STORE,':sk':prefix},ConsistentRead:true}));
 if(result.LastEvaluatedKey)throw Error('Store record limit was exceeded; pagination is required.');
 return result.Items||[];
}
async function load(){
 const [boxItems,gameItems]=await Promise.all([queryStarts('BOX#'),queryStarts('GAME#')]);
 const boxes={};
 for(let n=1;n<=BOX_COUNT;n++)boxes[n]={box:n,status:'EMPTY',ticket:null};
 for(const b of boxItems)boxes[Number(b.box)]={...b,box:Number(b.box)};
 const knownUpcs=Object.fromEntries(gameItems.filter(x=>x.upc&&x.game).map(x=>[String(x.upc),String(x.game)]));
 return {boxes,knownUpcs};
}
function parseBody(event){try{return JSON.parse(event.body||'{}')}catch{throw Error('The request could not be read. Please retry.')}}
function validId(value){if(!/^[a-f\d-]{20,60}$/i.test(String(value||'')))throw Error('A valid submission ID is needed.');return String(value)}
async function idempotent(id){
 const x=await ddb.send(new GetCommand({TableName:TABLE,Key:{PK:STORE,SK:'IDEMP#'+id},ConsistentRead:true}));
 return x.Item||null;
}
async function submit(data,partial){
 const id=validId(data.requestId),old=await idempotent(id);
 if(old)return {id,status:old.status,existing:true};
 const {boxes}=await load();
 const observedState=(await ddb.send(new GetCommand({TableName:TABLE,Key:{PK:STORE,SK:'STATE#SHIFT'},ConsistentRead:true}))).Item||null;
 const check=countShift(data,boxes,{partial,lastShiftType:observedState?.lastType||null});
 if(!check.ok)return {error:'The counts need attention.',...check};
 // Defensive: only valid scan or manual observations may change inventory.
 const now=new Date().toISOString(),status=partial?'PARTIAL':'COMMITTED';
 const lastState=partial?null:observedState;
 const reason=partial?String(data.partialReason||'').trim():null;
 const tx=[{Put:{TableName:TABLE,Item:{PK:STORE,SK:'IDEMP#'+id,status,at:now},ConditionExpression:'attribute_not_exists(PK)'}},
 {Put:{TableName:TABLE,Item:{PK:STORE,SK:'SHIFT#'+now+'#'+id,id,status,type:String(data.type).toUpperCase(),cashier:String(data.cashier).trim(),at:now,notes:String(data.notes||'').slice(0,500),partialReason:reason,missing:check.missing,pos:check.pos,register:check.register,warnings:check.warnings,differences:check.differences,acknowledgedDifferences:!!data.acknowledgedDifferences,covered:check.covered}}}];
 if(!partial)tx.push({Update:{TableName:TABLE,Key:{PK:STORE,SK:'STATE#SHIFT'},UpdateExpression:'SET lastType = :type, lastAt = :at, lastId = :id',ConditionExpression:lastState?.lastAt?'lastAt = :priorAt':'attribute_not_exists(lastAt)',ExpressionAttributeValues:{':type':String(data.type).toUpperCase(),':at':now,':id':id,...(lastState?.lastAt?{':priorAt':lastState.lastAt}:{})}}});
 for(const row of check.rows){
  tx.push({Put:{TableName:TABLE,Item:{PK:'SHIFT#'+id,SK:'SCAN#'+String(row.box).padStart(2,'0'),...row,at:now},ConditionExpression:'attribute_not_exists(PK)'}});
  if(partial||row.source==='EMPTY_SLOT'||row.source==='ALREADY_SOLD_OUT')continue;
  const prior=boxes[row.box];
  if(!prior||prior.status!=='ACTIVE')continue;
  if(row.source==='CONFIRMED_EMPTY')tx.push({Update:{TableName:TABLE,Key:{PK:STORE,SK:'BOOK#'+row.bookKey},UpdateExpression:'SET #status = :sold, soldOutAt = :at',ConditionExpression:'#status = :active',ExpressionAttributeNames:{'#status':'status'},ExpressionAttributeValues:{':sold':'SOLD_OUT',':active':'ACTIVE',':at':now}}});
  tx.push({Update:{TableName:TABLE,Key:{PK:STORE,SK:'BOX#'+String(row.box).padStart(2,'0')},
   UpdateExpression:'SET ticket = :next, updatedAt = :now, baselineVerified = :verified, lastCountAt = :now, lastCountType = :type, lastCountSource = :source, #status = :status'+(row.source==='SCAN_LONG'?', lastActualScanAt = :now, lastActualScanType = :type':''),
   ConditionExpression:'#bk = :book AND ticket = :prior AND #status = :active',
   ExpressionAttributeNames:{'#bk':'bookKey','#status':'status'},
   ExpressionAttributeValues:{':next':row.ticket,':prior':prior.ticket,':book':row.bookKey,':active':'ACTIVE',':status':row.source==='CONFIRMED_EMPTY'?'SOLD_OUT':'ACTIVE',':verified':true,':type':String(data.type).toUpperCase(),':source':row.source,':now':now}}});
 }
 if(tx.length>100)throw Error('The shift transaction is too large.');
 try{await ddb.send(new TransactWriteCommand({TransactItems:tx,ClientRequestToken:id.slice(0,36)}))}
 catch(e){
  if(e.name==='TransactionCanceledException'||e.name==='ConditionalCheckFailedException'){
   const previous=await idempotent(id);
   if(previous)return {id,status:previous.status,existing:true};
   throw Error('Inventory changed since the count was checked. Counts must be reviewed again.');
  }
  throw e;
 }
 return {id,status,pos:check.pos,register:check.register,covered:check.covered,missing:check.missing};
}
export const handler=async(event)=>{
 if((event.requestContext?.http?.method||event.httpMethod)==='OPTIONS')return json(204,{});
 if(!authenticated(event))return unauthorized();
 try{
  const method=event.requestContext?.http?.method||event.httpMethod;
  const path=event.rawPath||event.path||'/';
  const gate=writeGate(path);
  if(!gate.allowed)return json(gate.status,{error:gate.error,unmet:gate.unmet});
  if(method==='GET'&&path==='/health')return json(200,{status:'ok'});
  if(method==='GET'&&path==='/state'){
   const state=await load();
   const [recent,lastShiftState]=await Promise.all([queryStarts('SHIFT#'),ddb.send(new GetCommand({TableName:TABLE,Key:{PK:STORE,SK:'STATE#SHIFT'},ConsistentRead:true}))]);
   return json(200,{...state,shiftContext:{lastType:lastShiftState.Item?.lastType||null,lastAt:lastShiftState.Item?.lastAt||null},recent:recent.slice(-12).reverse().map(({id,type,cashier,status,at,pos,register})=>({id,type,cashier,status,at,pos,register}))});
  }
  if(method==='POST'&&path==='/scan/resolve'){const b=parseBody(event),{boxes,knownUpcs}=await load();return json(200,resolveScan(b.raw,b.upc,boxes,knownUpcs))}
  if(method==='POST'&&path==='/shift/check'){const b=parseBody(event),{boxes}=await load();const state=await ddb.send(new GetCommand({TableName:TABLE,Key:{PK:STORE,SK:'STATE#SHIFT'},ConsistentRead:true}));return json(200,countShift(b,boxes,{partial:!!b.partial,lastShiftType:state.Item?.lastType||null}))}
  if(method==='POST'&&path==='/shift/submit'){const r=await submit(parseBody(event),false);return json(r.error?422:200,r)}
  if(method==='POST'&&path==='/shift/partial'){const r=await submit(parseBody(event),true);return json(r.error?422:200,r)}
  if(method==='GET'&&path==='/inventory/state'){const [books,games]=await Promise.all([queryStarts('BOOK#'),queryStarts('GAME#')]);return json(200,{books:books.map(({bookKey,game,upc,status,box,qty,receivedAt,activatedAt})=>({bookKey,game,upc,status,box,qty,receivedAt,activatedAt})),games:games.map(({game,upc,price,qty})=>({game,upc,price,qty}))})}
  if(method==='POST'&&path==='/inventory/preview'){const b=parseBody(event);return json(200,await inventoryPreview(ddb,TABLE,b.action,b))}
  if(method==='POST'&&path==='/inventory/submit'){const b=parseBody(event);return json(200,await inventorySubmit(ddb,TABLE,b.action,b))}
  return json(404,{error:'This action is not available yet.'});
 }catch(e){console.error('HOLLI request error',e.name,String(e.message||e));return json(400,{error:String(e.message||e)})}
};
