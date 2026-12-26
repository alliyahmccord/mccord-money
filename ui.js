/* Small HTML helpers shared by every screen. All record text goes through esc(). */
import {money,addDays,weekdayOf,dayDiff,round} from './engine.js';
export const $=id=>document.getElementById(id);
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const fmt=(d,o)=>new Date(d+'T12:00:00Z').toLocaleDateString('en-US',{timeZone:'UTC',...o});
export const monthName=m=>fmt(m+'-01',{month:'long',year:'numeric'});
export const dateName=d=>fmt(d,{month:'short',day:'numeric'});
export const longDate=d=>fmt(d,{weekday:'short',month:'short',day:'numeric'});
export const stamp=x=>x?new Date(x).toLocaleString('en-US',{timeZone:'America/Chicago',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'never';
export const title=(s,b='')=>'<div class="section-title"><h2>'+esc(s)+'</h2>'+b+'</div>';
export const button=(s,a,cls='alt')=>'<button type="button" class="'+cls+' small" data-action="'+esc(a)+'">'+esc(s)+'</button>';
export const row=(name,detail,right='',extra='')=>'<div class="line"><div class="grow"><div class="name">'+esc(name)+'</div>'+(detail?'<small>'+esc(detail)+'</small>':'')+'</div>'+(right===''?'':'<strong class="amt'+(typeof right==='number'&&right<0?' negative':'')+'">'+(typeof right==='number'?money(right):esc(right))+'</strong>')+extra+'</div>';
export const tile=(label,value,style='',action='')=>{const v=typeof value==='number'?money(value):esc(value),body='<small>'+esc(label)+'</small><strong class="'+(typeof value==='number'&&value<0?'negative':'')+'">'+v+'</strong>';return action?'<button type="button" class="tile home-tile '+style+'" data-action="'+esc(action)+'">'+body+'</button>':'<div class="tile '+style+'">'+body+'</div>'};
export const bar=(v,max)=>'<div class="bar" role="img" aria-label="'+esc(money(v)+' of '+money(max))+'"><i style="width:'+Math.min(100,Math.max(0,max>0?v/max*100:0))+'%"></i></div>';
export const field=(label,name,value='',type='text',attrs='')=>'<label>'+esc(label)+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'></label>';
export const amountAttrs='min="0" step="0.01" required inputmode="decimal"',optAmount='min="0" step="0.01" inputmode="decimal"';
export const select=(label,name,options,value,attrs='')=>'<label>'+esc(label)+'<select name="'+name+'" '+attrs+'>'+options.map(([v,l])=>'<option value="'+esc(v)+'" '+(String(v)===String(value??'')?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select></label>';
export const form=(body,save='Save')=>'<form id="dialogForm">'+body+'<button class="primary wide">'+esc(save)+'</button></form>';
export const readForm=f=>Object.fromEntries(new FormData(f));
export const more=(label,body,open=false)=>'<details class="more"'+(open?' open':'')+'><summary>'+esc(label)+'</summary>'+body+'</details>';
export const seg=(items,current,attr)=>'<div class="tabs" role="group">'+items.map(([v,l])=>'<button type="button" data-'+attr+'="'+esc(v)+'" class="'+(v===current?'active':'')+'" aria-pressed="'+(v===current)+'">'+esc(l)+'</button>').join('')+'</div>';

/* ---- Charts: one axis, inspectable by touch or keyboard, always with numbers beside them ---- */
const short=n=>(n<0?'−':'')+'$'+(Math.abs(n)>=1000?round(Math.abs(n)/1000).toFixed(Math.abs(n)>=10000?0:1)+'k':Math.round(Math.abs(n)));
function scale(lo,hi){const span=Math.max(1,hi-lo),raw=span/3,p=10**Math.floor(Math.log10(raw)),step=[1,2,2.5,5,10].map(x=>x*p).find(x=>x>=raw),a=Math.floor(lo/step)*step,b=Math.ceil(hi/step)*step,t=[];for(let x=a;x<=b+step/2;x+=step)t.push(x);return {a,b:b===a?a+step:b,t}}
export function balanceChart(f,label='Projected balance'){
 const W=340,H=170,L=42,R=8,T=12,B=22,rows=f.rows,{a,b,t}=scale(Math.min(0,...rows.map(r=>r.low)),Math.max(0,...rows.map(r=>r.close),f.opening)),x=i=>L+(W-L-R)*(rows.length>1?i/(rows.length-1):.5),y=v=>T+(H-T-B)*(1-(v-a)/(b-a)),low=rows.indexOf(f.lowest);
 let p='M'+x(0)+' '+y(rows[0].opening);rows.forEach((r,i)=>{p+='L'+x(i).toFixed(1)+' '+y(r.low).toFixed(1)+'L'+x(i).toFixed(1)+' '+y(r.close).toFixed(1)});
 const marks=[0,Math.floor((rows.length-1)/2),rows.length-1];
 return '<figure class="chart" data-chart=\''+esc(JSON.stringify(rows.map(r=>[r.date,r.low,r.close,r.income,r.out])))+'\' data-geo="'+[L,R,W].join()+'"><svg viewBox="0 0 '+W+' '+H+'" tabindex="0" role="img" aria-label="'+esc(label+' from '+dateName(f.start)+' to '+dateName(f.end)+'. Lowest '+money(f.lowest.low)+' on '+dateName(f.lowest.date)+'. Ends at '+money(f.closing)+'.')+'">'+t.map(v=>'<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y(v)+'" y2="'+y(v)+'" class="'+(Math.abs(v)<1e-9?'zero':'gridline')+'"/><text x="'+(L-6)+'" y="'+(y(v)+3.5)+'" text-anchor="end">'+short(v)+'</text>').join('')+marks.map((i,k)=>'<text x="'+x(i)+'" y="'+(H-5)+'" text-anchor="'+['start','middle','end'][k]+'">'+dateName(rows[i].date)+'</text>').join('')+'<defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a63f2" stop-opacity=".34"/><stop offset="1" stop-color="#8a63f2" stop-opacity="0"/></linearGradient></defs><path class="area" fill="url(#fade)" d="'+p+'L'+x(rows.length-1)+' '+y(Math.max(a,0))+'L'+x(0)+' '+y(Math.max(a,0))+'z"/><path class="balance" pathLength="1" d="'+p+'"/>'+rows.map((r,i)=>r.income&&rows.length<=62?'<circle class="payday" cx="'+x(i).toFixed(1)+'" cy="'+y(r.close).toFixed(1)+'" r="3"/>':'').join('')+'<circle class="lowpoint" cx="'+x(low)+'" cy="'+y(f.lowest.low)+'" r="5"/><line class="cross" y1="'+T+'" y2="'+(H-B)+'" x1="-9" x2="-9"/></svg><figcaption aria-live="polite">Lowest <strong>'+money(f.lowest.low)+'</strong> on '+dateName(f.lowest.date)+' <span class="muted">· touch the chart to see a day</span></figcaption></figure>';
}
/* Income and spending side by side for each month. */
export function pairBars(rows){
 const max=Math.max(1,...rows.flatMap(r=>[r.income,r.spending]));
 return '<div class="legend"><span><i class="key in"></i>Income</span><span><i class="key out"></i>Spending</span></div><div class="annual">'+rows.map(r=>'<button type="button" class="annual-row textbtn" data-month="'+esc(r.month)+'" aria-label="'+esc(monthName(r.month)+': income '+money(r.income)+', spending '+money(r.spending)+', left '+money(r.left))+'"><span>'+fmt(r.month+'-01',{month:'short'})+'</span><span class="bars"><i style="width:'+r.income/max*100+'%"></i><i class="out" style="width:'+r.spending/max*100+'%"></i></span><strong class="'+(r.left<0?'negative':'')+'">'+money(r.left)+'</strong></button>').join('')+'</div>';
}
export const barList=(items,max=Math.max(1,...items.map(x=>x[1])))=>items.map(([k,v])=>'<div class="chart-row"><div class="row spread"><span>'+esc(k)+'</span><strong>'+money(v)+'</strong></div>'+bar(v,max)+'</div>').join('');
export function bindCharts(root=document){
 const show=(fig,i)=>{const d=JSON.parse(fig.dataset.chart),[L,R,W]=fig.dataset.geo.split(',').map(Number);i=Math.max(0,Math.min(d.length-1,i));fig.dataset.at=i;const r=d[i],x=L+(W-L-R)*(d.length>1?i/(d.length-1):.5),c=fig.querySelector('.cross');c.setAttribute('x1',x);c.setAttribute('x2',x);fig.querySelector('figcaption').innerHTML='<strong>'+longDate(r[0])+': '+money(r[2])+'</strong> <span class="muted">'+(r[3]?'in '+money(r[3])+' · ':'')+'out '+money(r[4])+(r[1]!==r[2]?' · before deposits '+money(r[1]):'')+'</span>'};
 const move=e=>{const fig=e.target.closest?.('.chart');if(!fig||e.type==='pointermove'&&e.pointerType==='touch'&&!e.buttons)return;const s=fig.querySelector('svg').getBoundingClientRect(),[L,R,W]=fig.dataset.geo.split(',').map(Number),n=JSON.parse(fig.dataset.chart).length;if(e.clientY>s.bottom)return;show(fig,Math.round(((e.clientX-s.left)/s.width*W-L)/(W-L-R)*(n-1)))};
 root.addEventListener('pointerdown',move);root.addEventListener('pointermove',move);
 root.addEventListener('keydown',e=>{const fig=e.target.closest?.('.chart');if(fig&&/^Arrow(Left|Right)$/.test(e.key)){e.preventDefault();show(fig,Number(fig.dataset.at??0)+(e.key==='ArrowRight'?1:-1))}});
}
