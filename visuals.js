/* The money pictures: spending dial, check glasses, money river, room ahead, load ahead.
   Every number arrives already calculated by engine.js. Motion always shows money moving, and stops for reduced motion. */
import {money,add,round,num} from './engine.js';
import {esc,dateName,longDate,fmt,monthName} from './ui.js';
export const calm=()=>matchMedia('(prefers-reduced-motion:reduce)').matches;
export const hue={home:'#2f9d78',payoff:'#7d55e8',food:'#c98a1c',cars:'#3f86d8',us:'#c9673a',kids:'#1fa2b8',other:'#8a8994',savings:'#bda9ff',left:'#bdb6d8'};
const paths={home:'<path d="M4 11 12 4l8 7v9h-5.500v-6h-5v6H4z"/>',payoff:'<path d="M4 7h16v11H4zM4 11h16M8 15h3"/>',food:'<path d="M4 9h16l-1.6 10H5.600zM8 9l3-5M16 9l-3-5M9.5 13v3M14.5 13v3"/>',cars:'<path d="M4 16v-3.5L6 7h12l2 5.5V16zM4 12.500h16M6.5 16v2M17.5 16v2"/>',us:'<path d="M7 4h10c0 5-1.5 8-5 8s-5-3-5-8zM12 12v7M8.5 20h7"/>',kids:'<circle cx="12" cy="7" r="3"/><path d="M6 20c0-5 2.500-7.5 6-7.500s6 2.5 6 7.5"/>',other:'<path d="M5 5h6v6H5zM13 5h6v6h-6zM5 13h6v6H5zM13 13h6v6h-6z"/>',savings:'<path d="M12 4 5 8v5c0 4 3 6.3 7 7.5 4-1.2 7-3.5 7-7.5V8z"/>'};
export const icon=k=>'<svg class="gi" viewBox="0 0 24 24" aria-hidden="true">'+(paths[k]||paths.other)+'</svg>';
const whole=n=>'$'+Math.round(num(n)).toLocaleString('en-US'),brief=n=>n>=10000?'$'+(n/1000).toFixed(0)+'k':whole(n);
const svg=(t,a={})=>{const e=document.createElementNS('http://www.w3.org/2000/svg',t);for(const k in a)e.setAttribute(k,a[k]);return e};
/* Numbers roll up once, then stay put. The real value is in the page from the start for screen readers. */
export function roll(el,to,ms=900,show=money){if(!el)return;const id=(el._roll=(el._roll||0)+1);if(calm()||!ms){el.textContent=show(to);return}const t0=performance.now(),from=num(el._at);const step=t=>{if(el._roll!==id||!el.isConnected)return;/* A frame can carry a time from before the start. Without the floor it would show a wild number. */const p=Math.min(1,Math.max(0,(t-t0)/ms)),e=1-(1-p)**4;el.textContent=show(p<1?round(from+(to-from)*e):to);if(p<1)requestAnimationFrame(step);else el._at=to};requestAnimationFrame(step)}

// ---------- The spending dial ----------
const CX=160,CY=156,R=138,SWEEP=204,marks=[50,75,100,125,150,200,250,300,350,400,450,500,600,750,900,1000,1250,1500,2000,2500,3000,4000,5000,6000,7500,10000,15000,20000,30000,50000];
export const dialMax=s=>marks.find(x=>x>=Math.max(s.limit*1.38,s.comfortable*1.6,50))||Math.ceil(s.limit*1.4/1e4)*1e4;
const at=(deg,r)=>{const a=(deg-90)*Math.PI/180;return [CX+r*Math.cos(a),CY+r*Math.sin(a)]},P=(deg,r)=>at(deg,r).map(x=>x.toFixed(2)).join(' ');
const arc=(a,b,r)=>'M'+P(a,r)+'A'+r+' '+r+' 0 '+(b-a>180?1:0)+' 1 '+P(b,r);
const word={ok:'Comfortable',careful:'Careful',over:'Too much'},sign={ok:'✓',careful:'!',over:'×'};
export const zoneWord=l=>word[l];
/* What the amount does, in plain words. Never a scolding. */
export function meaning(s,w,rooms){
 const hold=s.comfortable<=0;
 if(!w.amount)return (hold?'Everything in the account already has a job. Planned bills come first. ':'')+s.note;
 const day=dateName,later=w.level==='ok'?null:rooms.find((r,i)=>i&&r.room>=w.amount),when=later?' It is comfortable from <strong>'+day(later.date)+'</strong> if nothing else extra is spent.':w.level==='ok'?'':' It does not become comfortable in the next 10 weeks.';
 const text={'':'Everything planned still gets paid. Your tightest day, '+day(w.lowDate)+', would be at <strong>'+money(w.low)+'</strong>.',cushion:'Bills still get paid, but it uses part of your '+money(s.cushion)+' cushion. Your tightest day, '+day(w.lowDate)+', would be at <strong>'+money(w.low)+'</strong>.',timing:w.first?'It only works if the '+day(w.first.date)+' check lands before that day’s bills. If the check is late, you are <strong>'+money(w.first.short)+'</strong> short that day.':'',estimate:'It leans on pay that is still an estimate.',short:'Planned bills would be <strong>'+money(-w.end)+'</strong> short by '+day(w.endDate)+'.'}[w.why];
 return text+when;
}
export function dial(s,picked){
 const max=dialMax(s),A=-SWEEP/2,deg=v=>A+Math.min(1,Math.max(0,v/max))*SWEEP,z=[['ok',0,s.comfortable],['careful',s.comfortable,s.limit],['over',s.limit,max]].filter(x=>x[2]-x[1]>max*.004),gap=.9;
 const seg=([k,a,b],i,all)=>{const p=deg(a)+(i?gap:0),q=deg(b)-(i<all.length-1?gap:0);return '<path class="zone z-'+k+'" d="'+arc(p,Math.max(p+.8,q),R)+'"/><path class="lit z-'+k+'" data-a="'+p+'" data-b="'+Math.max(p+.8,q)+'" d="'+arc(p,Math.max(p+.8,q),R)+'" pathLength="1"/>'};
 const ticks=Array.from({length:51},(_,i)=>{const d=A+SWEEP*i/50,big=i%10===0;return '<path class="tick'+(big?' big':'')+'" d="M'+P(d,R-13)+'L'+P(d,R-(big?22:17))+'"/>'}).join('');
 let used=-999;const tag=(v,k)=>{const d=deg(v);if(v<=0||v>=max||d-used<15)return '';used=d;const [x,y]=at(d,R-32);return '<text class="mark-'+k+'" x="'+x.toFixed(1)+'" y="'+(y+3).toFixed(1)+'" text-anchor="'+(d<-40?'start':d>40?'end':'middle')+'">'+whole(v)+'</text>'};
 return '<div class="dial" data-max="'+max+'"><svg viewBox="0 0 320 214" aria-hidden="true"><defs><radialGradient id="dg" cx=".5" cy=".18" r=".9"><stop offset="0" stop-color="#3a1f86" stop-opacity=".55"/><stop offset=".55" stop-color="#120c24" stop-opacity=".6"/><stop offset="1" stop-color="#050507" stop-opacity="0"/></radialGradient><linearGradient id="hand" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#6a3de0" stop-opacity="0"/><stop offset=".5" stop-color="#cfc8ea"/><stop offset="1" stop-color="#ffffff"/></linearGradient><radialGradient id="bead"><stop offset="0" stop-color="#fff"/><stop offset=".28" stop-color="#e4dcff"/><stop offset=".5" stop-color="#9b78f7" stop-opacity=".55"/><stop offset="1" stop-color="#6a3de0" stop-opacity="0"/></radialGradient></defs><circle cx="'+CX+'" cy="'+CY+'" r="'+(R-8)+'" fill="url(#dg)"/>'+z.map(seg).join('')+ticks+tag(s.comfortable,'ok')+tag(s.limit,'careful')+'<g class="needle" style="transform-origin:'+CX+'px '+CY+'px"><path d="M'+(CX-1.6)+' '+(CY-R+30)+'L'+(CX-.7)+' '+(CY-R+3)+'h1.4L'+(CX+1.6)+' '+(CY-R+30)+'z" fill="url(#hand)"/><circle cx="'+CX+'" cy="'+(CY-R)+'" r="17" fill="url(#bead)"/><circle cx="'+CX+'" cy="'+(CY-R)+'" r="5" fill="#ffffff"/></g></svg><div class="dial-read"><small data-r="label"></small><div class="big" data-r="amount"></div><div class="verdict" data-r="word"></div></div></div>'+
 '<input type="range" class="rail" min="0" max="'+max+'" step="'+(max<=150?1:max<=1000?5:25)+'" value="'+Math.min(max,picked??s.comfortable)+'" aria-label="Amount to check against the scale">'+
 '<ul class="stops"><li class="z-ok"><b>✓ Comfortable</b><span>'+(s.comfortable>0?'up to '+money(s.comfortable):'nothing extra yet')+'</span></li><li class="z-careful"><b>! Careful</b><span>'+(s.limit>s.comfortable?'up to '+money(s.limit):'not right now')+'</span></li><li class="z-over"><b>× Too much</b><span>'+(s.limit>0?'over '+money(s.limit):'any extra for now')+'</span></li></ul>';
}
export const thinking=picked=>'<div class="think"><label for="think">Thinking of spending</label><div class="think-row"><span class="dollar"><i aria-hidden="true">$</i><input id="think" type="number" inputmode="decimal" min="0" step="0.01" placeholder="0" value="'+(picked??'')+'"></span>'+[20,50,100,200].map(v=>'<button type="button" class="chip" data-think="'+v+'">$'+v+'</button>').join('')+'</div><p class="says" role="status" aria-live="polite"></p></div>';
export function mountDial(root,s,rooms,weigh,{picked=null,animate=false,onPick}={}){
 const box=root.querySelector('.dial');if(!box)return null;
 const max=+box.dataset.max,needle=box.querySelector('.needle'),read=k=>box.querySelector('[data-r='+k+']'),rail=root.querySelector('.rail'),input=root.querySelector('#think'),says=root.querySelector('.says'),lit=[...box.querySelectorAll('.lit')];
 let shown=0,raf=0;
 const place=v=>{shown=v;const d=-SWEEP/2+Math.min(1,v/max)*SWEEP;needle.style.transform='rotate('+d+'deg)';for(const p of lit){const a=+p.dataset.a,b=+p.dataset.b,f=Math.min(1,Math.max(0,(d-a)/(b-a)));p.style.strokeDasharray=f+' 2';p.style.opacity=f>0?1:0}};
 const glide=(to,ms)=>{cancelAnimationFrame(raf);if(calm()||!ms)return place(to);const from=shown,t0=performance.now();const step=t=>{const p=Math.min(1,Math.max(0,(t-t0)/ms)),e=p===1?1:1-2**(-9*p)*Math.cos(p*5.2);place(Math.max(0,from+(to-from)*e));if(p<1&&box.isConnected)raf=requestAnimationFrame(step);else place(to)};raf=requestAnimationFrame(step)};
 const show=(v,ms=520,typed=false)=>{
  picked=v;const w=weigh(s,v??0),rest=v===null,level=rest?(s.comfortable>0?'ok':'careful'):w.level;
  root.dataset.level=level;read('label').textContent=rest?(s.comfortable>0?'Comfortable to spend':'Comfortable to spend'):'If you spend';
  const amount=rest?s.comfortable:w.amount;read('amount').classList.toggle('long',money(amount).length>7);if(ms)roll(read('amount'),amount,Math.min(ms,700));else{read('amount')._roll=(read('amount')._roll||0)+1;read('amount').textContent=money(amount);read('amount')._at=amount}
  read('word').innerHTML=rest?'<span>until '+esc(longDate(s.cutoff))+'</span>':'<i aria-hidden="true">'+sign[level]+'</i>'+word[level];
  glide(amount,ms);rail.value=Math.min(max,amount);rail.style.setProperty('--p',Math.min(1,amount/max)*100+'%');rail.setAttribute('aria-valuetext',money(amount)+', '+(rest?'comfortable limit':word[level]));
  says.innerHTML=meaning(s,w,rooms);if(!typed&&input)input.value=rest?'':String(w.amount);
  root.querySelectorAll('[data-think]').forEach(b=>b.classList.toggle('active',+b.dataset.think===v));
  document.querySelectorAll('.room-col').forEach(c=>c.classList.toggle('fits',!rest&&+c.dataset.room>=w.amount&&w.amount>0));
  const line=document.querySelector('.room-line');if(line){const m=+line.dataset.max;line.hidden=rest||!w.amount||w.amount>m;line.style.bottom=Math.min(100,w.amount/m*100)+'%'}
  onPick?.(v);
 };
 rail.addEventListener('input',()=>show(+rail.value,0));rail.addEventListener('change',()=>rail.blur());
 input?.addEventListener('input',()=>show(input.value===''?null:Math.max(0,num(input.value)),420,true));
 root.addEventListener('click',e=>{const b=e.target.closest('[data-think]');if(b)show(picked===+b.dataset.think?null:+b.dataset.think)});
 let drag=null;box.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY,on:e.pointerType==='mouse'}});
 const turn=e=>{const b=box.querySelector('svg').getBoundingClientRect(),k=b.width/320,x=e.clientX-b.left-CX*k,y=e.clientY-b.top-CY*k;let d=Math.atan2(x,-y)*180/Math.PI;if(d>150)d=SWEEP/2;if(d<-150)d=-SWEEP/2;const v=Math.max(0,Math.min(1,(d+SWEEP/2)/SWEEP))*max,step=+rail.step;show(Math.round(v/step)*step,0)};
 box.addEventListener('pointermove',e=>{if(!drag)return;if(!drag.on&&Math.abs(e.clientX-drag.x)<7)return;if(!drag.on){drag.on=true;try{box.setPointerCapture(e.pointerId)}catch{}}turn(e)});
 for(const t of ['pointerup','pointercancel','pointerleave'])box.addEventListener(t,()=>{drag=null});
 if(animate&&!calm()){place(0);read('amount').textContent=money(0);setTimeout(()=>{if(box.isConnected)show(picked,1500)},180);says.innerHTML=meaning(s,weigh(s,picked??0),rooms);root.dataset.level='ok';read('label').textContent='Comfortable to spend'}
 else show(picked,0);
 return {show};
}

// ---------- When there is more room ----------
export function roomChart(rooms){
 const days=[rooms[0],...rooms.slice(1).filter(r=>r.income>0).slice(0,5)],max=Math.max(50,...days.map(r=>r.room));
 return '<div class="rooms"><div class="room-plot"><div class="room-line" data-max="'+max+'" hidden></div>'+days.map((r,i)=>'<div class="room-col" data-room="'+r.room+'"><div class="room-bar" style="height:'+Math.max(1.5,r.room/max*100)+'%;--i:'+i+'"><b>'+brief(r.room)+'</b></div></div>').join('')+'</div><div class="room-days">'+days.map((r,i)=>'<span>'+(i?esc(dateName(r.date)):'Today')+'</span>').join('')+'</div></div>';
}

// ---------- Check glasses ----------
/* A tapered tumbler, 64 by 128. Each layer is one group, to scale; the gold on top is what is left. */
const T0=12,T1=112,side=y=>8+(y-6)/118*5.5,ell=(y,k)=>{const l=side(y),r=64-l,w=(r-l)/2;return k?'A'+w+' 4.2 0 0 1 '+l.toFixed(2)+' '+y.toFixed(2):'A'+w+' 4.2 0 0 0 '+r.toFixed(2)+' '+y.toFixed(2)};
const slab=(y0,y1,c)=>'<path fill="'+c+'" d="M'+side(y0).toFixed(2)+' '+y0.toFixed(2)+ell(y0,0)+'L'+(64-side(y1)).toFixed(2)+' '+y1.toFixed(2)+ell(y1,1)+'z"/>';
const cavity='M'+side(8)+' 8L'+side(T1)+' '+T1+ell(T1,0)+'L'+(64-side(8))+' 8z';
function tumbler(layers,max,i){
 let y=T1,body='',top=null;for(const [k,v] of layers){const h=Math.max(1.6,v/max*(T1-T0)),n=y-h;body+=slab(n+(h>3?.7:.3),y,hue[k]);y=n;top=k}
 const l=side(y),surface=top?'<ellipse cx="32" cy="'+y.toFixed(2)+'" rx="'+(32-l).toFixed(2)+'" ry="4.2" fill="'+hue[top]+'"/><ellipse cx="32" cy="'+y.toFixed(2)+'" rx="'+(32-l).toFixed(2)+'" ry="4.2" fill="#fff" fill-opacity=".34"/>':'';
 return '<svg class="cup" viewBox="0 0 64 128" aria-hidden="true" style="--i:'+i+'"><defs><clipPath id="cv'+i+'"><path d="'+cavity+'"/></clipPath><linearGradient id="gl'+i+'"><stop offset="0" stop-color="#000000" stop-opacity=".62"/><stop offset=".13" stop-color="#000000" stop-opacity=".16"/><stop offset=".2" stop-color="#fff" stop-opacity=".5"/><stop offset=".27" stop-color="#fff" stop-opacity=".1"/><stop offset=".62" stop-color="#fff" stop-opacity="0"/><stop offset=".86" stop-color="#000000" stop-opacity=".22"/><stop offset=".95" stop-color="#fff" stop-opacity=".2"/><stop offset="1" stop-color="#000000" stop-opacity=".5"/></linearGradient><linearGradient id="bs'+i+'" x2="0" y2="1"><stop offset="0" stop-color="'+hue[layers[0]?.[0]||'left']+'" stop-opacity=".55"/><stop offset=".5" stop-color="#fff" stop-opacity=".12"/><stop offset="1" stop-color="#fff" stop-opacity=".34"/></linearGradient></defs>'+
 '<path d="M'+side(T1)+' '+T1+ell(T1,0)+'L'+(64-side(121))+' 121A19 4.2 0 0 1 '+side(121)+' 121z" fill="url(#bs'+i+')"/><path d="'+cavity+'" fill="#fff" fill-opacity=".035"/><g clip-path="url(#cv'+i+')"><g class="pour">'+body+surface+'</g></g><path d="'+cavity+'" fill="url(#gl'+i+')"/><path d="M6.5 6 12.7 121A19.3 4.4 0 0 0 51.3 121L57.5 6" fill="none" stroke="#ffffff" stroke-opacity=".38" stroke-width=".9"/><ellipse cx="32" cy="6" rx="25.5" ry="3.7" fill="#fff" fill-opacity=".04" stroke="#ffffff" stroke-opacity=".62" stroke-width=".9"/></svg>';
}
export function glasses(flows,chosen){
 const max=Math.max(1,...flows.map(f=>Math.max(f.in,f.out)));
 return '<div class="glasses" role="group" aria-label="Choose a paycheck or month">'+flows.map((f,i)=>{
  const layers=[...f.groups.map(g=>[g.id,g.amount]),...(f.left>0?[['left',f.left]]:[])],on=f.id===chosen,name=f.month?fmt(f.month+'-01',{month:'short'}):f.first&&!f.pay?'Now':dateName(f.start);
  return '<button type="button" class="glass'+(on?' on':'')+(f.short?' short':'')+'" data-flow="'+esc(f.id)+'" aria-pressed="'+on+'" aria-label="'+esc((f.month?monthName(f.month):name+' to '+dateName(f.end))+': '+money(f.in)+' available, '+money(f.out)+' going out, '+(f.short?money(f.short)+' short':money(f.left)+' left'))+'">'+tumbler(layers,max,i)+'<b>'+esc(name)+'</b><small>'+(f.short?'−'+brief(f.short):brief(f.left)+' left')+'</small></button>'}).join('')+'</div>';
}
/* One thin line of the same picture, for Home. */
export function splitBar(f){
 const total=Math.max(f.in,f.out,1),parts=[...f.groups.map(g=>[g.id,g.name,g.amount]),...(f.left>0?[['left','Left',f.left]]:[])];
 return '<div class="split" role="img" aria-label="'+esc(parts.map(p=>p[1]+' '+money(p[2])).join(', '))+'">'+parts.map(([k,,v],i)=>'<i style="flex:'+v/total+' 1 0;background:'+hue[k]+';--i:'+i+'"></i>').join('')+'</div><ul class="split-key">'+parts.sort((a,b)=>b[2]-a[2]).slice(0,4).map(([k,n,v])=>'<li><i style="background:'+hue[k]+'"></i>'+esc(n)+'<b>'+whole(v)+'</b></li>').join('')+'</ul>';
}

// ---------- The money river ----------
const unitFor=t=>[1,2,5,10,20,25,50,100,200,500].find(u=>t/u<=260)||1000;
export function river(f,open){
 const from=f.sources.filter(s=>s.amount>0),labels=[...f.groups.map(g=>({id:g.id,name:g.name,amount:g.amount,sub:g.paid>=g.amount-.004&&g.paid>0?'✓ all paid':g.paid>0?money(add(g.amount,-g.paid))+' to go':[...new Set(g.items.slice().sort((a,b)=>b.amount-a.amount).map(x=>x.name.split(' \u00b7 ')[0]))].join(', ')}))];
 return '<div class="river" data-open="'+esc(open||'')+'"><div class="spring">'+from.map(s=>'<div><small>'+esc(s.name)+'</small><strong data-roll="'+s.amount+'">'+money(s.amount)+'</strong></div>').join('<em aria-hidden="true">+</em>')+(from.length?'':'<div><small>Coming in</small><strong>$0.00</strong></div>')+'</div><div class="bed"><svg aria-hidden="true"></svg><canvas aria-hidden="true"></canvas>'+labels.map((g,i)=>'<button type="button" class="branch" data-group="'+g.id+'" aria-expanded="'+(open===g.id)+'" style="--i:'+i+'"><span class="gicon" style="color:'+hue[g.id]+'">'+icon(g.id)+'</span><span class="grow"><b>'+esc(g.name)+'</b><small>'+esc(g.sub)+'</small></span><strong data-roll="'+g.amount+'">'+money(g.amount)+'</strong></button>').join('')+'</div><div class="pool'+(f.short?' short':'')+'"><span>'+(f.short?'Not covered yet':f.month?'Left over':'Stays in the account')+'</span><strong data-roll="'+(f.short||f.left)+'">'+(f.short?'−':'')+money(f.short||f.left)+'</strong></div></div><p class="muted unit"></p>';
}
let stopRiver=null;
export function mountRiver(root,f,{animate=false}={}){
 stopRiver?.();const el=root.querySelector('.river');if(!el)return;
 const bed=el.querySelector('.bed'),art=bed.querySelector('svg'),canvas=bed.querySelector('canvas'),btns=[...bed.querySelectorAll('.branch')],total=Math.max(f.in,f.out,.01),unit=unitFor(total),moving=!calm();
 root.querySelector('.unit').textContent=total>unit?(moving?'Each light is about '+whole(unit)+'. ':'')+'Tap a line to see what is in it.':'';
 let raf=0,alive=true,seen=true,strips=[],W=0;
 const layout=()=>{
  W=bed.clientWidth;const wide=Math.min(170,W*.31),k=wide/total,list=[...f.groups.map(g=>({id:g.id,v:g.amount})),...(f.left>0?[{id:'left',v:f.left}]:[])].map(s=>({...s,w:Math.max(2.5,s.v*k)})),full=list.reduce((a,s)=>a+s.w,0),x0=4,R=x0+full+19;let y=16,used=0;
  strips=list.map((s,i)=>{const cx=x0+full-used-s.w/2;used+=s.w;if(s.id==='left')return {...s,cx,down:true};const h=Math.max(54,s.w+14),mid=y+h/2;y+=h;const b=btns[i];b.style.top=(mid-Math.min(h,64)/2)+'px';b.style.height=Math.min(h,64)+'px';b.style.paddingLeft=(R+8)+'px';return {...s,cx,y:mid,rad:s.w/2+10,R}});
  const H=y+18;bed.style.height=H+'px';art.setAttribute('viewBox','0 0 '+W+' '+H);art.setAttribute('width',W);art.setAttribute('height',H);art.replaceChildren();
  const defs=svg('defs'),sh=svg('linearGradient',{id:'sheen'});art.append(defs);defs.append(sh);for(const [o,c,a] of [[0,'#fff',.22],[.1,'#fff',.03],[.45,'#fff',.1],[.72,'#000',.05],[1,'#000',.34]])sh.append(svg('stop',{offset:o,'stop-color':c,'stop-opacity':a}));
  for(const [i,s] of strips.entries()){
   const c=hue[s.id],id='rv'+i,g=svg('linearGradient',s.down?{id,gradientUnits:'userSpaceOnUse',x1:0,y1:0,x2:0,y2:H}:{id,gradientUnits:'userSpaceOnUse',x1:s.cx,y1:Math.max(0,s.y-s.rad-40),x2:s.R,y2:s.y});
   for(const [o,col,op] of s.down?[[0,'#ffffff',.5],[.28,'#8d84b5',.34],[.75,'#aaa2cc',.42],[1,'#e2dfec',.74]]:[[0,'#ffffff',.42],[.45,c,.5],[1,c,.92]])g.append(svg('stop',{offset:o,'stop-color':col,'stop-opacity':op}));defs.append(g);
   s.len=s.down?H:(s.y-s.rad)+Math.PI/2*s.rad+(s.R-s.cx-s.rad);
   const p=svg('path',{class:'ribbon','data-group':s.id,d:s.down?'M'+s.cx+' 0V'+H:'M'+s.cx+' 0V'+(s.y-s.rad)+'A'+s.rad+' '+s.rad+' 0 0 0 '+(s.cx+s.rad)+' '+s.y+'H'+s.R,stroke:'url(#'+id+')','stroke-width':Math.max(1.5,s.w-1.4),pathLength:1,style:'--i:'+i});art.append(p);
   if(s.down)art.append(svg('rect',{x:s.cx-s.w/2,y:0,width:Math.max(1.5,s.w-.7),height:H,fill:'url(#sheen)'}));
   if(!s.down)art.append(svg('rect',{class:'cap','data-group':s.id,x:s.R-1,y:s.y-Math.max(3,s.w/2),width:3,height:Math.max(6,s.w),rx:1.5,fill:c,style:'--i:'+i}));
  }
  art.append(svg('rect',{x:x0-2,y:0,width:full+3,height:2.5,rx:1.2,fill:'#ffffff'}));
  const D=Math.min(2,devicePixelRatio||1);canvas.width=W*D;canvas.height=H*D;canvas.style.width=W+'px';canvas.style.height=H+'px';canvas.getContext('2d').setTransform(D,0,0,D,0,0);return H;
 };
 let H=layout();
 const focus=()=>{const o=el.dataset.open;el.classList.toggle('focus',!!o);el.querySelectorAll('.ribbon,.cap').forEach(p=>p.classList.toggle('dim',!!o&&p.dataset.group!==o));btns.forEach(b=>b.setAttribute('aria-expanded',b.dataset.group===o))};focus();
 if(animate){el.classList.add('pouring');el.querySelectorAll('[data-roll]').forEach((x,i)=>{const v=+x.dataset.roll,neg=x.closest('.pool.short');x._at=0;roll(x,v,1100+i*90,n=>(neg?'−':'')+money(n))});setTimeout(()=>el.classList.remove('pouring'),3600)}
 if(moving){
  const g=canvas.getContext('2d'),glow={};
  const sprite=c=>glow[c]||=(()=>{const s=document.createElement('canvas');s.width=s.height=24;const q=s.getContext('2d'),r=q.createRadialGradient(12,12,0,12,12,12);r.addColorStop(0,'#fff');r.addColorStop(.18,c);r.addColorStop(.42,c+'55');r.addColorStop(1,c+'00');q.fillStyle=r;q.fillRect(0,0,24,24);return s})();
  const bits=strips.flatMap((s,i)=>Array.from({length:Math.max(1,Math.round(s.v/unit))},()=>({i,o:Math.random()*2-1,t:-Math.random()*(animate?2.1:6),v:105+Math.random()*75,z:2.6+Math.random()*2.6})));
  const spot=(s,q,d)=>{if(s.down)return [s.cx+q,d];const v=s.y-s.rad,L=Math.PI/2*s.rad;if(d<v)return [s.cx+q,d];if(d<v+L){const a=(d-v)/s.rad,r=s.rad-q;return [s.cx+s.rad-r*Math.cos(a),v+r*Math.sin(a)]}return [s.cx+s.rad+(d-v-L),s.y-q]};
  let last=performance.now();
  const frame=t=>{
   if(!alive)return;if(!el.isConnected){alive=false;return}raf=requestAnimationFrame(frame);const dt=Math.min(.05,(t-last)/1000);last=t;if(!seen||document.hidden)return;
   g.clearRect(0,0,W,H);g.globalCompositeOperation='lighter';g.lineCap='round';const o=el.dataset.open;
   for(const b of bits){b.t+=dt;if(b.t<0)continue;const s=strips[b.i],d=b.t*b.v*(1+Math.min(1,b.t)*.5);if(d>=s.len){b.t=-Math.random()*4.5;b.o=Math.random()*2-1;continue}
    const q=b.o*Math.max(0,s.w/2-2.2),[x,y]=spot(s,q,d),[u,w]=spot(s,q,Math.max(0,d-b.z*4.5)),near=Math.min(1,d/18,(s.len-d)/(s.down?40:16)),turned=!s.down&&d>(s.y-s.rad)*.72,c=turned?hue[s.id]:'#d9ceff',a=near*(o&&o!==s.id?.1:1);
    g.globalAlpha=a*.42;g.strokeStyle=c;g.lineWidth=b.z*.42;g.beginPath();g.moveTo(u,w);g.lineTo(x,y);g.stroke();g.globalAlpha=a;g.drawImage(sprite(c),x-b.z,y-b.z,b.z*2,b.z*2)}
   g.globalAlpha=1;
  };raf=requestAnimationFrame(frame);
 }
 const io=new IntersectionObserver(e=>{seen=e[0].isIntersecting});io.observe(bed);
 const ro=new ResizeObserver(()=>{if(bed.clientWidth!==W&&bed.clientWidth){H=layout();focus()}});ro.observe(bed);
 stopRiver=()=>{alive=false;cancelAnimationFrame(raf);io.disconnect();ro.disconnect();stopRiver=null};
 return {focus};
}
export const leaveRiver=()=>stopRiver?.();

// ---------- What gets lighter ----------
export function loadChart(rows){
 const max=Math.max(1,...rows.map(r=>r.total)),done=rows.filter(r=>r.done.length);
 return '<div class="load" role="img" aria-label="'+esc(rows.map(r=>fmt(r.month+'-01',{month:'long'})+' '+money(r.total)).join(', '))+'">'+rows.map((r,i)=>'<div class="load-col"><div class="load-plot"><i style="height:'+Math.max(r.total?2:.8,r.total/max*100)+'%;--i:'+i+'"><b>'+brief(r.total)+'</b></i></div><span>'+fmt(r.month+'-01',{month:'short'})+'</span></div>').join('')+'</div>'+(done.length?'<h3>Planned to finish</h3><ul class="done-list">'+done.map(r=>'<li><span>After '+fmt(r.month+'-01',{month:'long'})+'</span><b>'+esc(r.done.join(', '))+'</b></li>').join('')+'</ul>':'');
}
