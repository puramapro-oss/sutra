import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createMeshyClient, prepareMeshyRequest, MeshyError, type MeshyInput } from '../src/lib/meshy'
const origins=['https://storage.example.invalid']
const image: MeshyInput={kind:'image-to-3d',imageUrl:origins[0]+'/image.png?signature=synthetic'}
const prepared=prepareMeshyRequest(image,origins)
const intent={id:'local-intent-1',fingerprint:prepared.fingerprint}
const taskId='fixture-task'
const handle={id:taskId,kind:'image-to-3d'} as const
const now=1800000000000
const valid={id:taskId,type:'image-to-3d',status:'SUCCEEDED',progress:100,expires_at:now+60000,consumed_credits:20,output:{model_urls:{glb:'https://assets.meshy.ai/model.glb?signature=synthetic'}}}
function response(data:unknown,status=200,headers:Record<string,string>={}) {
 return new Response(JSON.stringify(data),{status,headers})
}
function fixture(overrides:Partial<Parameters<typeof createMeshyClient>[0]>={},data:unknown=valid) {
 const calls:Array<{url:string;init?:RequestInit}>=[]
 const claims=new Set<string>()
 const client=createMeshyClient({credentials:'synthetic-not-a-key',commercialUseApproved:true,inputOrigins:origins,now:()=>now,
  claimSubmission:async v=>{if(claims.has(v.intentId))return false;claims.add(v.intentId);return true},
  authorizeRead:async()=>true,
  fetch:async (url,init)=>{calls.push({url:String(url),init});return response(data,init?.method==='POST'?202:200)},
  ...overrides})
 return {client,calls}
}
test('image request uses current model and v2 fields, signed input preserved',()=>{
 assert.deepEqual(JSON.parse(prepared.serialized),{image_url:image.imageUrl,ai_model:'meshy-7.1',should_texture:true,texture_model:'meshy-7',target_formats:['glb']})
 assert.equal(prepared.path,'/image-to-3d');assert.equal(prepared.fingerprint.length,64)
 assert.equal(prepareMeshyRequest(image,origins).fingerprint,prepared.fingerprint)
})
test('multiview order binds fingerprint; duplicate and too few views rejected',()=>{
 const other=origins[0]+'/back.png'
 const a=prepareMeshyRequest({kind:'multi-image-to-3d',imageUrls:[image.imageUrl,other]},origins)
 const b=prepareMeshyRequest({kind:'multi-image-to-3d',imageUrls:[other,image.imageUrl]},origins)
 assert.notEqual(a.fingerprint,b.fingerprint)
 assert.throws(()=>prepareMeshyRequest({kind:'multi-image-to-3d',imageUrls:[other,other]},origins),/DUPLICATE_VIEW/)
 assert.throws(()=>prepareMeshyRequest({kind:'multi-image-to-3d',imageUrls:[other]},origins),/INVALID_VIEWS/)
})
test('untrusted input origins, credentials, schemes and unknown fields rejected',()=>{
 for(const url of ['http://storage.example.invalid/x','https://evil.invalid/x','https://storage.example.invalid.evil.invalid/x','https://user:pass@storage.example.invalid/x','https://storage.example.invalid/x#secret','https://127.0.0.1/x','file:///etc/passwd']){
  assert.throws(()=>prepareMeshyRequest({kind:'image-to-3d',imageUrl:url},origins),/URL/)
 }
 assert.throws(()=>prepareMeshyRequest({...image,model_type:'legacy'} as MeshyInput,origins),/UNKNOWN_FIELD/)
})
test('rig proof binds the specific model and prohibits incompatible character',()=>{
 const check={checkId:'check',modelId:'model',riggable:true,animatable:true,animationType:'biped'} as const
 const a=prepareMeshyRequest({kind:'rig',modelId:'model',check,heightMeters:1.7},origins)
 assert.deepEqual(JSON.parse(a.serialized),{input_task_id:'model',animation_type:'biped',height_meters:1.7})
 assert.equal(a.dependencyCheckId,'check')
 assert.throws(()=>prepareMeshyRequest({kind:'rig',modelId:'other',check,heightMeters:1.7},origins),/RIG_CHECK_REQUIRED/)
 assert.throws(()=>prepareMeshyRequest({kind:'rig',modelId:'model',check:{...check,riggable:false,animatable:false},heightMeters:1.7},origins),/RIG_CHECK_REQUIRED/)
 assert.throws(()=>prepareMeshyRequest({kind:'rig',modelId:'model',check,heightMeters:Infinity},origins),/INVALID_HEIGHT/)
})
test('animation and rigging check have fixed paths and validated identifiers',()=>{
 assert.deepEqual(JSON.parse(prepareMeshyRequest({kind:'animate',rigId:'rig-1',actionId:0},origins).serialized),{rig_task_id:'rig-1',action_id:0})
 assert.equal(prepareMeshyRequest({kind:'rig-check',modelId:'model'},origins).path,'/rigging/check')
 assert.throws(()=>prepareMeshyRequest({kind:'animate',rigId:'../tasks',actionId:0},origins),/INVALID_ID/)
 assert.throws(()=>prepareMeshyRequest({kind:'animate',rigId:'rig',actionId:-1},origins),/INVALID_NUMBER/)
})
test('commercial permission defaults closed and no network is called',async()=>{
 const {client,calls}=fixture({commercialUseApproved:undefined})
 await assert.rejects(client.submit(image,intent),/COMMERCIAL_APPROVAL_REQUIRED/);assert.equal(calls.length,0)
})
test('mismatched fingerprint and refused durable claim prevent POST',async()=>{
 const {client,calls}=fixture({claimSubmission:async()=>false})
 await assert.rejects(client.submit(image,{...intent,fingerprint:'a'.repeat(64)}),/INTENT_MISMATCH/)
 await assert.rejects(client.submit(image,intent),/CLAIM_REFUSED/);assert.equal(calls.length,0)
})
test('one accepted claim sends exact request and duplicate is refused',async()=>{
 const {client,calls}=fixture({}, {id:taskId,type:'image-to-3d',status:'PENDING'})
 const receipt=await client.submit(image,intent);assert.equal(receipt.id,taskId)
 await assert.rejects(client.submit(image,intent),/CLAIM_REFUSED/)
 assert.equal(calls.length,1);assert.equal(calls[0].url,'https://api.meshy.ai/openapi/v2/image-to-3d')
 assert.equal(calls[0].init?.body,prepared.serialized);assert.equal(calls[0].init?.redirect,'error')
})
test('parallel duplicates cannot send twice even before claim resolves',async()=>{
 const {client,calls}=fixture({}, {id:taskId,type:'image-to-3d',status:'PENDING'})
 const a=await Promise.allSettled([client.submit(image,intent),client.submit(image,intent)])
 assert.equal(a.filter(x=>x.status==='fulfilled').length,1);assert.equal(calls.length,1)
})
test('transport failure after claim is uncertain and never automatically retried',async()=>{
 let n=0;const {client}=fixture({fetch:async()=>{n++;throw new Error('secret diagnostic')}})
 await assert.rejects(client.submit(image,intent),(e:unknown)=>e instanceof MeshyError&&e.submissionUncertain&&e.message==='MESHY_TRANSPORT_FAILED')
 await assert.rejects(client.submit(image,intent),/CLAIM_REFUSED/);assert.equal(n,1)
})
test('wrong creation type and unsafe Location require reconciliation',async()=>{
 const {client}=fixture({fetch:async()=>response({id:taskId,type:'image-to-3d',status:'PENDING'},202,{location:'https://evil.invalid/x'})})
 await assert.rejects(client.submit(image,intent),(e:unknown)=>e instanceof MeshyError&&e.submissionUncertain)
})
test('pre-aborted submit does not claim or transmit',async()=>{
 let n=0;const {client,calls}=fixture({claimSubmission:async()=>{n++;return true}})
 const a=new AbortController();a.abort()
 await assert.rejects(client.submit(image,intent,a.signal),/ABORTED_BEFORE_SEND/);assert.equal(n,0);assert.equal(calls.length,0)
})
test('poll checks authorization and returns signed output without downloading',async()=>{
 const denied=fixture({authorizeRead:async()=>false})
 await assert.rejects(denied.client.poll(handle),/READ_REFUSED/);assert.equal(denied.calls.length,0)
 const {client,calls}=fixture();const result=await client.poll(handle)
 assert.equal(result.glbUrl,valid.output.model_urls.glb);assert.equal(result.consumedCredits,20)
 assert.equal(calls.length,1);assert.equal(calls[0].url,'https://api.meshy.ai/openapi/v2/tasks/'+taskId);assert.equal(calls[0].init?.method,'GET')
})
test('poll rejects wrong identity, unknown status, expired/missing/unsafe output',async()=>{
 for(const invalid of [{...valid,id:'wrong'},{...valid,type:'rig'},{...valid,status:'UNKNOWN'},{...valid,progress:99},{...valid,expires_at:now},{...valid,output:{}},{...valid,output:{model_urls:{glb:'https://evil.invalid/model.glb'}}}]){
  await assert.rejects(fixture({},invalid).client.poll(handle),/MESHY_/)
 }
})
test('pending and failed results never deliver assets or provider diagnostics',async()=>{
 for(const s of ['PENDING','IN_PROGRESS','FAILED','CANCELED']){
  const {client}=fixture({}, {...valid,status:s,progress:25,task_error:{message:'sensitive'}})
  const t=await client.poll(handle);assert.equal(t.glbUrl,null);assert.equal(t.status,s);assert.ok(!JSON.stringify(t).includes('sensitive'))
 }
})
test('rig-check reads actual source model and capability',async()=>{
 const {client}=fixture({}, {id:'check',type:'rig-check',status:'SUCCEEDED',progress:100,input:{input_task_id:'model'},output:{riggable:true,animatable:true,animation_type:'quadruped'}})
 const t=await client.poll({id:'check',kind:'rig-check'})
 assert.deepEqual(t.rigCheck,{checkId:'check',modelId:'model',riggable:true,animatable:true,animationType:'quadruped'})
})
test('rig and animation map their distinct GLB output fields',async()=>{
 for(const [kind,key] of [['rig','rigged_character_glb_url'],['animate','animation_glb_url']] as const){
  const t=await fixture({}, {...valid,type:kind,output:{[key]:valid.output.model_urls.glb}}).client.poll({id:taskId,kind})
  assert.equal(t.glbUrl,valid.output.model_urls.glb)
 }
})
test('oversized response and redirect are rejected',async()=>{
 const big=fixture({fetch:async()=>new Response(JSON.stringify({x:'x'.repeat(70000)}))})
 await assert.rejects(big.client.poll(handle),/INVALID_RESPONSE/)
 const redirected=response(valid);Object.defineProperty(redirected,'redirected',{value:true})
 await assert.rejects(fixture({fetch:async()=>redirected}).client.poll(handle),/REDIRECT_REJECTED/)
})
test('HTTP errors remain bounded and no retry is performed',async()=>{
 let n=0
 const {client}=fixture({fetch:async()=>{n++;return response({secret:'never expose'},429)}})
 await assert.rejects(client.poll(handle),/HTTP_429/);assert.equal(n,1)
})
test('quality profiles bind exact supported geometry and texture options',()=>{
 const studio=prepareMeshyRequest({...image,quality:'studio'},origins)
 const cinema=prepareMeshyRequest({...image,quality:'cinema'},origins)
 assert.equal(JSON.parse(studio.serialized).geometry_resolution,'2k')
 assert.equal(JSON.parse(studio.serialized).texture_resolution,'4k')
 assert.equal(JSON.parse(cinema.serialized).geometry_resolution,'4k')
 assert.equal(JSON.parse(cinema.serialized).texture_resolution,'8k')
 assert.equal(JSON.parse(cinema.serialized).enable_pbr,true)
 assert.notEqual(cinema.fingerprint,studio.fingerprint)
 assert.notEqual(cinema.fingerprint,prepared.fingerprint)
 const multi=prepareMeshyRequest({kind:'multi-image-to-3d',imageUrls:[image.imageUrl,origins[0]+'/back.png'],quality:'cinema'},origins)
 assert.equal(JSON.parse(multi.serialized).geometry_resolution,'2k')
 assert.equal(JSON.parse(multi.serialized).texture_resolution,'8k')
 assert.throws(()=>prepareMeshyRequest({...image,quality:'unbounded'} as unknown as MeshyInput,origins),/INVALID_QUALITY/)
})
test('a higher quality request cannot consume a previous standard reservation',async()=>{
 const {client,calls}=fixture()
 await assert.rejects(client.submit({...image,quality:'cinema'},intent),/INTENT_MISMATCH/)
 assert.equal(calls.length,0)
})
