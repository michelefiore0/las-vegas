const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),ts=require('typescript'),rx=require('rxjs');
let handle; class HttpClient {} class HttpErrorResponse extends Error { constructor(status) { super(); this.status=status; this.error={detail:'Errore'}; } }
const http=Object.fromEntries(['get','post','delete'].map(m=>[m,(...args)=>handle(m,...args)]));
const signal=v=>{const f=()=>v;f.set=x=>v=x;return f};
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
const code=ts.transpileModule(fs.readFileSync('src/app/core/services/game-api.service.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,experimentalDecorators:true,target:ts.ScriptTarget.ES2022}}).outputText;
const ctx={exports:{},require:n=>n==='@angular/core'?{Injectable:()=>x=>x,inject:()=>http,signal}:n==='@angular/common/http'?{HttpClient,HttpErrorResponse}:require(n),sessionStorage:storage(),localStorage:storage(),location:{hostname:'localhost'},console};ctx.globalThis=ctx;vm.runInNewContext(code,ctx);
(async()=>{const service=new ctx.exports.GameApiService(),get=rx.firstValueFrom;let room='FIRST',revision=7;const sent=[];
handle=(method,url,body)=>{if(url.endsWith('/rooms'))return rx.of({token:'token',room:{code:room}});if(method==='get'&&url.endsWith('/game'))return rx.of({revision});if(method==='post'&&url.endsWith('/hands')){sent.push(body.revision);return rx.of({revision:revision+1})}throw Error(`Unexpected ${method} ${url}`)};
await get(service.room(true,'A',''));await get(service.getGame('FIRST'));await get(service.startHand('FIRST'));room='SECOND';revision=0;await get(service.room(true,'A',''));await get(service.getGame('SECOND'));await get(service.startHand('SECOND'));assert.deepEqual(sent,[7,0]);
const older=new rx.Subject(), newer=new rx.Subject(), observed=[]; let calls=0;
handle=()=>++calls===1?older:newer; service.getGame('SECOND').subscribe(x=>observed.push(x.revision)); service.getGame('SECOND').subscribe(x=>observed.push(x.revision)); newer.next({revision:4}); newer.complete(); older.next({revision:3}); older.complete(); assert.deepEqual(observed,[4,4], 'older response must not overwrite newer state');
handle=()=>rx.throwError(()=>new HttpErrorResponse(409)); await assert.rejects(get(service.leaveRoom())); assert.equal(service.online().code,'SECOND');
handle=()=>rx.of({}); await get(service.leaveRoom()); assert.equal(service.online(),null);
console.log('Online service: room revisions and failed/successful leave verified');})().catch(e=>{console.error(e);process.exitCode=1});
