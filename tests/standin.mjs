/* A stand-in for sign-in and the shared record, for machines where the Firebase emulators cannot be downloaded.
   Same calls the app uses, one record in memory, versioned so that two phones can really collide. Access follows the household list. */
export function standin(people){
 let doc=null,version=0;
 const app='export const initializeApp=()=>({});';
 const auth=`const K='standin-user',cbs=[],auth={currentUser:null};export const indexedDBLocalPersistence=1,browserLocalPersistence=2,browserSessionPersistence=3;
export const initializeAuth=()=>{const u=localStorage.getItem(K);auth.currentUser=u?{uid:u,email:u}:null;return auth},getAuth=initializeAuth;
export const onAuthStateChanged=(a,cb)=>{cbs.push(cb);setTimeout(()=>cb(a.currentUser),20)};
export const signInWithEmailAndPassword=async(a,e,p)=>{if(p!=='example-pass'){const x=Error('no');x.code='auth/invalid-credential';throw x}localStorage.setItem(K,e);a.currentUser={uid:e,email:e};cbs.forEach(f=>f(a.currentUser))};
export const signOut=async a=>{localStorage.removeItem(K);a.currentUser=null;cbs.forEach(f=>f(null))};`;
 const store=`const at='https://firestore.googleapis.com/standin?u=',me=()=>encodeURIComponent(localStorage.getItem('standin-user')||'');
const get=async()=>{const r=await fetch(at+me(),{cache:'no-store'});if(r.status===403){const e=Error('denied');e.code='permission-denied';throw e}return r.json()};
export const getFirestore=()=>({}),doc=()=>({});const snap=(x,c)=>({metadata:{fromCache:!!c},exists:()=>x.data!==null,data:()=>structuredClone(x.data)});
export const onSnapshot=(ref,...a)=>{const [next,fail]=typeof a[0]==='function'?a:a.slice(1);let on=true,last=-1,down=false;(async()=>{while(on){try{const x=await get();if(on&&(x.version!==last||down)){last=x.version;down=false;next(snap(x))}}catch(e){if(e.code){on=false;fail?.(e);return}if(!down){down=true;next(snap({data:null},true))}}await new Promise(r=>setTimeout(r,200))}})();return()=>{on=false}};
export const runTransaction=async(db,fn)=>{for(let i=0;i<6;i++){const x=await get();let put;await fn({get:async()=>snap(x),set:(r,d)=>{put=d}});const r=await fetch(at+me(),{method:'POST',body:JSON.stringify({version:x.version,data:put})});if(r.ok)return}throw Error('Too many collisions')};`;
 return {
  sdk:name=>({'firebase-app.js':app,'firebase-auth.js':auth,'firebase-firestore.js':store}[name]),
  handle(q,r){const u=new URL(q.url,'https://x').searchParams.get('u'),h={'access-control-allow-origin':'*','content-type':'application/json'};if(!people.includes(u)){r.writeHead(403,h);return r.end('{}')}
   if(q.method!=='POST'){r.writeHead(200,h);return r.end(JSON.stringify({version,data:doc}))}
   let b='';q.on('data',c=>b+=c).on('end',()=>{const x=JSON.parse(b);if(x.version!==version){r.writeHead(409,h);return r.end('{}')}doc=x.data;version++;r.writeHead(200,h);r.end('{}')})},
  read:async()=>structuredClone(doc),write:async d=>{doc=structuredClone(d);version++}
 };
}
