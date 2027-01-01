/* Editing tools: add recipes, edit them, log cooks, add photos.
   Active only after a GitHub token is saved in this browser (Editing setup).
   Every save is a commit to this repo through the GitHub API; the Action then rebuilds index.json. */
window.Editor=(()=>{
const KEY='cookbook-gh',PEND='cookbook-pending',TTL=15*60*1000;
const store={
  get(k){try{return JSON.parse(localStorage.getItem(k)||'null')}catch(e){return null}},
  set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}},
  del(k){try{localStorage.removeItem(k)}catch(e){}}
};
const cfg=()=>{const c=store.get(KEY);return c&&c.token&&c.repo?c:null};
const enabled=()=>!!cfg();
const CATS=['Main','Soup & stew','Side & salad','Sauce & basics','Breakfast','Dessert & baking','Drink'];
const today=()=>new Date(Date.now()-new Date().getTimezoneOffset()*6e4).toISOString().slice(0,10);
const slug=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,70)||'recipe';
const lines=s=>s.split('\n').map(x=>x.trim()).filter(Boolean);
const b64=s=>{let x='';new TextEncoder().encode(s).forEach(c=>x+=String.fromCharCode(c));return btoa(x)};
const unb64=s=>new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0)));

function toast(msg,err){
  let t=document.getElementById('toast');
  if(!t){t=document.createElement('div');t.id='toast';t.setAttribute('role','status');document.body.appendChild(t)}
  t.textContent=msg;t.className=err?'err show':'show';
  clearTimeout(t._h);t._h=setTimeout(()=>t.className='',err?9000:5000);
}

// ---- GitHub API -------------------------------------------------------
async function api(path,opts={}){
  const c=cfg();
  const method=opts.method||'GET';
  const res=await fetch(`https://api.github.com/repos/${c.repo}/contents/${path}`,{
    method,body:opts.body,
    headers:{Authorization:`Bearer ${c.token}`,Accept:'application/vnd.github+json',...(opts.body?{'Content-Type':'application/json'}:{})}
  });
  if(res.status===404&&method==='GET')return null;
  if(!res.ok){
    const j=await res.json().catch(()=>({}));
    const e=new Error(res.status===401?'GitHub rejected the token. Replace it in Editing setup.'
      :res.status===403?'The token can’t write to this repo. It needs Contents: read and write.'
      :res.status===404?'Repo not found. Check the repo name and that the token covers it.'
      :j.message||('GitHub error '+res.status));
    e.status=res.status;throw e;
  }
  return res.json();
}
// Read the file from GitHub, change it, write it back. Re-reads once if someone else changed it first.
async function saveJson(path,mutate,msg){
  for(let i=0;i<2;i++){
    const f=await api(path);
    const cur=f?JSON.parse(unb64(f.content)):null;
    const next=mutate(cur);
    try{
      await api(path,{method:'PUT',body:JSON.stringify({message:msg,content:b64(JSON.stringify(next,null,2)),...(f?{sha:f.sha}:{})})});
      return next;
    }catch(e){if(e.status!==409&&e.status!==422)throw e}
  }
  throw new Error('This recipe changed somewhere else while saving. Try again.');
}
const pathOf=(id,kind)=>kind==='cocktail'?`recipes/c-${id}.json`:`recipes/${id}.json`;
const saveRecipe=(id,mutate,msg,kind)=>saveJson(pathOf(id,kind),mutate,msg);
async function deleteJson(path,msg){const f=await api(path);if(f)await api(path,{method:'DELETE',body:JSON.stringify({message:msg,sha:f.sha})})}
const deleteRecipe=(id,msg,kind)=>deleteJson(pathOf(id,kind),msg);

// ---- Keep the page current until GitHub finishes republishing ---------
function pend(id,obj){const p=store.get(PEND)||{};p[id]={t:Date.now(),r:obj};store.set(PEND,p)}
function overlay(list,menus){
  const p=store.get(PEND)||{},keep={};
  for(const id in p){
    if(Date.now()-p[id].t>TTL)continue;
    keep[id]=p[id];
    const isM=id.startsWith('menu:'),isC=id.startsWith('cocktail:'),isB=id==='bar',L=isM?menus:list,key=isM?id.slice(5):isC?id.slice(9):id;
    if(!L)continue;
    const i=L.findIndex(x=>isM?x.date===key:isC?x.kind==='cocktail'&&x.id===key:isB?x.kind==='bar':x.id===key&&x.kind!=='cocktail'&&x.kind!=='bar');
    if(p[id].r===null){if(i>=0)L.splice(i,1)}else if(i>=0)L[i]=p[id].r;else L.push(p[id].r);
  }
  store.set(PEND,keep);
}
function local(id,obj,kind){
  const cx=kind==='cocktail',LIST=cx?COCKTAILS:R;
  pend(cx?'cocktail:'+id:id,obj);
  const i=LIST.findIndex(x=>x.id===id);
  if(obj===null){if(i>=0)LIST.splice(i,1);return}
  const o=JSON.parse(JSON.stringify(obj));
  prep(o);
  if(i>=0)LIST[i]=o;else LIST.push(o);
}

// ---- Photos -----------------------------------------------------------
const isHeic=f=>/hei[cf]/i.test(f.type||'')||/\.hei[cf]$/i.test(f.name||'');
// HEIC (iPhone photos) opens natively only in Safari. Elsewhere a small converter is fetched the first time one is chosen.
const HEIC_SRC='https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js';
function loadHeic(){
  if(window.heic2any)return Promise.resolve();
  return new Promise((res,rej)=>{const sc=document.createElement('script');sc.src=HEIC_SRC;sc.onload=res;sc.onerror=()=>{sc.remove();rej(new Error('Couldn’t load the HEIC converter. Check your connection and try again, or export the photo as a JPEG.'))};document.head.appendChild(sc)});
}
async function bitmap(file){
  try{return await createImageBitmap(file,{imageOrientation:'from-image'})}catch(e){}
  try{return await createImageBitmap(file)}catch(e){}
  if(isHeic(file)){
    await loadHeic();
    let out;try{out=await window.heic2any({blob:file,toType:'image/jpeg',quality:.92})}catch(e){throw new Error(`Couldn’t convert ${file.name}. Try exporting it as a JPEG.`)}
    return createImageBitmap(Array.isArray(out)?out[0]:out);
  }
  try{ // last resort: let an <img> element decode it
    const u=URL.createObjectURL(file),im=new Image();im.src=u;await im.decode();const bm=await createImageBitmap(im);URL.revokeObjectURL(u);return bm;
  }catch(e){throw new Error(`This browser can’t read ${file.name}. Try a JPEG or PNG.`)}
}
function shrink(bmp,max,q){
  const s=Math.min(1,max/Math.max(bmp.width,bmp.height)),c=document.createElement('canvas');
  c.width=Math.round(bmp.width*s);c.height=Math.round(bmp.height*s);
  c.getContext('2d').drawImage(bmp,0,0,c.width,c.height);
  return new Promise(res=>c.toBlob(b=>{const f=new FileReader();f.onload=()=>res(f.result);f.readAsDataURL(b)},'image/jpeg',q));
}
async function uploadPhotos(id,files){
  const out=[];
  for(const [i,f] of [...files].entries()){
    const bmp=await bitmap(f),full=await shrink(bmp,1600,.85),th=await shrink(bmp,400,.8);
    const stamp=new Date().toISOString().replace(/\D/g,'').slice(0,14);
    const p=`photos/${id}/${stamp}-${i+1}${Math.random().toString(36).slice(2,5)}.jpg`,tp=p.replace('.jpg','-t.jpg');
    await api(p,{method:'PUT',body:JSON.stringify({message:`Add photo: ${id}`,content:full.split(',')[1]})});
    await api(tp,{method:'PUT',body:JSON.stringify({message:`Add thumbnail: ${id}`,content:th.split(',')[1]})});
    PH[p]=full;PH[tp]=th;out.push(p);
  }
  return out;
}

// ---- Wrap a save with status, errors and local refresh ----------------
async function run(btn,label,fn,done){
  const old=btn.textContent;btn.disabled=true;btn.textContent=label;
  try{await fn();toast(done||'Saved. The site republishes in about a minute.')}
  catch(e){toast(e.message,true);btn.disabled=false;btn.textContent=old;return false}
  return true;
}

// ---- Pieces the main page calls ---------------------------------------
// One "+" that opens a small list of text links (keeps the filter row clear on phones)
function addMenu(items){return enabled()?`<span class="addmenu"><button type="button" class="plus" aria-expanded="false" aria-label="Add">+</button><span class="addlist" hidden>${items.map(([h,t])=>`<a href="${h}">${t}</a>`).join('')}</span></span>`:''}
function homeBar(){return addMenu([['#/menu/new','Plan a menu'],['#/add','Add recipe']])}
function cHomeBar(){return addMenu([['#/cadd','Add cocktail']])}
function closeAddMenus(except){document.querySelectorAll('.addmenu .addlist').forEach(l=>{if(l===except)return;l.hidden=true;l.previousElementSibling.setAttribute('aria-expanded','false')})}
document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('.addmenu .plus');
  if(b){const l=b.parentNode.querySelector('.addlist');const open=l.hidden;closeAddMenus(l);l.hidden=!open;b.setAttribute('aria-expanded',String(open));return}
  if(!(e.target.closest&&e.target.closest('.addmenu')))closeAddMenus();
});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeAddMenus()});
function footer(){const n=enabled()?R.filter(noIng).length+R.filter(r=>r.review).length:0;
  return `<p class="foot">${n?`<a href="#/tidy">To tidy (${n})</a>`:''}</p>`}
function recipeTools(r){
  if(!enabled())return'';
  return `<div id="cookForm"></div>`;
}
// Pencil icon in the sub-header line, styled like the share icon.
function editLink(r){
  if(!enabled())return'';
  const cx=r.kind==='cocktail',what=cx?'cocktail':'recipe';
  return `<a class="share edit" href="${cx?'#/cedit/':'#/edit/'}${encodeURIComponent(r.id)}" aria-label="Edit ${what}" title="Edit ${what}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/></svg></a>`;
}
// ---- Photos: quick add on the recipe page. Date defaults to today and can be changed; comment is optional.
function photoTools(r){
  if(!enabled())return'';
  return `<button type="button" class="qopen" id="qopen">+ Add photos</button>`;
}

// The quick-add form opens in its own window over the recipe; it closes when the photos are saved.
function openQuickAdd(r){
  const opener=document.activeElement;
  const ov=document.createElement('div');ov.className='qov';ov.setAttribute('role','dialog');ov.setAttribute('aria-modal','true');ov.setAttribute('aria-label','Add photos');
  ov.innerHTML=`<form id="qadd" class="qpanel"><div class="qhead"><h3>Add photos</h3><button type="button" class="qx2" aria-label="Close">×</button></div><label>Photos<input type="file" name="qfiles" accept="image/*,.heic,.heif" multiple required></label><div class="qrow"><label>Date<input type="date" name="qdate" value="${today()}" required></label><label>Comment<input type="text" name="qnote" placeholder="Optional"></label></div><button class="btn" type="submit">Add photos</button></form>`;
  const close=()=>{document.removeEventListener('keydown',onKey);ov.remove();opener&&opener.focus&&opener.focus()};
  const onKey=k=>{if(k.key==='Escape')close()};
  ov.addEventListener('click',e=>{if(e.target===ov||e.target.closest('.qx2'))close()});
  const qa=ov.querySelector('form');
  qa.onsubmit=async ev=>{
    ev.preventDefault();
    const files=qa.qfiles.files;
    if(!files.length){toast('Choose one or more photos first.',true);return}
    const date=qa.qdate.value||today(),note=qa.qnote.value.trim();
    await run(qa.querySelector('button[type=submit]'),'Uploading…',async()=>{
      const up=await uploadPhotos(r.id,files);
      const next=await saveRecipe(r.id,c=>{
        c.photos=[...(c.photos||[]),...up];
        c.photoMeta={...(c.photoMeta||{}),...Object.fromEntries(up.map(p=>[p,{date,note}]))};
        return c;
      },`Add photos: ${r.title}`,r.kind);
      local(r.id,next,r.kind);close();route();
    },`Added ${files.length} photo${files.length>1?'s':''}.`);
  };
  document.addEventListener('keydown',onKey);document.body.appendChild(ov);qa.qfiles.focus();
}

function afterRecipe(r){
  const qo=$('#qopen');
  if(qo)qo.onclick=()=>openQuickAdd(r);
  if(!enabled())return;
  const okRev=$('#okRev');
  if(okRev)okRev.onclick=async()=>{
    // "It looks fine": clear the flag without opening the edit form
    await run(okRev,'Saving…',async()=>{
      const next=await saveRecipe(r.id,c=>{c.review=false;return c},`Mark reviewed: ${r.title}`,r.kind);
      local(r.id,next,r.kind);route();
    },'Marked as reviewed.');
  };
}


// ---- Add / edit a recipe ----------------------------------------------
const QTY=/^[\d¼½¾⅓⅔⅛⅜⅝⅞]/;
// A pasted step block can arrive on one line ("1. Mix. 2. Bake." or "Step 1 Mix. Step 2 Bake."); break it at each marker.
const splitSteps=t=>t.split(/\s+(?=Step\s*\d+\b)/i).flatMap(x=>x.split(/\s+(?=\d{1,2}[.)]\s+[A-Z])/));
const addSteps=(out,t)=>splitSteps(t).forEach(x=>{const c=cleanStep(x);if(c)out.steps.push(c)});
function parsePaste(txt){
  const out={title:'',source:'',ingredients:[],steps:[],notes:[]};
  let mode='pre';
  for(const raw of txt.replace(/\r/g,'').split('\n').map(x=>x.trim()).filter(Boolean)){
    const t=raw.replace(/^[-•*]\s+/,'');
    if(/^https?:\/\/\S+$/.test(t)&&!out.source){out.source=t;continue}
    if(/^ingredients?:?$/i.test(t)){mode='ing';continue}
    if(/^(preparation|directions?|instructions?|method|steps?):?$/i.test(t)||/^step\s*\d+\.?$/i.test(t)){mode='step';continue}
    const n=t.match(/^(notes?|tips?):\s*(.*)$/i);
    if(n){if(n[2])out.notes.push(n[2]);else mode='note';continue}
    if(mode==='pre'){
      if(!out.title&&t.length<120&&!QTY.test(t)){out.title=t;continue}
      if(QTY.test(t)&&t.length<140){mode='ing';out.ingredients.push(t);continue}
      out.notes.push(t);continue;
    }
    if(mode==='ing'){
      if(t.length>90&&/[.!]$/.test(t)){mode='step';addSteps(out,t);continue}
      out.ingredients.push(/:$/.test(t)||/^for the /i.test(t)?'## '+t.replace(/:$/,''):t);continue;
    }
    if(mode==='step'){addSteps(out,t);continue}
    out.notes.push(t);
  }
  return out;
}
const GLASSES=['Coupe','Rocks','Highball','Collins','Martini','Nick and Nora','Tulip','Tiki mug','Wine glass','Flute'];
const RATINGS=[['','—'],['fav','Favorite'],['skip','Not again']];
function form(r,kind){
  const cx=kind==='cocktail',LIST=cx?COCKTAILS:R,noun=cx?'cocktail':'recipe';
  const isNew=!r;
  r=r||(cx?{kind:'cocktail',title:'',source:'',base:'',glass:'',garnish:'',credit:'',intro:'',rating:'',tags:[],ingredients:[],steps:[],legacy_notes:'',cooked:[],photos:[]}:{title:'',source:'',category:'Main',season:[],tags:[],ingredients:[],steps:[],legacy_notes:'',cooked:[],photos:[]});
  const locked=!cx&&(r.cooked||[]).length>0,lastD=(r.cooked||[]).map(x=>x.date).sort().pop(),
    seas=locked&&!(r.season||[]).includes('all-year')?(r.season_override&&(r.season||[]).length?[].concat(r.season):[seasonOf(lastD)]):[].concat(r.season||[]);
  document.title=(isNew?'Add '+noun:'Edit '+r.title)+(cx?' · Cocktails':' · Recipes');
  app.innerHTML=`<a class="back" href="${isNew?(cx?'#/cocktails':'#/'):(cx?'#/c/':'#/r/')+encodeURIComponent(r.id)}">← ${isNew?(cx?'All cocktails':'All recipes'):'Back to '+noun}</a>
  <h1>${isNew?'Add a '+noun:'Edit '+noun}</h1>
  ${isNew?`<details open class="paste"><summary>Paste a whole ${noun}</summary><textarea id="paste" rows="8" placeholder="Title, link, Ingredients, then the steps"></textarea><p class="act"><button class="btn ghost" type="button" id="fill">Fill the form</button></p><p class="help">Splits the text into title, link, ingredients, steps and notes. Check the result below, then add amounts to the steps if you want them.</p></details>`:''}
  <form id="rf" novalidate>
  <label class="f">Title<input type="text" name="title" value="${esc(r.title)}" required></label>
  <p id="dup" class="warn" hidden></p>
  <label class="f">Source link<input type="url" name="source" value="${esc(r.source||'')}" placeholder="https://"></label>
  ${cx?`<label class="f">Base spirit<select name="base"><option value="">Choose automatically</option>${BASES.map(b=>`<option${b===r.base?' selected':''}>${b}</option>`).join('')}</select><span class="help">Leave on automatic and it follows the biggest spirit in the ingredients.</span></label>
  <label class="f">Glass<input type="text" name="glass" value="${esc(r.glass||'')}" list="glasses" placeholder="Coupe"><datalist id="glasses">${GLASSES.map(g=>`<option value="${g}">`).join('')}</datalist></label>
  <label class="f">Garnish<input type="text" name="garnish" value="${esc(r.garnish||'')}" placeholder="Lime wheel"></label>
  <label class="f">From<input type="text" name="credit" value="${esc(r.credit||'')}" placeholder="Bar or book, if you know it"></label>
  <label class="f">Our verdict<select name="rating">${RATINGS.map(([k,l])=>`<option value="${k}"${k===(r.rating||'')?' selected':''}>${l}</option>`).join('')}</select></label>
  <label class="f">Description<textarea name="intro" rows="2" placeholder="Optional, shown under the title">${esc(r.intro||'')}</textarea></label>`:`  <label class="f">Category<select name="category">${CATS.map(c=>`<option${c===r.category?' selected':''}>${esc(c)}</option>`).join('')}</select></label>
  <fieldset class="f"><legend>Season</legend><div class="checks">${SEAS.map(s=>`<label><input type="checkbox" name="season" value="${s}"${seas.includes(s)?' checked':''}${(isNew&&locked)||seas.includes('all-year')?' disabled':''}> ${cap(s)}</label>`).join('')}<label><input type="checkbox" name="season" value="all-year"${seas.includes('all-year')?' checked':''}> All year</label></div>
   <p class="help" id="seasonHelp"></p></fieldset>
`}
  <label class="f">Tags<input type="text" name="tags" value="${esc((r.tags||[]).map(capTag).join(', '))}" placeholder="${cx?'Weeknight, Entertaining':'Dinner, Weeknight'}"><span class="help">Separate with commas.</span></label>
  <label class="f">Ingredients<textarea name="ingredients" rows="10">${esc((r.ingredients||[]).join('\n'))}</textarea><span class="help">One per line. Start a line with ## for a group heading, like ## For the sauce. Search reads only these lines and the title. For a link, use Add link or type [words](https://…).</span></label>
  <div id="prev"></div>
  <label class="f">Steps<textarea name="steps" rows="14">${esc((r.steps||[]).map(cleanStep).filter(Boolean).join('\n\n'))}</textarea><span class="help">Leave a blank line between steps. Start a line with ## for a heading, like ## For the sauce. Type amounts into the steps yourself if you want them there.</span></label>
  <div id="sprev"></div>
  ${isNew?`<fieldset class="f"><legend>Made on</legend><input type="date" name="madeon" value="${today()}"><label class="chk2"><input type="checkbox" name="notmade"> I haven’t made it yet</label><span class="help">The date and the notes below are saved together as the first entry in the ${cx?'drink':'cook'} log.</span></fieldset>
  <label class="f">Notes from this cook<textarea name="cooknote" rows="4" placeholder="What you changed, how it turned out"></textarea></label>
  <label class="f">Photos<input type="file" name="photos" accept="image/*,.heic,.heif" multiple></label>`
  :`${(r.cooked||[]).length?'':`<label class="f">Notes<textarea name="notes" rows="4">${esc(legacyText(r))}</textarea><span class="help">Notes without a date. Once you log a cook, they move into the first entry.</span></label>`}
  ${(r.cooked||[]).length?`<fieldset class="f"><legend>${cx?'Drink Log':'Cook Log'}</legend>${[...r.cooked].map((e,k)=>`<div class="entry"><input type="date" name="ed${k}" value="${esc(e.date)}" required><textarea name="en${k}" rows="3" aria-label="Notes for ${esc(e.date)}">${esc(e.note||'')}</textarea>${(e.photos||[]).length?`<div class="keepph">${e.photos.map(p=>`<label class="chk"><input type="checkbox" name="ek${k}" value="${esc(p)}" checked> <img src="${esc(thumb(p))}" alt="" width="48" height="48"></label>`).join('')}</div><span class="help">Untick a photo to remove it from this entry. The file stays in the repo.</span>`:''}<label class="chk2"><input type="checkbox" name="er${k}"> Delete this entry${(e.photos||[]).length?' (its photos stay in the repo)':''}</label></div>`).join('')}<span class="help">Change a date or note, untick a photo, or tick Delete. Saved with the rest of the recipe.</span></fieldset>`:''}
  ${!isNew?`<fieldset class="f" id="photoSet"><legend>Photos</legend>${(r.photos||[]).length?`<div class="phlist">${[...r.photos].sort((a,b)=>(((r.photoMeta||{})[a]||{}).date||'9999-99-99').localeCompare(((r.photoMeta||{})[b]||{}).date||'9999-99-99')).map(p=>{const m=(r.photoMeta||{})[p]||{};return `<div class="phrow" data-p="${esc(p)}"><label class="chk"><input type="checkbox" name="gkeep" value="${esc(p)}" checked> <img src="${esc(thumb(p))}" alt="" width="64" height="64"></label><label class="fld">Date<input type="date" name="gd" value="${esc(m.date||'')}"></label><label class="fld">Comment<input type="text" name="gn" value="${esc(m.note||'')}" placeholder="Optional"></label></div>`}).join('')}</div><span class="help">Untick a photo to remove it from the recipe. Dates and comments save with the recipe.</span>`:'<p class="help">No photos yet. Add some from the recipe page, or below.</p>'}</fieldset>`:''}
  <fieldset class="f" id="madeSet"><legend>Made it</legend><label class="chk2"><input type="checkbox" name="madeit"> Add a new entry to the ${cx?'Drink':'Cook'} Log</label>
  <div id="madeFields" hidden><label class="f">Made on<input type="date" name="mdate" value="${today()}"></label><label class="f">Notes<textarea name="mnote" rows="3" placeholder="What you changed, how it turned out"></textarea></label><label class="f">Photos<input type="file" name="mphotos" accept="image/*,.heic,.heif" multiple></label></div></fieldset>
  <label class="f">Add photos<input type="file" name="gphotos" accept="image/*,.heic,.heif" multiple><span class="help">Photos for the recipe itself, not tied to a cook. They show in the Photos section.</span></label>`}
  <p class="act"><button class="btn" type="submit">${isNew?'Add '+noun:'Save changes'}</button> <a class="btn ghost" href="${isNew?(cx?'#/cocktails':'#/'):(cx?'#/c/':'#/r/')+encodeURIComponent(r.id)}">Cancel</a></p>
  ${isNew?'':`<p class="act"><button class="lnk danger" type="button" id="del">Delete this ${noun}</button></p>`}
  </form>`;
  const f=$('#rf');
  const val=()=>({title:f.title.value.trim(),source:f.source.value.trim(),category:f.category?f.category.value:'',...(cx?{base:f.base.value,glass:f.glass.value.trim(),garnish:f.garnish.value.trim(),credit:f.credit.value.trim(),rating:f.rating.value,intro:f.intro.value.trim()}:{}),
    season:[...f.querySelectorAll('[name=season]:checked')].map(x=>x.value),tags:f.tags.value.split(',').map(x=>capTag(x)).filter(Boolean),
    ingredients:lines(f.ingredients.value).map(normHead),steps:lines(f.steps.value).map(normHead),notes:f.notes?f.notes.value.trim():''});
  const norm=s=>s.toLowerCase().replace(/[^a-z0-9]/g,''),base=u=>u.split('?')[0].replace(/\/$/,'');
  function check(){
    const v=val(),d=LIST.filter(x=>x.id!==r.id&&((v.title&&norm(x.title)===norm(v.title))||(v.source&&x.source&&base(x.source)===base(v.source))));
    const el=$('#dup');el.hidden=!d.length;
    el.innerHTML=d.length?`Already in the ${cx?'cocktail list':'cookbook'}: ${d.map(x=>`<a href="${cx?'#/c/':'#/r/'}${encodeURIComponent(x.id)}">${esc(x.title)}</a>`).join(', ')}.`:'';
    const ing=v.ingredients.filter(l=>headOf(l)===null);
    const setPrev=(id,html)=>{const el=$('#'+id),was=el.querySelector('details');const open=was?was.open:false;el.innerHTML=html;if(open&&el.querySelector('details'))el.querySelector('details').open=true};
    setPrev('prev',ing.length?`<details class="prevbox"><summary>Formatted preview</summary><ul>${ing.slice(0,40).map(l=>`<li>${rich(l)} <small>→ ${esc(cx?(needName(l)||'not counted (optional or garnish)'):(clean(plain(l)).join(' ')||'nothing searchable'))}</small></li>`).join('')}</ul></details>`:`<p class="help">No ingredients yet, so ingredient searches won’t find this ${noun}.</p>`);
    const st=v.steps.map(cleanStep).filter(Boolean);
    setPrev('sprev',st.length?`<details class="prevbox"><summary>Formatted preview</summary>${stepsHtml(st)}</details>`:'');
  }
  // "Add link" button under every free-text box: wraps the selected words as [words](address).
  f.querySelectorAll('textarea').forEach(t=>{
    if(!/^(ingredients|steps|notes|mnote|note|en\d+)$/.test(t.name))return;
    const b=document.createElement('button');b.type='button';b.className='linkbtn';b.textContent='Add link';
    b.onclick=()=>{
      const a=t.selectionStart,z=t.selectionEnd;let words=t.value.slice(a,z);
      if(!words)words=prompt('Words to show as the link')||'';if(!words)return;
      const url=(prompt('Web address (https://…)')||'').trim();if(!/^https?:\/\/\S+$/.test(url))return toast('That needs to start with https://');
      t.setRangeText('['+words+']('+url+')',a,z,'end');t.dispatchEvent(new Event('input',{bubbles:true}));t.focus()};
    t.insertAdjacentElement('afterend',b)});
  f.addEventListener('input',check);check();
  if(!isNew)f.madeit.onchange=()=>{$('#madeFields').hidden=!f.madeit.checked};
  const ayBox=f.querySelector('[name=season][value=all-year]');
  const syncSeason=()=>{
    if(!ayBox)return;
    const ay=ayBox.checked,made=isNew?!f.notmade.checked:locked;
    f.querySelectorAll('[name=season]:not([value=all-year])').forEach(x=>{x.disabled=ay||(isNew&&made);if(ay)x.checked=false});
    $('#seasonHelp').textContent=ay?'Shows under every season.':made?(isNew?'Set by the Made on date.':'Follows the last cooked date. Tick different seasons to set your own.'):'Used until you log a cook; then the cooked date takes over.';
  };
  if(isNew)f.notmade.addEventListener('change',()=>{const m=!f.notmade.checked;f.madeon.disabled=!m;f.cooknote.disabled=!m;f.photos.disabled=!m;syncSeason()});
  if(ayBox)ayBox.addEventListener('change',syncSeason);syncSeason();
  if(isNew){$('#fill').onclick=()=>{
    const p=parsePaste($('#paste').value);
    if(!p.title&&!p.ingredients.length&&!p.steps.length){toast('Nothing to split yet. Paste the recipe text first.',true);return}
    f.title.value=p.title;f.source.value=p.source;f.ingredients.value=p.ingredients.join('\n');f.steps.value=p.steps.join('\n\n');(f.cooknote||f.notes).value=p.notes.join('\n');
    check();f.title.scrollIntoView({behavior:'smooth'});
    toast(`Filled in ${p.ingredients.length} ingredients and ${p.steps.length} steps. Check them before saving.`);
  }}
  f.onsubmit=async ev=>{
    ev.preventDefault();const v=val();
    if(!v.title){toast('Add a title first.',true);f.title.focus();return}
    const made=isNew&&!f.notmade.checked,madeIt=!isNew&&f.madeit.checked;
    if(madeIt&&!f.mdate.value){toast('Pick the date you made it.',true);f.mdate.focus();return}
    const orig=isNew?[]:(r.cooked||[]).map((e,k)=>{const kb=[...f.querySelectorAll(`input[name="ek${k}"]`)];return{e,k,date:f['ed'+k].value,note:f['en'+k].value.trim(),del:f['er'+k].checked,hadP:kb.length>0,keep:kb.filter(x=>x.checked).map(x=>x.value)}});
    const gbox=isNew?[]:[...f.querySelectorAll('input[name=gkeep]')];
    const keepMeta=Object.fromEntries(isNew?[]:[...f.querySelectorAll('.phrow')].filter(row=>row.querySelector('input[name=gkeep]').checked).map(row=>[row.dataset.p,{date:row.querySelector('[name=gd]').value,note:row.querySelector('[name=gn]').value.trim()}]));
    const bad=orig.find(o=>!o.del&&!o.date);if(bad){toast((cx?'Every drink log entry needs':'Every cook log entry needs')+' a date, or tick Delete.',true);f['ed'+bad.k].focus();return}
    if(made&&!f.madeon.value){toast('Pick the date you made it, or tick “I haven’t made it yet”.',true);f.madeon.focus();return}
    let id=r.id;
    if(isNew){id=slug(v.title);for(let n=2;(cx?COCKTAILS.some(x=>x.id===id):R.some(x=>x.id===id)||REF.some(x=>x.id===id));n++)id=slug(v.title)+'-'+n}
    await run(f.querySelector('button[type=submit]'),'Saving…',async()=>{
      const gp=!isNew&&f.gphotos.files.length?await uploadPhotos(id,f.gphotos.files):[];
      const added=made?await uploadPhotos(id,f.photos.files):(madeIt?await uploadPhotos(id,f.mphotos.files):[]);
      // photos the owner unticked here; their files are deleted after the save, if nothing else still uses them
      const gone=[...gbox.filter(x=>!x.checked).map(x=>x.value),...orig.filter(o=>o.hadP).flatMap(o=>(o.e.photos||[]).filter(p=>!o.keep.includes(p)))];
      const next=await saveRecipe(id,cur=>{
        if(isNew&&cur)throw new Error('A recipe with this file name already exists. Change the title slightly.');
        const c=cur||(cx?{id,kind:'cocktail',source:'',tags:[],ingredients:[],steps:[],legacy_notes:'',cooked:[],photos:[]}:{id,source:'',tags:[],ingredients:[],steps:[],legacy_notes:'',season:[],category:'Main',cooked:[],photos:[]});
        foldNotes(c);
        const prev=JSON.stringify(c.season||[]),wantAY=v.season.includes('all-year'),hadAY=(c.season||[]).includes('all-year');
        if(cx){Object.assign(c,{kind:'cocktail',title:v.title,source:v.source,base:v.base,glass:v.glass,garnish:v.garnish,credit:v.credit,rating:v.rating,intro:v.intro,tags:v.tags,ingredients:v.ingredients,steps:v.steps,legacy_notes:v.notes,review:false});delete c.season;delete c.category}
        else{
        if(JSON.stringify(c.category)!==JSON.stringify(v.category))delete c.category_auto;
        if(wantAY||!locked)c.season=v.season;else if(hadAY)c.season=[];if(wantAY||!locked)delete c.season_override;
        if(JSON.stringify(c.season||[])!==prev)delete c.season_auto;
        Object.assign(c,{title:v.title,source:v.source,category:v.category,tags:v.tags,ingredients:v.ingredients,steps:v.steps,legacy_notes:v.notes,review:false})}
        c.legacy_notes=legacyText(c);
        if(!isNew)for(const o of orig){const i=(c.cooked||[]).findIndex(x=>x.date===o.e.date&&(x.note||'')===(o.e.note||''));if(i<0)continue;if(o.del)c.cooked.splice(i,1);else c.cooked[i]={...c.cooked[i],date:o.date,note:o.note,...(o.hadP?{photos:o.keep}:{})}}
        if(gbox.length){const drop=new Set(gbox.filter(x=>!x.checked).map(x=>x.value));c.photos=(c.photos||[]).filter(p=>!drop.has(p));c.photoMeta=Object.fromEntries(Object.entries({...(c.photoMeta||{}),...keepMeta}).filter(([p])=>(c.photos||[]).includes(p)))}
        if(!cx&&!isNew&&locked&&!wantAY){const ds=(c.cooked||[]).map(x=>x.date).sort().pop(),der=ds?seasonOf(ds):null;
          if(v.season.length&&!(v.season.length===1&&v.season[0]===der)){c.season=v.season;c.season_override=true}else{c.season=[];delete c.season_override}
          delete c.season_auto}
        if(gp.length){c.photos=[...(c.photos||[]),...gp];c.photoMeta={...(c.photoMeta||{}),...Object.fromEntries(gp.map(p=>[p,{date:today(),note:''}]))}}
        if(madeIt)(c.cooked=c.cooked||[]).push({date:f.mdate.value,note:f.mnote.value.trim(),photos:added});
        foldNotes(c);c.legacy_notes=legacyText(c);
        if(isNew){c.cooked=made?[{date:f.madeon.value,note:f.cooknote.value.trim(),photos:added}]:[];if(!cx)c.season=v.season.includes('all-year')?['all-year']:made?[]:v.season;c.legacy_notes=''}
        return c;
      },`${isNew?'Add':'Edit'} ${noun}: ${v.title}`,kind);
      local(id,next,kind);
      const still=new Set([...(next.photos||[]),...(next.cooked||[]).flatMap(e=>e.photos||[])]);
      const failed=[];
      for(const p of [...new Set(gone)].filter(p=>!still.has(p))){
        for(const path of [p,p.replace(/\.jpg$/,'-t.jpg')]){try{await deleteJson(path,`Remove photo: ${v.title}`)}catch(e){failed.push(path)}}
      }
      if(failed.length)toast('Saved, but these photo files could not be deleted: '+failed.join(', '));
      location.hash=(cx?'#/c/':'#/r/')+encodeURIComponent(id);
    });
  };
  if(!isNew)$('#del').onclick=async()=>{
    if(!confirm(`Delete “${r.title}”? Its photos stay in the repo.`))return;
    await run($('#del'),'Deleting…',async()=>{await deleteRecipe(r.id,`Delete ${noun}: ${r.title}`,kind);local(r.id,null,kind);location.hash=cx?'#/cocktails':'#/'},cx?'Cocktail deleted.':'Recipe deleted.');
  };
  scrollTo(0,0);
}

// ---- Editing setup ----------------------------------------------------
function settings(){
  const c=cfg()||{},guess=location.hostname.endsWith('.github.io')?`${location.hostname.split('.')[0]}/${location.pathname.split('/')[1]||''}`:'';
  document.title='Editing setup · Recipes';
  app.innerHTML=`<a class="back" href="#/">← All recipes</a><h1>Editing setup</h1>
  <p class="meta">Editing needs a GitHub token saved in this browser. Do this once on your Mac. Phones and other browsers stay read-only.</p>
  <ol class="steps"><li>Open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub’s new fine-grained token page</a>.</li>
  <li>Under Repository access, choose Only select repositories and pick this cookbook repo.</li>
  <li>Under Permissions, set Contents to Read and write. Leave everything else off.</li>
  <li>Set an expiration (one year is the longest), create the token, and paste it below.</li></ol>
  <form id="sf" novalidate>
  <label class="f">Repository<input type="text" name="repo" value="${esc(c.repo||guess)}" placeholder="your-username/repo-name" required></label>
  <label class="f">Token<input type="password" name="token" value="${esc(c.token||'')}" autocomplete="off" required></label>
  <p class="act"><button class="btn" type="submit">Save and test</button> ${c.token?'<button class="btn ghost" type="button" id="rm">Remove token from this browser</button>':''}</p></form>`;
  $('#sf').onsubmit=async ev=>{
    ev.preventDefault();const f=ev.target,repo=f.repo.value.trim().replace(/^https?:\/\/github\.com\//,'').replace(/\.git$/,'').replace(/\/$/,''),token=f.token.value.trim();
    if(!/^[\w.-]+\/[\w.-]+$/.test(repo)||!token){toast('Enter the repository as owner/name and paste the token.',true);return}
    const old=store.get(KEY);store.set(KEY,{repo,token});
    const ok=await run(f.querySelector('.btn'),'Testing…',async()=>{
      const res=await fetch(`https://api.github.com/repos/${repo}`,{headers:{Authorization:`Bearer ${token}`,Accept:'application/vnd.github+json'}});
      if(res.status===401)throw new Error('GitHub rejected the token.');
      if(res.status===404)throw new Error('Repo not found, or the token doesn’t cover it.');
      if(!res.ok)throw new Error('GitHub error '+res.status);
      const j=await res.json();
      if(j.permissions&&j.permissions.push===false)throw new Error('The token can read this repo but not write to it. Set Contents to Read and write.');
    },'Editing is on. Add recipe and Edit recipe now appear.');
    if(!ok){old?store.set(KEY,old):store.del(KEY)}else location.hash='#/';
  };
  if($('#rm'))$('#rm').onclick=()=>{store.del(KEY);toast('Token removed from this browser.');route()};
  scrollTo(0,0);
}

// ---- Menus: one plain-text box, like the weekly menu you already write -----
function parseMenu(txt){
  const out={date:'',sections:[]};let cur=null,first=true;
  const sec=n=>{cur={name:n,items:[]};out.sections.push(cur)};
  for(const raw of txt.replace(/\r/g,'').split('\n')){
    const t=raw.trim();if(!t)continue;
    const d=t.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if(first){first=false;
      if(!/^https?:/i.test(t)&&!/:$/.test(t)&&(d||t.toLowerCase().includes(RESTAURANT.toLowerCase()))){
        if(d){const y=+d[3]<100?2000+ +d[3]:+d[3];out.date=`${y}-${pad2(d[1])}-${pad2(d[2])}`}
        continue;
      }}
    const h=t.match(/^([^:\/]{1,30}):$/);
    if(h){sec(h[1].trim());continue}
    if(!cur)sec('Menu');
    const line=t.replace(/^[-•*]\s*/,''),u=line.match(/https?:\/\/\S+/);
    if(u){const url=u[0].replace(/[).,]+$/,''),text=line.replace(u[0],'').replace(/[\s\-–:]+$/,'').trim();cur.items.push(text?{text,url}:{url})}
    else cur.items.push({text:line});
  }
  out.sections=out.sections.filter(x=>x.items.length);
  return out;
}
const menuText=m=>m.sections.map(sc=>`${sc.name}:\n${sc.items.map(i=>i.url?(i.text?i.text+' '+i.url:i.url):i.text).join('\n')}`).join('\n\n');
function defaultMenuDate(){
  const now=new Date(),t=isoDate(now),dow=now.getDay(),sun=addDays(t,-dow);
  return MENUS.some(m=>m.date===sun)?addDays(sun,7):(dow===0?t:addDays(t,7-dow));
}
function localMenu(date,obj){
  pend('menu:'+date,obj);
  const i=MENUS.findIndex(x=>x.date===date);
  if(obj===null){if(i>=0)MENUS.splice(i,1);return}
  if(i>=0)MENUS[i]=obj;else MENUS.push(obj);
}
function menuForm(m){
  const isNew=!m;
  document.title=(isNew?'Plan a menu':'Edit menu')+' · Recipes';
  app.innerHTML=`<a class="back" href="#/">← Back</a><h1>${isNew?'Plan a menu':'Edit menu'}</h1>
  <p class="meta">${esc(RESTAURANT)}</p>
  <form id="mf" novalidate>
  <label class="f">Week starting<input type="date" name="date" value="${esc(m?m.date:defaultMenuDate())}"${isNew?'':' disabled'} required><span class="help">The Sunday the menu starts. It shows as this week’s menu for seven days from then, and as next week’s menu before that.</span></label>
  <label class="f">Menu<textarea name="text" rows="16" placeholder="Dinner:&#10;https://cooking.nytimes.com/recipes/…&#10;&#10;Lunch:&#10;Broccoli rabe and Italian sausage&#10;&#10;Treat:&#10;https://…&#10;&#10;Other:&#10;-Make brown rice">${esc(m?menuText(m):'')}</textarea><span class="help">Paste the whole menu. A line ending in a colon starts a section, a recipe link goes on its own line, and anything else is listed as written. A first line with a date, like “43-22 Queens St Recipes - 12/13/26”, sets the week.</span></label>
  <div id="mprev"></div>
  <p class="act"><button class="btn" type="submit">Save menu</button> <a class="btn ghost" href="#/">Cancel</a></p>
  ${isNew?'':'<p class="act"><button class="lnk danger" type="button" id="mdel">Delete this menu</button></p>'}</form>`;
  const f=$('#mf');let touched=!isNew;
  f.date.addEventListener('change',()=>touched=true);
  const prev=()=>{
    const pm=parseMenu(f.text.value);
    if(isNew&&!touched&&pm.date)f.date.value=pm.date;
    $('#mprev').innerHTML=pm.sections.length?`<details open class="prevbox"><summary>How this will read</summary>${pm.sections.map(sc=>`<p><b>${esc(sc.name)}</b></p><ul>${sc.items.map(i=>{const r=i.url&&recipeFor(i.url);return `<li>${r?`${esc(r.title)} <small>in your cookbook</small>`:i.url?`${esc(i.text||slugTitle(i.url))} <small>link, not in your cookbook yet</small>`:esc(i.text)}</li>`}).join('')}</ul>`).join('')}</details>`:'';
  };
  f.text.addEventListener('input',prev);prev();
  f.onsubmit=async ev=>{
    ev.preventDefault();
    const pm=parseMenu(f.text.value),date=f.date.value;
    if(!date){toast('Pick the Sunday this menu starts.',true);f.date.focus();return}
    if(!pm.sections.length){toast('Add at least one section with something under it.',true);f.text.focus();return}
    const menu={date,sections:pm.sections};
    await run(f.querySelector('button[type=submit]'),'Saving…',async()=>{
      await saveJson(`menus/${date}.json`,cur=>{
        if(isNew&&cur)throw new Error('A menu for that week already exists. Open it from Past menus and edit it instead.');
        return menu;
      },`${isNew?'Plan':'Edit'} menu: ${date}`);
      localMenu(date,menu);location.hash='#/';
    });
  };
  if(!isNew)$('#mdel').onclick=async()=>{
    if(!confirm('Delete this menu?'))return;
    await run($('#mdel'),'Deleting…',async()=>{await deleteJson(`menus/${m.date}.json`,`Delete menu: ${m.date}`);localMenu(m.date,null);location.hash='#/'},'Menu deleted.');
  };
  scrollTo(0,0);
}

// ---- One-time import of "last made" dates from the weekly menu emails ----
const BACKFILL=[
 ['2025-11-02','persimmon-salad-with-pomegranate-and-walnuts',''],
 ['2025-11-02','kale-soup-with-potatoes-and-sausage',''],
 ['2025-11-02','chicken-tortilla-soup',''],
 ['2025-11-09','charred-cabbage-and-lentil-soup',''],
 ['2025-11-09','roasted-salmon-glazed-with-brown-sugar-and-mustard',''],
 ['2025-11-09','roasted-carrots',''],
 ['2026-10-25','charlie-bird-s-farro-salad','Soo good, very fancy and probably unhealthy. Would be good for company. Double the farro, halve the oil. Can probably use whatever nuts you have on hand; it doesn’t need to be pistachios.'],
 ['2026-11-01','sheet-pan-chicken-with-potatoes-arugula-and-garlic-yogurt',''],
 ['2026-11-15','roasted-chicken-with-caramelized-cabbage','Chicken recipe was amazing. Cabbage was burning so we took it out early.'],
 ['2026-11-15','fennel-apple-salad-with-walnuts','Did 2 fennel bulbs instead of 3 and it was enough.'],
 ['2026-11-22','curried-red-lentil-soup','This is Gab’s favorite of the lentil soups. Use half the bouillon recommended. Immersion blender was not needed.'],
 ['2026-11-22','persimmon-salad-with-pomegranate-and-walnuts',''],
 ['2026-11-29','creamy-white-beans-with-herb-oil',''],
 ['2026-11-29','labneh-dip-with-sizzled-scallions-and-chile',''],
 ['2026-12-06','whole-roasted-squash-with-tomato-ginger-chickpeas',''],
 ['2026-12-06','latkes',''],
 ['2026-12-13','chicken-and-white-bean-stew','']
];
function backfill(){
  document.title='Import dates · Recipes';
  const rows=BACKFILL.map(([date,id,note],i)=>{const r=R.find(x=>x.id===id);return{i,date,id,note,r,have:r&&(r.cooked||[]).some(c=>c.date===date)}}).filter(x=>x.r);
  app.innerHTML=`<a class="back" href="#/">← All recipes</a><h1>Import last-made dates</h1>
  <p class="meta">From your weekly menu emails. Untick anything that wasn’t actually made. Dates already in a recipe’s Cook Log are skipped.</p>
  <form id="bf">${rows.map(x=>`<label class="f"><span><input type="checkbox" name="b" value="${x.i}" ${x.have?'disabled':'checked'}> <b>${esc(dayLong(x.date))}</b> · ${esc(x.r.title)}${x.have?' <span class="mute">(already logged)</span>':''}${x.note?`<br><span class="help">${esc(x.note)}</span>`:''}</span></label>`).join('')}
  <p class="act"><button class="btn" type="submit">Add to Cook Logs</button></p></form>`;
  $('#bf').onsubmit=async ev=>{
    ev.preventDefault();const pick=[...ev.target.querySelectorAll('[name=b]:checked')].map(x=>BACKFILL[+x.value]);
    if(!pick.length){toast('Nothing ticked.',true);return}
    await run(ev.target.querySelector('button'),'Adding…',async()=>{
      for(const [date,id,note] of pick){
        const norm=s=>(s||'').toLowerCase().replace(/[^a-z]/g,'');
        const next=await saveRecipe(id,c=>{c.cooked=c.cooked||[];const dup=note&&norm(c.legacy_notes).includes(norm(note).slice(0,30)); // the same note was already saved undated
          if(!c.cooked.some(e=>e.date===date))c.cooked.push({date,note:dup?'':note,photos:[]});return foldNotes(c)},`Log cook: ${id} (${date})`);
        local(id,next);
      }
      location.hash='#/';
    },'Dates added.');
  };
  scrollTo(0,0);
}

function refText(r){return r.sections.map(s=>(s.heading&&s.heading!==r.title?'## '+s.heading+'\n':(s.heading?'## '+s.heading+'\n':''))+s.lines.join('\n')).join('\n\n')}
function refParse(txt){
  const out=[];let cur=null;
  for(const raw of txt.split('\n')){
    const l=raw.trim();
    if(!l){if(cur&&cur.lines.length&&cur.lines[cur.lines.length-1]!=='')cur.lines.push('');continue}
    if(headOf(l)!==null){cur={heading:headOf(l),lines:[]};out.push(cur);continue}
    if(!cur){cur={heading:'',lines:[]};out.push(cur)}
    cur.lines.push(l);
  }
  out.forEach(s=>{while(s.lines.length&&s.lines[s.lines.length-1]==='')s.lines.pop()});
  return out;
}
function refForm(r,sect){
  const isNew=!r,cx=isNew?sect==='cocktail':r.section==='cocktail',listH=cx?'#/creference':'#/reference',backH=isNew?listH:'#/r/'+encodeURIComponent(r.id);
  document.title=(isNew?'Add a page':'Edit '+r.title)+(cx?' · Cocktails':' · Recipes');
  app.innerHTML=`<a class="back" href="${backH}">← ${isNew?'Reference':esc(r.title)}</a><h1>${isNew?'Add a page':'Edit '+esc(r.title)}</h1>
  <form id="rf" novalidate><label class="f">Title<input name="title" value="${isNew?'':esc(r.title)}"${isNew?' placeholder="Cooking times, Wine notes, Gift ideas"':''}></label>
  <label class="f">Contents<textarea name="text" rows="${isNew?14:24}">${isNew?'':esc(refText(r))}</textarea><span class="help">One item per line. Start a line with > for no bullet on that line, or use the button below. Leave a blank line for space. Start a line with ## for a heading, like ## Essentials. Links turn clickable, and [Title](https://…) makes the title the link.</span>
  <button type="button" class="lnk" id="nobul">Bullet on/off for the selected lines</button></label>
  <label class="chk2"><input type="checkbox" name="bullets"${r&&r.bullets===false?'':' checked'}> Show bullet points <span class="help">Untick to show every line without a bullet.</span></label>
  <p class="act"><button class="btn" type="submit">${isNew?'Add page':'Save changes'}</button> <a class="btn ghost" href="${backH}">Cancel</a></p></form>
  ${isNew?'':'<p class="act"><button class="lnk danger" type="button" id="rdel">Delete this page</button></p>'}`;
  if(!isNew)$('#rdel').onclick=async()=>{
    if(!confirm(`Delete the “${r.title}” page? This can’t be undone.`))return;
    await run($('#rdel'),'Deleting…',async()=>{await deleteRecipe(r.id,`Delete page: ${r.title}`);pend(r.id,null);const i=REF.findIndex(x=>x.id===r.id);if(i>=0)REF.splice(i,1);location.hash=listH},'Page deleted.');
  };
  $('#nobul').onclick=()=>{
    const t=$('#rf').text,v=t.value;let a=t.selectionStart,b=t.selectionEnd;
    const s0=v.lastIndexOf('\n',a-1)+1;let e0=v.indexOf('\n',b);if(e0<0)e0=v.length;
    const lines=v.slice(s0,e0).split('\n'),body=lines.filter(l=>l.trim()&&headOf(l.trim())===null);
    if(!body.length)return;
    const off=body.every(l=>/^\s*>/.test(l));
    const out=lines.map(l=>!l.trim()||headOf(l.trim())!==null?l:off?l.replace(/^(\s*)>\s?/,'$1'):'> '+l.replace(/^\s+/,''));
    t.value=v.slice(0,s0)+out.join('\n')+v.slice(e0);t.focus();t.setSelectionRange(s0,s0+out.join('\n').length);
  };
  $('#rf').onsubmit=async ev=>{
    ev.preventDefault();const f=ev.target,title=f.title.value.trim(),sections=refParse(f.text.value),bul=f.bullets.checked;
    if(!title){toast('Add a title first.',true);return}
    let id=isNew?slug(title):r.id;
    if(isNew)for(let n=2;R.some(x=>x.id===id)||REF.some(x=>x.id===id);n++)id=slug(title)+'-'+n;
    await run(f.querySelector('button[type=submit]'),'Saving…',async()=>{
      const next=await saveRecipe(id,c=>{
        if(isNew){if(c)throw new Error('A page with this file name already exists. Change the title slightly.');return Object.assign({id,title,kind:'reference'},cx?{section:'cocktail'}:{},bul?{}:{bullets:false},{sections})}
        c.title=title;c.sections=sections;if(bul)delete c.bullets;else c.bullets=false;return c},`${isNew?'Add':'Edit'} page: ${title}`);
      pend(id,next);const i=REF.findIndex(x=>x.id===id);if(i>=0)REF[i]=next;else REF.push(next);
      location.hash='#/r/'+encodeURIComponent(id);
    },isNew?'Page added.':undefined);
  };
  scrollTo(0,0);
}

// ---- My bar: what you have on hand, saved once for the "What I have" filter ----
// The saved bar is read straight from GitHub when editing is on, so ticks never depend on the site having republished yet.
async function freshBar(){
  if(!enabled())return false;
  try{const f=await api('recipes/_bar.json');if(f){BAR=JSON.parse(unb64(f.content));pend('bar',BAR);return true}}catch(e){}
  return false;
}
function refreshBar(){freshBar().then(ok=>{if(ok&&/^#\/(cocktails|c\/)/.test(location.hash))route()})}
async function barPage(){
  const ed=enabled();
  await freshBar();
  document.title='Pantry & Bar · Cocktails';
  const uses={};COCKTAILS.forEach(c=>(c._need||[]).forEach(n=>{if(!ALWAYS.has(n))uses[n]=(uses[n]||0)+1}));
  const names=[...new Set([...Object.keys(uses),...BAR.have])].sort(),have=new Set(BAR.have);
  const groups=CXGROUPS.map(g=>[g,names.filter(n=>groupOf(n)===g)]).filter(([,l])=>l.length);
  app.innerHTML=`<a class="back" href="#/cocktails">← Cocktails</a><h1>Pantry &amp; Bar</h1>
  <p class="meta">Tick what you have. Spirits and liqueurs you set once. Syrups and juices change often, so come back and untick them as they run out. Ice, water, salt and sugar are always assumed. The small number is how many cocktails use it.${ed?'':' Editing isn’t set up in this browser, so this list is read-only.'}</p>
  <form id="bf2">${groups.map(([g,l])=>`<section class="barg" data-g="${esc(g)}"><h2>${esc(g)}<span><button type="button" class="lnk" data-all="1">All</button> <button type="button" class="lnk" data-all="0">None</button></span></h2>${l.map(n=>`<label class="baritem"><input type="checkbox" name="have" value="${esc(n)}"${have.has(n)?' checked':''}${ed?'':' disabled'}> ${esc(n)}<small>${uses[n]||0}</small></label>`).join('')}</section>`).join('')||'<p class="mute">No cocktails yet.</p>'}
  ${ed?'<p class="act"><button class="btn" type="submit">Save my bar</button> <a class="btn ghost" href="#/cocktails">Cancel</a></p>':''}</form>`;
  document.querySelectorAll('[data-all]').forEach(b=>b.onclick=()=>b.closest('section').querySelectorAll('input').forEach(x=>{if(!x.disabled)x.checked=b.dataset.all==='1'}));
  if(!ed)document.querySelectorAll('[data-all]').forEach(b=>b.hidden=true);
  $('#bf2').onsubmit=async ev=>{
    ev.preventDefault();
    const list=[...ev.target.querySelectorAll('[name=have]:checked')].map(x=>x.value).sort();
    await run(ev.target.querySelector('button[type=submit]'),'Saving…',async()=>{
      const next=await saveJson('recipes/_bar.json',()=>({id:'bar',kind:'bar',have:list}),'Update My bar');
      BAR=next;pend('bar',next);location.hash='#/cocktails';
    },'Pantry & Bar saved.');
  };
  scrollTo(0,0);
}

function handle(h){
  if(h==='#/bar'){barPage();return true}
  if(h==='#/cadd'){if(!enabled()){settings();return true}form(null,'cocktail');return true}
  const ce=h.match(/^#\/cedit\/(.+)/);
  if(ce){if(!enabled()){settings();return true}const c=COCKTAILS.find(x=>x.id===decodeURIComponent(ce[1]));c?form(c,'cocktail'):(location.hash='#/cocktails');return true}
  if(h==='#/settings'){settings();return true}
  if(h==='#/backfill'){if(!enabled()){settings();return true}backfill();return true}
  const mn=h.match(/^#\/menu\/(new|edit\/(.+))$/);
  if(mn){
    if(!enabled()){settings();return true}
    if(mn[1]==='new'){menuForm(null);return true}
    const m=MENUS.find(x=>x.date===decodeURIComponent(mn[2]));
    m?menuForm(m):(location.hash='#/');return true;
  }
  if(h==='#/refadd'||h==='#/crefadd'){if(!enabled()){settings();return true}refForm(null,h==='#/crefadd'?'cocktail':'');return true}
  const edit=h.match(/^#\/edit\/(.+)/);
  if(h==='#/add'||edit){
    if(!enabled()){settings();return true}
    if(h==='#/add'){form(null);return true}
    const eid=decodeURIComponent(edit[1]),rr=REF.find(x=>x.id===eid);
    if(rr){refForm(rr);return true}
    const r=R.find(x=>x.id===eid);
    r?form(r):(location.hash='#/');return true;
  }
  return false;
}
return{enabled,handle,overlay,homeBar,cHomeBar,refreshBar,footer,recipeTools,editLink,afterRecipe,parsePaste,photoTools};
})();
