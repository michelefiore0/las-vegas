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
console.log('Online service: room revisions and failed/successful leave verified');

const setup = { human_name: 'Ada', cpu_count: 3, difficulty: 'hard', seed: 42 };
const state = { game_id: 'NEW', players: [], hand_number: 1 };
handle = (method, url, body) => {
  assert.equal(method, 'post');
  assert.ok(url.endsWith('/api/games'));
  assert.deepEqual({ ...body }, { ...setup, strategy_version: 2 });
  return rx.of({ game_id: 'NEW', state, strategy_version: 2 });
};
await get(service.createGame(setup));
assert.equal(service.saved().setup.strategy_version, 2);
handle = () => rx.of({ game_id: 'NEW', state });
await get(service.createGame(setup));
assert.equal(service.saved().setup.strategy_version, 1, 'older API uses the legacy strategy');

const legacy = { id: 'OLD', serverId: 'OLD', setup, moves: ['hands'], state: { ...state, game_id: 'OLD' } };
service.saved.set(legacy);
handle = (method, url, body) => {
  if (method === 'get' && url.endsWith('/OLD')) return rx.throwError(() => new HttpErrorResponse(404));
  if (method === 'post' && url.endsWith('/api/games')) {
    assert.deepEqual(body, setup, 'legacy replay must preserve the original options');
    return rx.of({ game_id: 'NEW', state: { ...state, hand_number: 0 } });
  }
  if (method === 'post' && url.endsWith('/NEW/hands')) return rx.of(state);
  throw Error(`Unexpected ${method} ${url}`);
};
assert.equal(await get(service.getGame('OLD')), state);
assert.equal(service.saved().id, 'OLD');
assert.equal(service.saved().serverId, 'NEW');
assert.equal(service.saved().setup.strategy_version, undefined);
console.log('Solo service: new policy and legacy replay versions verified');
})().catch(e=>{console.error(e);process.exitCode=1});
