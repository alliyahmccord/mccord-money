/* Private corrections import. The file stays on the device until each change is reviewed and applied. */
import {num,round,sum,add,cents,money,norm,shift,validDate,validMonth,monthsBetween,dayDiff,dates,kindOf,calc,billRows,incomeRows,occurrences,editRule,endRule,validateRule,categories,kinds,goalFor} from './engine.js';
export const FORMAT='mccord-corrections-v1';
const has=(name,words)=>{const s=' '+norm(name)+' ';return (words||[]).some(w=>s.includes(' '+norm(w)+' '))};
const types=['bill','income','end','installments','paid','expected','setting','debt','goal','watch','hide'];
export function parseCorrections(raw){
 let p;try{p=JSON.parse(raw)}catch{throw Error('That file is not readable. Choose the private corrections file.')}
 if(p?.format!==FORMAT||typeof p.title!=='string'||!validDate(p.from||'')||!Array.isArray(p.items)||!p.items.length||p.items.length>200)throw Error('This is not a McCord Money corrections file.');
 p.items.forEach((x,i)=>{
  const bad=()=>{throw Error('Check item '+(i+1)+' in the corrections file.')},text=s=>typeof s==='string'&&s.trim()&&s.length<=200,amount=a=>typeof a==='number'&&Number.isFinite(a)&&a>=0&&a<1e7;
  if(!types.includes(x?.type))bad();
  if(x.type==='watch'){if(!text(x.text))bad();return}
  if(x.type==='setting'){if(!['car','carMonth','goal','exit','refund','refundMonth'].includes(x.key))bad();if(['car','goal','refund'].includes(x.key)?!amount(x.value):!(x.value===''||(x.key==='exit'?validDate:validMonth)(String(x.value))))bad();return}
  if(!text(x.name)||x.match&&(!Array.isArray(x.match)||!x.match.every(text)))bad();
  if(['bill','income'].includes(x.type)&&(!amount(x.amount)||!validMonth(x.start||'')||!['monthly','weekly','twice'].includes(x.freq)||x.end&&!validMonth(x.end)||x.cat&&!categories.includes(x.cat)||x.kind&&!kinds[x.kind]))bad();
  if(x.type==='end'&&!validMonth(x.after||''))bad();
  if(x.type==='paid'&&(!validDate(x.date||'')||!amount(x.amount)))bad();
  if(x.type==='expected'&&(!Array.isArray(x.rows)||!x.rows.every(r=>validDate(r[0]||'')&&amount(r[1]))))bad();
  if(x.type==='installments'&&(!Array.isArray(x.plans)||!x.plans.every(q=>text(q.provider)&&Array.isArray(q.rows)&&q.rows.every(r=>validDate(r[0]||'')&&amount(r[1])))))bad();
  if(['debt','goal'].includes(x.type)&&x.amount!=null&&!amount(x.amount))bad();
 });
 return p;
}
const clean=o=>Object.fromEntries(Object.entries(o).filter(([,v])=>v!==undefined));
/* Compare the file with the actual records. Each result has a status: same, change, or choose. */
export function planCorrections(d,p,uid,at=''){
 const ops=[],from=p.from,m0=from.slice(0,7),through=shift(m0,13),op=(x,status,title,detail,apply,extra={})=>ops.push({id:'c'+ops.length,type:x.type,status,title,detail:detail+(x.note?' · '+x.note:''),apply,...extra});
 const freqName=x=>x.every>1?'every '+x.every+' months':{weekly:'weekly',twice:'twice a month',monthly:'monthly',once:'once'}[x.freq];
 for(const x of p.items){
  if(x.type==='bill'||x.type==='income'){
   const list=x.type==='bill'?'bills':'income',kindOK=r=>!x.match||has(r.name,x.match)&&!has(r.name,x.not||[]);
   const rules=d[list].filter(r=>r.freq!=='once'&&kindOK(r)&&(!r.end||r.end>=x.start));
   const singles=d[list].filter(r=>r.freq==='once'&&!r.expense&&kindOK(r)&&r.start>=x.start&&(x.type==='income'||kindOf(r)!=='installment'||x.kind==='installment')).map(r=>r.start).sort();
   const fields=(start,day)=>clean({name:x.name,amount:x.amount,freq:x.freq,every:x.every>1?x.every:undefined,day,start,end:x.end||'',cat:x.type==='bill'?x.cat||'Other':undefined,kind:x.kind,owner:x.owner,tentative:x.tentative});
   const describe=money(x.amount)+' '+freqName(x)+(x.end?' through '+x.end:'');
   const update=r=>(n,v,day0)=>{
    const start=r.start>x.start?r.start:x.start,day=x.day??(Number.isInteger(day0)&&day0?day0:x.freq!==r.freq&&x.defaultDay>=0?x.defaultDay:r.day);
    const next=clean({...r,...fields(start,day),name:r.name,cat:r.cat||(x.type==='bill'?x.cat:undefined),freq:x.freq,end:x.end||r.end||''});if(!(x.every>1))delete next.every;
    validateRule(next);
    // Already-correct single edits stay. Old estimates on unpaid dates move to the new amount.
    const rule=editRule(n,list,r.id,next,uid),settled=list==='bills'?n.paid:n.received;
    for(const [k,o] of Object.entries(n.overrides||{}))if(k.startsWith(rule.id+'-')&&!settled?.[k]&&!o.skipped&&o.amount!==undefined&&cents(o.amount)===cents(r.amount))n.overrides[k]={...o,amount:x.amount};
   };
   if(n_linked(d,rules)){op(x,'same',x.name,'Linked to your private pay calendar. Edit single checks in Budget › Paydays.',null);continue}
   if(rules.length===1){
    const r=rules[0],day=x.day??r.day,dayLost=x.day==null&&x.freq!==r.freq&&x.freq!=='twice'&&!(x.defaultDay>=0),sameRule=cents(r.amount)===cents(x.amount)&&r.freq===x.freq&&num(r.day)===num(day)&&(num(r.every)||1)===(x.every||1)&&(!x.end||r.end===x.end);
    const dup=singles.length?' Also found '+singles.length+' one-time entries from '+singles[0]+'. Check that they are not the same payment.':'';
    if(sameRule)op(x,'same',r.name,'Already '+describe+'.'+dup,null);
    else op(x,singles.length||dayLost||x.ask?'choose':'change',r.name,'Was '+money(r.amount)+' '+freqName(r)+(r.end?' through '+r.end:'')+' → '+describe+' from '+x.start+'. Paid history keeps its amounts.'+dup,update(r),{needDay:dayLost,weekly:x.freq==='weekly',pick:singles.length||dayLost||x.ask?[['','Leave as is'],['go','Update the schedule']]:null});
   }else if(rules.length>1){
    op(x,'choose',x.name,'Found '+rules.length+' matching schedules. Choose the one to set to '+describe+'.',(n,v)=>{const r=n[list].find(q=>q.id===v);if(!r)throw Error('Choose a schedule for '+x.name+'.');update(r)(n)},{pick:[['','Leave as is'],...rules.map(r=>[r.id,r.name+' · '+money(r.amount)+' '+freqName(r)])]});
   }else{
    const start=singles.length&&singles.at(-1)>=x.start?shift(singles.at(-1),1):x.start,rows=singles.length?monthsBetween(x.start,singles.at(-1)).flatMap(m=>occurrences(d[list].filter(r=>r.freq==='once'&&kindOK(r)),m,d)).filter(r=>!(list==='bills'?d.paid:d.received)?.[r.key]&&r.date>=from):[];
    const wrong=rows.filter(r=>cents(r.amount)!==cents(x.amount));
    const needDay=x.day==null&&x.freq!=='twice'&&!(x.defaultDay>=0),alike=d[list].filter(r=>r.freq!=='once'&&cents(r.amount)===cents(x.amount)&&(!r.end||r.end>=x.start)),go=(n,v,day)=>{
     for(const r of wrong){(n.overrides??={})[r.key]={...n.overrides[r.key],amount:x.amount}}
     if(x.end&&start>x.end)return;
     n[list].push({...validateRule(fields(start,x.freq==='twice'?1:Number(x.day??x.defaultDay??day))),id:uid()});
    };
    op(x,'choose',x.name,(singles.length?rows.length+' single entries through '+singles.at(-1)+(wrong.length?' ('+wrong.length+' set to '+money(x.amount)+')':' already match')+', then ':'Not found. Add ')+describe+' from '+start+(needDay?'. The due day is unknown.':'.')+(alike.length?' Same amount as '+alike.map(r=>r.name).join(', ')+'.':'')+' Leave it out if it is already listed under another name.',go,{needDay,weekly:x.freq==='weekly',pick:[['','Leave out for now'],['go','Add it']]});
   }
  }
  if(x.type==='end'){
   const rules=d.bills.filter(r=>r.freq!=='once'&&has(r.name,x.match)&&(!r.end||r.end>x.after)&&(r.start||'')<=x.after);
   if(!rules.length)op(x,'same',x.name,'No open schedule goes past '+x.after+'.',null);
   for(const r of rules)op(x,rules.length>1?'choose':'change',r.name,'Last planned month becomes '+x.after+'. Earlier payments stay.',n=>endRule(n,'bills',r.id,x.after),{pick:rules.length>1?[['','Leave as is'],['go','End after '+x.after]]:null});
  }
  if(x.type==='installments'){
   const words=x.match||x.plans.map(q=>q.provider),rows=monthsBetween(shift(m0,-1),through).flatMap(m=>billRows(m,d)).filter(r=>has(r.name,words)&&!/\breserve\b/.test(norm(r.name))),used=new Set();
   for(const q of x.plans)for(const [date,amount] of q.rows){
    const title=q.provider+(q.owner?' · '+q.owner:'')+' '+date,free=rows.filter(r=>!used.has(r.key)&&cents(r.amount)===cents(amount)),hit=free.find(r=>r.date===date&&(!q.owner||!r.owner||r.owner===q.owner))||free.find(r=>d.paid?.[r.key]&&Math.abs(dayDiff(r.date,date))<=4);
    if(hit){used.add(hit.key);op(x,'same',title,money(amount)+(d.paid?.[hit.key]?' is already paid.':' is already scheduled.'),null);continue}
    op(x,'change',title,'Add '+money(amount)+'.',n=>n.bills.push(validateRuleWithId(clean({id:uid(),name:q.provider+(q.owner?' · '+q.owner:''),amount,cat:'Debt',kind:'installment',provider:q.provider,owner:q.owner,freq:'once',day:+date.slice(8),start:date.slice(0,7),end:date.slice(0,7)}))));
   }
   for(const r of rows)if(!used.has(r.key)&&!d.paid?.[r.key]&&r.date>=from&&kindOf(r)==='installment'){
    op(x,'change','Replace old estimate: '+r.name,r.date+' · '+money(r.amount)+' is not in the verified schedule. It will be hidden, not erased.',n=>{if(r.flexSource)n.reviewHidden=[...(n.reviewHidden||[]),r.key];else(n.overrides??={})[r.key]={...n.overrides[r.key],skipped:true}});
   }
  }
  if(x.type==='hide'){
   const rows=monthsBetween(m0,through).flatMap(m=>billRows(m,d)).filter(r=>!d.paid?.[r.key]&&r.date>=from&&!r.expense&&has(r.name,x.match)&&!has(r.name,x.not||[])&&(x.amount==null||cents(r.amount)===cents(x.amount)));
   if(!rows.length)op(x,'same',x.name,'No unpaid entries found.',null);
   else op(x,'change',x.name,'Hide '+rows.length+' unpaid '+(rows.length===1?'entry':'entries')+' from '+rows[0].date+': '+[...new Set(rows.map(r=>r.name+' '+money(r.amount)))].join(', ')+'. Nothing is erased.',n=>{for(const r of rows){if(r.flexSource)n.reviewHidden=[...new Set([...(n.reviewHidden||[]),r.key])];else(n.overrides??={})[r.key]={...n.overrides[r.key],skipped:true}}for(const id of new Set(rows.map(r=>r.id))){const q=n.bills.find(b=>b.id===id);if(q&&q.freq!=='once'&&(!q.end||q.end>=m0)){try{endRule(n,'bills',id,q.start>m0?q.start:m0)}catch{}}}});
  }
  if(x.type==='paid'){
   const rows=monthsBetween(shift(x.date.slice(0,7),-1),shift(x.date.slice(0,7),1)).flatMap(m=>billRows(m,d)).filter(r=>has(r.name,x.match)&&Math.abs(dayDiff(r.date,x.date))<=(x.within||3)),paid=rows.find(r=>d.paid?.[r.key]&&(cents(r.amount)===cents(x.amount))),open=rows.filter(r=>!d.paid?.[r.key]).sort((a,b)=>Math.abs(dayDiff(a.date,x.date))-Math.abs(dayDiff(b.date,x.date)))[0],other=rows.find(r=>d.paid?.[r.key]);
   const stamp=(key,name)=>({amount:x.amount,date:x.date,name,at,by:'Corrections',inBalance:true});
   if(paid)op(x,'same',x.name+' '+x.date,money(x.amount)+' is already marked paid.',null);
   else if(open)op(x,'change',x.name+' '+x.date,'Mark '+open.name+' ('+open.date+') paid for '+money(x.amount)+'.',n=>{n.paid[open.key]=true;(n.payments??={})[open.key]=stamp(open.key,open.name);if(!open.flexSource)(n.overrides??={})[open.key]={...n.overrides[open.key],amount:x.amount}});
   else op(x,other?'choose':'change',x.name+' '+x.date,(other?'A paid '+other.name+' entry shows '+money(other.amount)+' on '+other.date+'. ':'')+'Add as a paid record of '+money(x.amount)+'.',n=>{const r={id:uid(),name:x.name,amount:x.amount,cat:x.cat||'Other',freq:'once',day:+x.date.slice(8),start:x.date.slice(0,7),end:x.date.slice(0,7)};n.bills.push(r);const key=r.id+'-'+r.start+'-'+r.day;n.paid[key]=true;(n.payments??={})[key]=stamp(key,x.name)},{pick:other?[['','Leave as is'],['go','Add a separate paid record']]:null});
  }
  if(x.type==='expected'){
   const used=new Set();
   for(const [date,amount] of x.rows){
    const near=[shift(date.slice(0,7),-1),date.slice(0,7),shift(date.slice(0,7),1)].flatMap(m=>incomeRows(m,d)).filter(r=>!used.has(r.key)&&has(r.name,x.match)&&Math.abs(dayDiff(r.date,date))<=(x.within||3)).sort((a,b)=>Math.abs(dayDiff(a.date,date))-Math.abs(dayDiff(b.date,date)))[0];
    if(near)used.add(near.key);
    if(near?.confirmed)op(x,'same',x.name+' '+date,'Already confirmed as '+money(near.amount)+' on '+near.date+'. Kept.',null);
    else if(near&&cents(near.amount)===cents(amount)&&near.date===date)op(x,'same',x.name+' '+date,money(amount)+' is already expected.',null);
    else if(near){const canMove=near.official||near.date===date||date.slice(0,7)===near.key.match(/-(\d{4}-\d{2})-\d+$/)?.[1];op(x,'change',near.name+' '+near.date,'Was '+money(near.amount)+' → '+money(amount)+(near.date!==date&&canMove?', expected '+date:'')+'. Still unconfirmed.',n=>{(n.overrides??={})[near.key]={...n.overrides[near.key],amount,...(canMove&&!near.official?{date}:{})};if(near.official)n.payCalendar.items.find(i=>i.key===near.key).estimate=date})}
    else{
     const add1=n=>n.income.push(clean({id:uid(),name:x.name,amount,owner:x.owner,tentative:x.tentative,freq:'once',day:+date.slice(8),start:date.slice(0,7),end:date.slice(0,7)})),others=x.tentative?[]:[shift(date.slice(0,7),-1),date.slice(0,7),shift(date.slice(0,7),1)].flatMap(m=>incomeRows(m,d)).filter(r=>!r.confirmed&&!r.official&&Math.abs(dayDiff(r.date,date))<=3);
     op(x,others.length?'choose':'change',x.name+' '+date,'Add '+money(amount)+' as '+(x.tentative?'possible income, not counted until confirmed.':'expected income.')+(others.length?' Other pay is listed near this date.':''),(n,v)=>{if(!v||v==='go')return add1(n);const r=others.find(r=>r.key===v);(n.overrides??={})[r.key]={...n.overrides[r.key],amount}},{pick:others.length?[['','Leave as is'],...others.map(r=>[r.key,'Set '+r.name+' '+r.date+' to '+money(amount)]),['go','Add as separate pay']]:null});
    }
   }
  }
  if(x.type==='setting'){
   const now=d[x.key]??'',show=v=>['car','goal','refund'].includes(x.key)?money(v):v||'none';
   op(x,String(now)===String(x.value)||num(now)===num(x.value)&&typeof x.value==='number'?'same':'change',x.label||x.key,show(now)+' → '+show(x.value),n=>{n[x.key]=x.value});
  }
  if(x.type==='debt'||x.type==='goal'){
   const key=x.type==='debt'?'debts':'buckets',i=(d[key]||[]).findIndex(r=>has(r.name,x.match||[x.name])),old=(d[key]||[])[i],patch=clean({owner:x.owner,kind:x.kind,rate:x.rate,daily:x.daily,asOf:x.asOf,payment:x.payment,status:x.status,advance:x.advance,date:x.date,priority:x.priority,target:x.type==='goal'?x.target:undefined,about:x.note});
   if(old){const next={...old,...patch,...(x.type==='debt'&&x.amount!=null?{amount:x.amount}:{})};
    const changed=JSON.stringify(next)!==JSON.stringify(old);op(x,changed?'change':'same',old.name,x.type==='debt'?money(old.amount)+' → '+money(next.amount):'Saved balance stays '+money(old.amount)+'. Target '+money(old.target)+' → '+money(next.target),n=>{n[key][i]=next})}
   else op(x,'change',x.name,'Add '+(x.type==='debt'?'debt of '+money(x.amount):'goal'+(x.target?' of '+money(x.target):'')+', '+money(x.amount||0)+' saved so far')+'.',n=>{(n[key]??=[]).push({id:uid(),name:x.name,amount:x.amount||0,target:x.type==='debt'?num(x.target??x.amount):num(x.target),...patch})});
  }
  if(x.type==='watch')op(x,(d.watch||[]).some(w=>w.text===x.text)?'same':'change',x.text,(x.detail||'')+' Shown as something to confirm.',n=>{(n.watch??=[]).push(clean({id:uid(),text:x.text,detail:x.detail}))});
 }
 return ops;
}
const n_linked=(d,rules)=>!!d.payCalendar&&rules.some(r=>d.payCalendar.ids.includes(r.id)||d.payCalendar.items.some(i=>i.id===r.id));
const validateRuleWithId=r=>validateRule(r)&&r;
/* chosen: {opId:{on:true,value:'',day:5}} */
export function applyCorrections(input,p,ops,chosen,at){
 const n=structuredClone(input),before=paidFacts(input);let count=0;
 for(const o of ops){const c=chosen[o.id];if(!o.apply||!c?.on)continue;if(o.pick&&!c.value)continue;
  if(o.needDay&&(!Number.isInteger(Number(c.day))||c.day===''||o.weekly&&(c.day<0||c.day>6)||!o.weekly&&(c.day<1||c.day>31)))throw Error('Enter the due day for '+o.title+'.');
  o.apply(n,c.value,Number(c.day));count++}
 const after=paidFacts(n);
 const left=new Map();for(const [,v] of after)left.set(v,(left.get(v)||0)+1);
 for(const [,v] of before){if(!left.get(v))throw Error('Paid history would change, so nothing was applied: '+v);left.set(v,left.get(v)-1)}
 n.corrections=[...(n.corrections||[]),{title:p.title,at,count}].slice(-20);
 return n;
}
/* Every paid bill and received deposit, as plain facts that must survive any import. */
export function paidFacts(d){
 const out=[],months=new Set();for(const k of [...Object.keys(d.paid||{}),...Object.keys(d.received||{})]){const m=k.match(/-(\d{4}-\d{2})-\d+$/)?.[1];if(m)months.add(m)}
 for(const p of Object.values(d.flexPayments||{}))for(const x of p.parts)months.add(x.date.slice(0,7));
 for(const v of Object.values(d.receivedDates||{}))months.add(String(v).slice(0,7));
 for(const m of months)if(validMonth(m)){for(const r of billRows(m,d))if(d.paid?.[r.key])out.push([r.key,'bill|'+r.date+'|'+cents(r.amount)+'|'+norm(r.name)]);for(const r of incomeRows(m,d))if(r.confirmed)out.push([r.key,'pay|'+r.date+'|'+cents(r.amount)+'|'+norm(r.name)])}
 return out;
}
