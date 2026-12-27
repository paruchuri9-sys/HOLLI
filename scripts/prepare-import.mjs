/* Offline Google Sheets CSV -> DynamoDB migration manifest.
   Example: node scripts/prepare-import.mjs path/to/Boxes.csv path/to/Games.csv
   Does NOT connect to AWS. Writes outside repository to supplied third output path.
*/
import fs from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {packKey} from '../src/domain.mjs';
function csv(text){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++}else quoted=!quoted}
  else if(c===','&&!quoted){row.push(cell);cell=''}
  else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(x=>x!==''))rows.push(row);row=[];cell=''}
  else cell+=c;
 }
 if(quoted)throw Error('A quoted CSV field was not closed.');
 if(cell||row.length){row.push(cell);rows.push(row)}
 const header=rows.shift()||[];
 return rows.map((r,i)=>Object.fromEntries(header.map((h,j)=>[h.trim(),String(r[j]??'').trim()])));
}
const [boxesPath,gamesPath,outPath]=process.argv.slice(2);
if(!boxesPath||!gamesPath||!outPath)throw Error('Usage: node scripts/prepare-import.mjs Boxes.csv Games.csv /private/path/manifest.json');
const boxText=fs.readFileSync(boxesPath,'utf8'),gameText=fs.readFileSync(gamesPath,'utf8'),boxes=csv(boxText),games=csv(gameText);
if(boxes.length!==16)throw Error('Exactly 16 box records are expected. Found '+boxes.length);
const uniqueBoxes=new Set(),uniquePacks=new Set(),out=[];
for(const r of boxes){
 const box=Number(r.Box),game=r.Game,upc=r.UPC_raw,pack=r.Pack_raw,price=Number(r.Price),qty=Number(r.Quantity),status=r.Status,ticket=r.CurrentTicket===''?null:Number(r.CurrentTicket);
 if(!Number.isInteger(box)||box<1||box>16||uniqueBoxes.has(box))throw Error('Invalid or duplicate box: '+r.Box);
 uniqueBoxes.add(box);
 if(status!=='ACTIVE'&&status!=='EMPTY'&&status!=='SOLD_OUT')throw Error('Unexpected status for box '+box);
 if(status==='ACTIVE'){
  if(!/^\d{3}$/.test(game)||!/^\d{12}$/.test(upc)||!/^\d{22}$/.test(pack)||pack.slice(0,3)!==game)throw Error('Bad barcode or pack for box '+box);
  if(!Number.isFinite(price)||price<=0||!Number.isInteger(qty)||qty<=0)throw Error('Invalid price or quantity for box '+box);
  if(ticket!==null&&(!Number.isInteger(ticket)||ticket<0||ticket>=qty))throw Error('Out-of-range ticket in box '+box);
  const key=packKey(game,pack.slice(0,9));if(uniquePacks.has(key))throw Error('Duplicate pack '+key);uniquePacks.add(key);
 }
 out.push({PK:'STORE#OLLI',SK:'BOX#'+String(box).padStart(2,'0'),box,game:status==='ACTIVE'?game:null,upc:status==='ACTIVE'?upc:null,prefix:status==='ACTIVE'?pack.slice(0,9):null,bookKey:status==='ACTIVE'?packKey(game,pack.slice(0,9)):null,price:status==='ACTIVE'?price:null,qty:status==='ACTIVE'?qty:null,ticket:status==='ACTIVE'?ticket:null,status,updatedAt:r.UpdatedAt||null,baselineVerified:false,origin:'GOOGLE_SHEETS_LEGACY_IMPORT'});
}
for(const g of games){
 if(!/^\d{3}$/.test(g.Game)||!/^\d{12}$/.test(g.UPC_raw))throw Error('Invalid game or UPC for game '+g.Game);
 out.push({PK:'STORE#OLLI',SK:'GAME#'+g.Game,game:g.Game,upc:g.UPC_raw,price:Number(g.Price),qty:Number(g.QtyDefault),direction:g.TicketDirection||'DESCENDING',origin:'GOOGLE_SHEETS_LEGACY_IMPORT'});
}
// Active legacy book identities are preserved as explicit source records. There is
// no inference that their stored ticket positions were actually scanned today.
for(const item of out.filter(x=>x.SK.startsWith('BOX#')&&x.status==='ACTIVE')){
 out.push({PK:'STORE#OLLI',SK:'BOOK#'+item.bookKey,bookKey:item.bookKey,game:item.game,prefix:item.prefix,upc:item.upc,qty:item.qty,status:'ACTIVE',box:item.box,origin:'GOOGLE_SHEETS_LEGACY_IMPORT',receivedAt:null,activatedAt:null});
}
const hash=text=>createHash('sha256').update(text).digest('hex');
const manifest={schema:'holli-import-v1',createdAt:new Date().toISOString(),source:{boxesSha256:hash(boxText),gamesSha256:hash(gameText)},counts:{boxes:boxes.length,games:games.length},items:out};
fs.writeFileSync(resolve(outPath),JSON.stringify(manifest,null,2),{flag:'wx',mode:0o600});
console.log('Prepared',boxes.length,'boxes and',games.length,'games. No AWS data was changed. Output:',outPath);
