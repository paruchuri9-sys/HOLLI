/* Pure inventory-operation validation, independent from AWS.
 * Every book is keyed by game + 9-digit pack prefix, not UPC alone.
 */
import {parseLong,packKey,BOX_COUNT} from './domain.mjs';
export function verifiedPair(upc,raw,games){
 upc=String(upc??'').trim();if(!/^\d{12}$/.test(upc))throw Error('The short barcode must have 12 digits.');
 const p=parseLong(raw);if(p.status!=='PARSED')throw Error(p.message);
 const game=games[p.game];if(!game)throw Error('Game '+p.game+' was not found in the game list.');
 if(String(game.upc)!==upc)throw Error('The barcodes do not match the configured game.');
 const qty=Number(game.qty),price=Number(game.price);
 if(!Number.isInteger(qty)||qty<1||!Number.isFinite(price)||price<=0)throw Error('Game '+p.game+' has an invalid price or book size.');
 if(p.ticket>=qty)throw Error('The ticket number is outside this book.');
 return {game:p.game,upc,raw:p.raw,prefix:p.prefix,key:packKey(p.game,p.prefix),ticket:p.ticket,qty,price};
}
function booksByKey(books){return Object.fromEntries(Object.values(books||{}).map(b=>[b.bookKey||b.key,b]))}
export function planReceive(input,games,books){
 if(String(input.cashier||'').trim().length<2)throw Error('A cashier name is needed.');
 if(!String(input.receipt||'').trim())throw Error('The shipment receipt barcode is needed.');
 if(!Array.isArray(input.pairs)||!input.pairs.length)throw Error('At least one book must be scanned.');
 if(input.pairs.length>25)throw Error('At most 25 books can be received in one transaction.');
 const existing=booksByKey(books),seen=new Set();
 const items=input.pairs.map(o=>{const b=verifiedPair(o.upc,o.raw,games);if(existing[b.key]||seen.has(b.key))throw Error('Book '+b.key+' was already recorded.');seen.add(b.key);return b});
 return {action:'RECEIVE',receipt:String(input.receipt).trim(),cashier:String(input.cashier).trim(),items};
}
export function planActivate(input,games,books,boxes){
 if(String(input.cashier||'').trim().length<2)throw Error('A cashier name is needed.');
 const pair=verifiedPair(input.upc,input.raw,games),b=booksByKey(books)[pair.key],n=Number(input.box),previous=boxes[n];
 if(!Number.isInteger(n)||n<1||n>BOX_COUNT)throw Error('A box from 1 to 16 must be selected.');
 if(!b||b.status!=='RECEIVED_NOT_ACTIVATED'||String(b.upc)!==pair.upc)throw Error('The book must first be received and available.');
 if(!previous)throw Error('The box was not found.');
 if(previous.status==='ACTIVE')throw Error('The box has an active book. Use Swap Tickets.');
 if(previous.status==='SOLD_OUT'&&input.previousFullySold!==true)throw Error('The previous sold-out book must be confirmed.');
 if(previous.status==='EMPTY'&&input.previousFullySold===true)throw Error('The box was already empty. An additional sell-out cannot be recorded.');
 const qty=Number(input.confirmQty);
 if(!Number.isInteger(qty)||qty<1||qty>500||qty<=pair.ticket)throw Error('The confirmed number of tickets must be larger than the scanned ticket position.');
 if(Object.values(boxes).some(x=>x.status==='ACTIVE'&&x.bookKey===pair.key))throw Error('The book was already assigned to another box.');
 return {action:'ACTIVATE',pair,box:n,qty,previous,book:b,cashier:String(input.cashier).trim()};
}
export function planSwap(input,games,books,boxes,lastShiftType){
 if(String(input.cashier||'').trim().length<2)throw Error('A cashier name is needed.');
 if(lastShiftType==='OPEN')throw Error('A shift is open. The shift must be closed before tickets can be swapped.');
 if(!Array.isArray(input.pairs)||!input.pairs.length||input.pairs.length>16)throw Error('One to sixteen swap pairs are needed.');
 const records=booksByKey(books),seenBoxes=new Set(),seenPacks=new Set();
 const pairs=input.pairs.map(o=>{
  const n=Number(o.box);if(!Number.isInteger(n)||n<1||n>BOX_COUNT||seenBoxes.has(n))throw Error('Every swap needs a unique box number from 1 to 16.');seenBoxes.add(n);
  const old=boxes[n];if(!old||!['ACTIVE','SOLD_OUT'].includes(old.status))throw Error('Box '+n+' does not have an outgoing book.');
  const out=verifiedPair(o.outgoing?.upc,o.outgoing?.raw,games),next=verifiedPair(o.incoming?.upc,o.incoming?.raw,games);
  if(out.key!==old.bookKey)throw Error('Box '+n+': the outgoing pack was not matched.');
  if(old.status==='ACTIVE'&&(old.baselineVerified===false||out.ticket!==Number(old.ticket)))throw Error('Box '+n+': the outgoing ticket must match the last reconciled count.');
  if(old.status==='SOLD_OUT'&&out.ticket!==0)throw Error('Box '+n+': a sold-out book requires its 000 barcode.');
  const book=records[next.key];if(!book||book.status!=='RECEIVED_NOT_ACTIVATED'||String(book.upc)!==next.upc)throw Error('Box '+n+': the incoming book must first be received.');
  const qty=Number(o.confirmQty||next.qty);
  if(!Number.isInteger(qty)||qty<1||qty>500||next.ticket>=qty)throw Error('Box '+n+': a valid confirmed book quantity is needed.');
  if(seenPacks.has(next.key))throw Error('An incoming book was listed twice.');seenPacks.add(next.key);
  return {box:n,old,out,next,book,qty};
 });
 return {action:'SWAP',pairs,cashier:String(input.cashier).trim(),notes:String(input.notes||'').slice(0,300)};
}
