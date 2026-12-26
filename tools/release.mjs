/* Stamp a release: node tools/release.mjs 5.0.1   (or --check to verify that sw.js matches the files) */
import {readFileSync as read,writeFileSync as write} from 'node:fs';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url),f=p=>new URL(p,root),text=p=>read(f(p),'utf8');
const FILES=['index.html','style.css','boot.js','app.js','plan.js','ui.js','visuals.js','engine.js','corrections.js','review.js','local.js','updates.js','config.js','manifest.json','icon-v3.png','icon.png','display.woff2','display-italic.woff2','text.woff2'];
const arg=process.argv[2],version=arg&&arg!=='--check'?arg:text('app.js').match(/VERSION='([\d.]+)'/)[1];
if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('Use a version such as 5.0.1');
if(arg&&arg!=='--check'){
 write(f('app.js'),text('app.js').replace(/VERSION='[\d.]+'/,`VERSION='${version}'`));
 write(f('index.html'),text('index.html').replace(/\?v=[\d.]+/g,'?v='+version).replace(/(household · )[\d.]+/,'$1'+version));
}
const sdk=[...text('app.js').matchAll(/https:\/\/www\.gstatic\.com\/firebasejs\/([\d.]+)\/[\w-]+\.js/g)];
const files=Object.fromEntries(FILES.map(p=>[p,createHash('sha256').update(read(f(p))).digest('hex')]));
const out=text('tools/sw.template.js').replace('__VERSION__',version).replace('__FILES__',JSON.stringify(files,null,1)).replace('__SDK__',JSON.stringify({version:sdk[0][1],files:[...new Set(sdk.map(x=>x[0]))]}));
if(arg==='--check'){if(out!==text('sw.js'))throw Error('sw.js does not match the app files. Run: node tools/release.mjs <new version>');console.log('Release '+version+' is consistent.')}
else{write(f('sw.js'),out);console.log('Stamped '+version)}
