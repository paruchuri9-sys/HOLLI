/* Explicit, one-time AWS import. Does not overwrite existing records.
 Run only after dry-run inspection, snapshots and CloudFormation setup.
 HOLLI_ALLOW_IMPORT=yes TABLE_NAME=<table> node scripts/import-manifest.mjs /private/manifest.json --commit
*/
import fs from 'node:fs';
import {DynamoDBClient} from '@aws-sdk/client-dynamodb';
import {DynamoDBDocumentClient,PutCommand,GetCommand} from '@aws-sdk/lib-dynamodb';
const [source,mode]=process.argv.slice(2);
if(!source)throw Error('A migration manifest path is required.');
const manifest=JSON.parse(fs.readFileSync(source,'utf8'));
if(manifest.schema!=='holli-import-v1'||manifest.counts.boxes!==16||!Array.isArray(manifest.items))throw Error('Migration manifest failed validation.');
const keys=new Set();
for(const item of manifest.items){if(!item.PK||!item.SK||keys.has(item.PK+'|'+item.SK))throw Error('Invalid or duplicate manifest item');keys.add(item.PK+'|'+item.SK)}
console.log('Plan:',JSON.stringify({counts:manifest.counts,source:manifest.source,items:manifest.items.length},null,2));
if(mode!=='--commit'){console.log('DRY RUN ONLY. No AWS data was changed.');process.exit(0)}
if(process.env.HOLLI_ALLOW_IMPORT!=='yes'||!process.env.TABLE_NAME)throw Error('HOLLI_ALLOW_IMPORT=yes and TABLE_NAME must both be provided.');
const table=process.env.TABLE_NAME,db=DynamoDBDocumentClient.from(new DynamoDBClient({}),{marshallOptions:{removeUndefinedValues:true}});
for(const item of manifest.items){
 const existing=await db.send(new GetCommand({TableName:table,Key:{PK:item.PK,SK:item.SK},ConsistentRead:true}));
 if(existing.Item)throw Error('Import stopped: existing record '+item.SK+' was found. Never overwrite inventory.');
}
for(const item of manifest.items){
 try{await db.send(new PutCommand({TableName:table,Item:item,ConditionExpression:'attribute_not_exists(PK)'}))}
 catch(e){throw Error('Import stopped at '+item.SK+': '+e.message)}
}
console.log('Imported',manifest.items.length,'records. A verified OPEN shift is required before a financial CLOSE.');
