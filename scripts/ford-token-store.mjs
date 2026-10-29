import fs from 'node:fs/promises';
import path from 'node:path';
import {randomBytes,createHash,createCipheriv,createDecipheriv} from 'node:crypto';
function failure(code,message){return Object.assign(new Error(message),{code});}
export function createFordTokenStore(env,{now=Date.now,fetchImpl=(...args)=>globalThis.fetch(...args)}={}){
 const filename=env.DATA_DIR?path.join(env.DATA_DIR,'ford-connection.enc'):null;
 const key=createHash('sha256').update('fordmetrics-vault:'+env.SESSION_KEY).digest();
 const aad=Buffer.from((env.APP_ORIGIN||'http://localhost:3021')+'|'+(env.FORD_CLIENT_ID||''));
 let tokens=null,generation=0,refreshing=null,lastError=null,writeQueue=Promise.resolve();
 function encode(value){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(aad);const data=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);return JSON.stringify({version:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),data:data.toString('base64')});}
 function decode(text){const record=JSON.parse(text);if(record.version!==1)throw Error('Unknown vault version');const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(record.iv,'base64'));decipher.setAAD(aad);decipher.setAuthTag(Buffer.from(record.tag,'base64'));return JSON.parse(Buffer.concat([decipher.update(Buffer.from(record.data,'base64')),decipher.final()]).toString('utf8'));}
 const ready=(async()=>{if(!filename)return;try{const stat=await fs.stat(filename);if(stat.size>131072)throw Error('Vault too large');const saved=decode(await fs.readFile(filename,'utf8'));if(typeof saved.access_token!=='string'||!Number.isFinite(saved.expires))throw Error('Invalid vault');tokens=saved;}catch(error){if(error.code!=='ENOENT')lastError='saved_connection_unreadable';}})();
 async function persist(value){if(!filename)return;const operation=async()=>{try{await fs.mkdir(path.dirname(filename),{recursive:true,mode:0o700});if(value===null){await fs.rm(filename,{force:true});return;}const temporary=filename+'.'+randomBytes(8).toString('hex')+'.tmp';try{await fs.writeFile(temporary,encode(value),{mode:0o600,flag:'wx'});await fs.rename(temporary,filename);}finally{await fs.rm(temporary,{force:true}).catch(()=>{});}}catch{throw failure('storage_unavailable','Ford connection storage is not writable. Check the /data volume.');}};const task=writeQueue.then(operation,operation);writeQueue=task.catch(()=>{});return task;}
 async function save(data){await ready;const seconds=Number(data.expires_in);const expires=Number.isFinite(data.expires)?data.expires:now()+(Number.isFinite(seconds)&&seconds>0?seconds:3600)*1000;if(typeof data.access_token!=='string'||!data.access_token||!Number.isFinite(expires)||expires<=now())throw failure('token_payload','Ford returned an invalid token.');const next={access_token:data.access_token,refresh_token:typeof data.refresh_token==='string'?data.refresh_token:undefined,expires,linkedAt:now(),refreshedAt:now()};const version=++generation;await persist(next);if(version!==generation)throw failure('connection_changed','Ford connection changed while saving.');tokens=next;lastError=null;}
 async function clear(){await ready;generation++;tokens=null;lastError=null;await persist(null);}
 async function status(){await ready;return {connected:!!tokens&&(tokens.expires>now()||!!tokens.refresh_token),canRefresh:!!tokens?.refresh_token,persistent:!!filename,accessExpiresAt:tokens?.expires?new Date(tokens.expires).toISOString():null,lastRefreshedAt:tokens?.refreshedAt?new Date(tokens.refreshedAt).toISOString():null,needsReconnect:!!tokens&&!tokens.refresh_token&&tokens.expires<=now(),error:lastError};}
 async function access({force=false,rejectedToken=null}={}){
  await ready;if(!tokens)throw failure('reconnect_required','Connect your Ford account first.');
  if(force&&rejectedToken&&tokens.access_token!==rejectedToken&&tokens.expires>now())return tokens.access_token;
  if(!force&&tokens.expires>now()+60000)return tokens.access_token;
  if(!tokens.refresh_token){if(!force&&tokens.expires>now())return tokens.access_token;throw failure('reconnect_required','Reconnect Ford once to enable automatic token renewal.');}
  if(refreshing)return refreshing;
  const version=generation,previous=tokens;
  refreshing=(async()=>{
   let endpoint;try{endpoint=new URL(env.FORD_TOKEN_URL);if(endpoint.protocol!=='https:'||endpoint.username||endpoint.password)throw Error();}catch{throw failure('refresh_configuration','Ford token URL must be a credential-free HTTPS URL.');}
   let response;try{response=await fetchImpl(endpoint.href,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',refresh_token:previous.refresh_token,client_id:env.FORD_CLIENT_ID,client_secret:env.FORD_CLIENT_SECRET,redirect_uri:env.FORD_REDIRECT_URI||env.APP_ORIGIN+'/api/ford/callback',scope:env.FORD_SCOPES}),signal:AbortSignal.timeout(20000),redirect:'error'});}catch{lastError='refresh_temporarily_unavailable';throw failure('refresh_unavailable','Ford renewal is temporarily unavailable. Your saved connection is retained.');}
   let data;try{data=await response.json()}catch{lastError='refresh_response_invalid';throw failure('refresh_unavailable','Ford returned an unreadable renewal response. Your saved connection is retained.');}
   if(version!==generation)throw failure('reconnect_required','Ford connection changed during renewal.');
   if(!response.ok){if(['invalid_grant','invalid_client','unauthorized_client'].includes(data.error)){await clear();lastError='ford_requires_reconnect';throw failure('reconnect_required','Ford requires a new authorization. Please reconnect.');}lastError='refresh_temporarily_unavailable';throw failure('refresh_unavailable','Ford could not renew access right now. Your saved connection is retained.');}
   if(typeof data.access_token!=='string'||!data.access_token){lastError='refresh_response_invalid';throw failure('refresh_unavailable','Ford returned an invalid renewal response.');}
   const lifetime=Number(data.expires_in);if(!Number.isFinite(lifetime)||lifetime<=0)throw failure('refresh_unavailable','Ford returned an invalid token lifetime.');
   const next={...previous,access_token:data.access_token,refresh_token:typeof data.refresh_token==='string'&&data.refresh_token?data.refresh_token:previous.refresh_token,expires:now()+lifetime*1000,refreshedAt:now()};
   await persist(next);if(version!==generation){throw failure('reconnect_required','Ford connection changed during renewal.');}tokens=next;lastError=null;return next.access_token;
  })().finally(()=>{refreshing=null});return refreshing;
 }
 return {save,clear,status,access};
}
