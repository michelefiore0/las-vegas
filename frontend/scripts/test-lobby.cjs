const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm'), ts = require('typescript'), rx = require('rxjs');
const signal = value => { const s = () => value; s.set = v => value = v; return s; };
class GameApiService {} class Router {} class TableAudio {} class DestroyRef {}
const session = {code:'ROOM', token:'secret'}, poll = new rx.Subject(); let cpus = new rx.Subject(), leave = new rx.Subject();
const api = {online: signal(session), saved: signal(null), roomState: () => poll, setRoomCpus: () => cpus, leaveRoom: () => leave};
const navigations = [];
const router = {navigate: route => { navigations.push(route); return Promise.resolve(); }}, audio = {}, destroy = {onDestroy: () => {}};
const modules = {
  '@angular/core': {Component: () => x => x, DestroyRef, signal, inject: t => t === GameApiService ? api : t === Router ? router : t === TableAudio ? audio : destroy},
  '@angular/router': {Router, RouterLink: class {}}, '../table/table-audio': {TableAudio}, '../../core/services/game-api.service': {GameApiService},
  '@angular/forms': {FormsModule: class {}}, '@ionic/angular': new Proxy({}, {get: () => class {}}),
  '../../shared/components/theme-toggle/theme-toggle.component': {ThemeToggleComponent: class {}}
};
const source = fs.readFileSync('src/app/pages/home/home.component.ts', 'utf8');
const code = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,experimentalDecorators:true,target:ts.ScriptTarget.ES2022}}).outputText;
const ctx = {exports:{}, require:n => modules[n] || require(n), matchMedia:()=>({matches:false}), navigator:{userAgent:''}, location:{href:'http://localhost/'}, URL, setInterval:()=>1, clearInterval:()=>{}, console};
vm.runInNewContext(code, ctx);
const home = new ctx.exports.HomeComponent();
home.setCpus(3); cpus.next({cpu_count:3}); cpus.complete();
poll.next({cpu_count:2}); poll.complete();
assert.equal(home.room().cpu_count, 3, 'a stale poll must not overwrite CPU settings');
home.exitRoom(); api.online.set(null); leave.next(); leave.complete();
assert.equal(home.room(), null, 'leaving clears the lobby');
api.online.set(session); cpus = new rx.Subject(); leave = new rx.Subject();
home.setCpus(4); home.exitRoom(); api.online.set(null); leave.next(); leave.complete();
cpus.next({cpu_count:4}); cpus.complete();
assert.equal(home.room(), null, 'late CPU response must not restore a departed lobby');
api.online.set(session);
const delayed = new rx.Subject();
let pollCount = 0;
api.roomState = () => { ++pollCount; return delayed; };
home.ionViewWillEnter();
home.ionViewWillLeave();
delayed.next({ started: true, code: 'ROOM' });
delayed.complete();
home.pollRoom();
assert.equal(pollCount, 1, 'a hidden home screen must stop polling');
assert.equal(navigations.length, 0, 'a delayed lobby update must not redirect from another page');
console.log('Lobby: stale polling cannot overwrite CPU settings or leave');
