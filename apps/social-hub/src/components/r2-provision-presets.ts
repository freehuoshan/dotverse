/**
 * Official Cloudflare Dashboard pre-filled API Token template URL.
 * Pre-selects: Account Settings (Read) + Workers R2 Storage (Edit) so the user only clicks Create & Copy.
 */
export const CLOUDFLARE_R2_TOKEN_TEMPLATE_URL =
  'https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22account_settings%22%2C%22type%22%3A%22read%22%7D%2C%7B%22key%22%3A%22workers_r2%22%2C%22type%22%3A%22edit%22%7D%5D&accountId=%2A&zoneId=all&name=DotVerse+R2+Auto+Setup';

export const R2_PROVISIONER_STORAGE_KEY = 'dotverse:r2-provisioner-url';

export const DEFAULT_R2_PROVISIONER_URL =
  'https://dotverse-r2-provisioner.free-huoshan.workers.dev/provision-r2';

export function loadSavedProvisionerUrl(): string {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      const saved = globalThis.localStorage.getItem(R2_PROVISIONER_STORAGE_KEY)?.trim();
      if (saved && saved !== 'https://dotverse-r2-provisioner.workers.dev/provision-r2') return saved;
    }
  } catch { /* ignore sandbox storage restrictions */ }
  return DEFAULT_R2_PROVISIONER_URL;
}

export function saveProvisionerUrl(url: string): void {
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      const clean = url.trim();
      if (clean) globalThis.localStorage.setItem(R2_PROVISIONER_STORAGE_KEY, clean);
      else globalThis.localStorage.removeItem(R2_PROVISIONER_STORAGE_KEY);
    }
  } catch { /* ignore sandbox storage restrictions */ }
}

/** Compact self-hostable copy of workers/r2-provisioner/worker.js (zero secrets, zero bindings, zero storage). */
export const R2_PROVISIONER_WORKER_CODE = `// DotVerse Stateless R2 One-Click Provisioner (Deploy to Cloudflare Workers — 0 bindings, 0 secrets)
const CF='https://api.cloudflare.com/client/v4';
const C={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type'};
const J=(b,s=200)=>new Response(JSON.stringify(b),{status:s,headers:{...C,'Content-Type':'application/json','Cache-Control':'no-store'}});
const cf=async(p,t,o={})=>{try{const r=await fetch(CF+p,{...o,signal:AbortSignal.timeout(7500),headers:{Authorization:'Bearer '+t,'Content-Type':'application/json'}});const d=await r.json().catch(()=>({success:false}));return{s:r.status,ok:r.ok&&d.success!==false,to:false,d};}catch(e){const to=e?.name==='TimeoutError'||e?.name==='AbortError';return{s:to?504:502,ok:false,to,d:{success:false}};}};
const discover=async(t)=>{const [v,a]=await Promise.all([cf('/user/tokens/verify',t),cf('/accounts?per_page=10',t)]);if(v.to||a.to)return J({ok:false,errorCode:'CF_UPSTREAM_TIMEOUT',error:'Timeout'},504);const aid=a.d?.result?.[0]?.id||'';let tid=v.ok&&v.d?.result?.id?String(v.d.result.id):'';if(!tid&&aid){const av=await cf('/accounts/'+aid+'/tokens/verify',t);if(av.ok&&av.d?.result?.id)tid=String(av.d.result.id);}if(!tid)return J({ok:false,errorCode:'INVALID_TOKEN',error:'Invalid token'},401);if(!aid)return J({ok:false,errorCode:'MISSING_ACCOUNT_READ',error:'Need Account Settings:Read'},403);return{ok:true,accountId:aid,accessKeyId:tid};};
const bucket=async(t,aid,bn)=>{const b=(String(bn||'').toLowerCase().replace(/[^a-z0-9-]/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'').slice(0,48))||'dotverse-'+aid.slice(0,10);const cr=await cf('/accounts/'+aid+'/r2/buckets',t,{method:'POST',body:JSON.stringify({name:b})});if(cr.to)return J({ok:false,errorCode:'CF_UPSTREAM_TIMEOUT',error:'Timeout'},504);const reused=cr.s===409||(cr.d?.errors||[]).some(e=>e.code===10004);if(!cr.ok&&!reused)return J({ok:false,errorCode:'BUCKET_CREATE_FAILED',error:cr.d?.errors?.[0]?.message||'Create failed'},cr.s>=400?cr.s:502);return{ok:true,accountId:aid,bucketName:b,bucketReused:reused};};
const configure=async(t,aid,b)=>{const [dm,co]=await Promise.all([cf('/accounts/'+aid+'/r2/buckets/'+b+'/domains/managed',t,{method:'PUT',body:JSON.stringify({enabled:true})}),cf('/accounts/'+aid+'/r2/buckets/'+b+'/cors',t,{method:'PUT',body:JSON.stringify({rules:[{id:'dotverse-browser-r2',allowed:{origins:['*'],methods:['GET','PUT','POST','DELETE','HEAD'],headers:['*']},exposeHeaders:['ETag'],maxAgeSeconds:86400}]})})]);if(dm.to||co.to)return J({ok:false,errorCode:'CF_UPSTREAM_TIMEOUT',error:'Timeout'},504);let dom=dm.d?.result?.domain||'';if(!dom){const g=await cf('/accounts/'+aid+'/r2/buckets/'+b+'/domains/managed',t);dom=g.d?.result?.domain||'';}if(!dom)return J({ok:false,errorCode:'MANAGED_DOMAIN_FAILED',error:'Failed to enable r2.dev'},502);if(!co.ok)return J({ok:false,errorCode:'CORS_SETUP_FAILED',error:'CORS update failed'},502);return{ok:true,accountId:aid,bucketName:b,publicGatewayPrefix:'https://'+dom.replace(/^https?:\\/\\//i,'').replace(/\\/+$/,'')+'/',s3Endpoint:'https://'+aid+'.r2.cloudflarestorage.com/'+b};};
export default{async fetch(req){try{
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:C});
  if(req.method!=='POST')return J({ok:false,error:'POST only'},405);
  const {apiToken,bucketName,accountId,step='all'}=JSON.parse((await req.text())||'{}');
  const tk=String(apiToken||'').trim();if(!/^[\\x21-\\x7E]{16,256}$/.test(tk))return J({ok:false,errorCode:'INVALID_TOKEN',error:'Invalid token'},400);
  if(step==='discover'){const d=await discover(tk);return d instanceof Response?d:J({...d,step:'discover'});}
  if(step==='bucket'){const b=await bucket(tk,accountId,bucketName);return b instanceof Response?b:J({...b,step:'bucket'});}
  if(step==='configure'){const c=await configure(tk,accountId,bucketName);return c instanceof Response?c:J({...c,step:'configure'});}
  const d=await discover(tk);if(d instanceof Response)return d;const b=await bucket(tk,d.accountId,bucketName);if(b instanceof Response)return b;const c=await configure(tk,d.accountId,b.bucketName);if(c instanceof Response)return c;
  return J({ok:true,...d,...b,...c});
}catch(e){return J({ok:false,errorCode:'WORKER_INTERNAL_ERROR',error:String(e?.message||e)},502);}}};`;
