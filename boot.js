/* If the app files fail to start, offer a repair that leaves every household record alone. */
(function(){
 function repair(){
  var jobs=[];
  if(window.caches)jobs.push(caches.keys().then(function(k){return Promise.all(k.filter(function(x){return x.indexOf('mccord-app-')===0||x.indexOf('mccord-sdk-')===0}).map(function(x){return caches.delete(x)}))}));
  if(navigator.serviceWorker)jobs.push(navigator.serviceWorker.getRegistrations().then(function(r){return Promise.all(r.filter(function(x){return x.scope.indexOf('/mccord-money/')>-1||location.pathname.indexOf('/mccord-money/')<0}).map(function(x){return x.unregister()}))}));
  Promise.all(jobs).catch(function(){}).then(function(){location.reload()});
 }
 function show(){
  if(window.mccordReady||document.getElementById('repair'))return;
  var d=document.createElement('section');d.id='repair';d.className='login';
  d.innerHTML='<h2>McCord Money did not start.</h2><p>Your household records are safe. This only downloads the app files again.</p><button type="button" class="primary wide">Repair and reopen</button>';
  d.querySelector('button').onclick=repair;document.querySelector('main').prepend(d);
 }
 window.addEventListener('error',function(e){if(e.target&&e.target.tagName==='SCRIPT'||!window.mccordReady)setTimeout(show,800)},true);
 setTimeout(show,15000);
})();
