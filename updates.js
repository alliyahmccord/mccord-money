/* App updates. Only downloaded app files are ever replaced; household records are never touched here. */
const KEY='mccord-update';
let reg=null,canReload=()=>true,notify=()=>{},reloading=false,opened=Date.now(),asked=false;
const read=()=>{try{return JSON.parse(localStorage.getItem(KEY))||{}}catch{return {}}};
const write=x=>{try{localStorage.setItem(KEY,JSON.stringify({...read(),...x}))}catch{}};
export const state={supported:'serviceWorker' in navigator,waiting:false,error:''};
export const lastUpdate=()=>read();
export function applyUpdate(){if(reg?.waiting){asked=true;reg.waiting.postMessage('activate')}else location.reload()}
/* Soon after opening and with nothing being edited, the new version starts by itself. Otherwise a banner waits. */
function ready(){state.waiting=!!reg?.waiting;if(!state.waiting)return notify();if(canReload()&&(Date.now()-opened<8000))applyUpdate();else notify()}
function watch(w){w?.addEventListener('statechange',()=>{if(w.state==='installed'&&navigator.serviceWorker.controller)ready();if(w.state==='redundant'&&!reg.active)state.error='The offline copy could not be saved. The app still works online.'})}
export async function checkNow(){
 if(!reg)return state.supported?'Updates start working after the next reload.':'This browser cannot save updates. Reload to get the newest version.';
 try{await reg.update()}catch{return 'Could not check. You may be offline. Your current version keeps working.'}
 const w=reg.installing;if(w)await new Promise(ok=>{const t=setTimeout(ok,20000);w.addEventListener('statechange',()=>{if(['installed','redundant','activated'].includes(w.state)){clearTimeout(t);ok()}})});
 state.waiting=!!reg.waiting;notify();
 return reg.waiting?'A new version is ready.':w?.state==='redundant'?'The new version did not download fully. It will try again.':'You have the newest version.';
}
export async function startUpdates(version,{busy,onChange}){
 canReload=()=>!busy();notify=onChange;
 const seen=read();if(seen.version!==version)write({version,at:new Date().toISOString(),from:seen.version||null});
 if(!state.supported)return;
 const had=!!navigator.serviceWorker.controller;
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!had||reloading)return;if(!asked&&busy()){state.waiting=true;notify();return}reloading=true;location.reload()});
 try{reg=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'})}catch{state.error='Offline support is unavailable in this browser.';return}
 reg.addEventListener('updatefound',()=>watch(reg.installing));watch(reg.installing);if(reg.waiting)ready();
 let last=Date.now();
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState!=='visible')return;opened=Date.now();if(reg.waiting)return ready();if(Date.now()-last>60000){last=Date.now();reg.update().catch(()=>{})}});
}
