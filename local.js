/* Private copies on this device only: the last synced household and dated recovery copies.
   They never replace shared records on their own. */
const NAME='mccord-local',STORE='copies',KEEP=12;
let opening;
const open=()=>opening||=new Promise((ok,no)=>{const q=indexedDB.open(NAME,1);q.onupgradeneeded=()=>q.result.createObjectStore(STORE,{keyPath:'id'});q.onsuccess=()=>{q.result.onclose=()=>{opening=null};ok(q.result)};q.onerror=()=>{opening=null;no(q.error)}});
async function run(mode,fn){const db=await open();return new Promise((ok,no)=>{const t=db.transaction(STORE,mode),r=fn(t.objectStore(STORE));t.oncomplete=()=>ok(r?.result);t.onerror=t.onabort=()=>no(t.error||Error('Device storage is unavailable.'))})}
const get=id=>run('readonly',s=>s.get(id)),put=x=>run('readwrite',s=>s.put(x)),all=()=>run('readonly',s=>s.getAll());
/* No copy is worth breaking the app for, so storage trouble is reported, not thrown. */
const quiet=async(f,no=null)=>{try{return await f()}catch{return no}};
export const saveLast=(who,data)=>quiet(()=>put({id:'last|'+who,who,at:new Date().toISOString(),data}));
export const readLast=who=>quiet(()=>get('last|'+who));
export async function saveCopy(who,data,why){
 const at=new Date().toISOString(),id='copy|'+who+'|'+at;
 await put({id,who,at,why,data});
 const back=await get(id);if(JSON.stringify(back?.data)!==JSON.stringify(data))throw Error('The recovery copy could not be verified.');
 const mine=(await all()).filter(x=>x.id.startsWith('copy|'+who+'|')).sort((a,b)=>b.at.localeCompare(a.at));
 for(const x of mine.slice(KEEP))await run('readwrite',s=>s.delete(x.id));
 return {id,at};
}
export const listCopies=who=>quiet(async()=>(await all()).filter(x=>x.id.startsWith('copy|'+who+'|')).sort((a,b)=>b.at.localeCompare(a.at)),[]);
export const readCopy=id=>quiet(()=>get(id));
/* One automatic copy a day, taken from what the server sent. */
export const dailyCopy=(who,data,day)=>quiet(async()=>{const c=await listCopies(who);if(!c.some(x=>x.why==='Daily'&&x.day===day)){await put({id:'copy|'+who+'|'+new Date().toISOString(),who,at:new Date().toISOString(),why:'Daily',day,data});for(const x of c.slice(KEEP-1))await run('readwrite',s=>s.delete(x.id))}});
export const forget=who=>quiet(async()=>{for(const x of await all())if(x.who===who)await run('readwrite',s=>s.delete(x.id))});
