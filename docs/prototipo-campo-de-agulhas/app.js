{
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)],still=matchMedia('(prefers-reduced-motion:reduce)').matches,fmt=n=>Math.round(n).toLocaleString('en-US'),S=window.Scene;
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255),mix=(a,b,t)=>a+(b-a)*t,cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),ss=(a,b,x)=>{x=cl((x-a)/(b-a));return x*x*(3-2*x)};
const Y=hex('#ffc400'),K=hex('#111110'),INK=[...K,1],w=(v,o=1)=>[...hex(v),o];
//        tools        idle         prompts      skills       other        talk         added        gone
const onK=[w('#a3a198'),w('#ffc400'),w('#c4c2b9'),w('#ffc400'),w('#8f8d85'),w('#ffffff'),w('#d8d6ce'),w('#74726b')];
const HX=['90deg','45deg','-45deg','45deg','0deg','90deg'],css=(a,i)=>`rgb(${a[i].slice(0,3).map(v=>Math.round(v*255)).join()})`;
const ROW=[[5,'Conversation',7145,'Prompt, replies, calls and their output'],[4,'Other prompt sections',1025,'Static 563, base rules 197, custom 160, environment 71, role 34'],[3,'Skills',1541,'Measured, while none was declared'],[2,'Tool prompts',2470,'How to use each tool'],[1,'Idle tools',1175,'Five groups never called. Estimate'],[0,'Other tool definitions',4228,'Sent on every turn']];
const nn=(g,n)=>(g===1?'~':'')+fmt(n);
$('#tags').innerHTML=ROW.map(([g,a,n])=>`<li data-g="${g}"><b>${nn(g,n)}</b>${a}</li>`).join('');
$('#rows').innerHTML=ROW.map(([g,a,n,d])=>`<li data-g="${g}"><button><i></i><span>${a}<small>${d}</small></span><b>${nn(g,n)}</b><span>${(n/175.84).toFixed(1)}%</span></button></li>`).join('');
$$('.bits').forEach(b=>b.innerHTML=Array.from({length:8},(_,i)=>`<b style="--x:${i%4}"></b>`).join(''));

/* ---------- state ---------- */
let mode='land',dark=document.documentElement.dataset.theme==='dark',P=0,Pt=0,mouse=[innerWidth*.7,innerHeight*.45],mt=[...mouse],pull=0,pullT=.55,hover=-1,intro=still?1:0,over=0,time=0,touched=0,bgk=0;
const cuts=new Set,g=new Float32Array(32),go=new Float32Array(32);for(let i=0;i<8;i++)g[i*4+3]=1;
let T={a:'hero',b:'hero',mix:0,run:null},B2,TB,TA,TC;const small=()=>innerWidth<=900,ACT=['hero','bands','waste','after','magnet'],TOOL={diagnose:'tbands',fix:'tbands',compare:'tafter',jsonl:'tcols'};
const LA=ROW.map(r=>[r[0],r[2]]),LB=[[5,5811],[4,1055],[3,826],[2,456],[0,5403]];
// which first-run token becomes which second-run token; the rest is what was left behind
const toB=S&&(()=>{const pool=S.G.map((n,q)=>Array.from({length:q<6?n:0},(_,k)=>S.START[q]+k)),r=[];let off=0;const miss=[];for(const[q,n]of LB){const p=pool[q].splice(0,n);p.forEach((i,k)=>r.push([i,off+k]));if(p.length<n)miss.push([off+p.length,n-p.length]);off+=n}const left=[...pool[5],...pool[2],...pool[0],...pool[1],...pool[3],...pool[4]];for(const[o,n]of miss)left.splice(0,n).forEach((i,k)=>r.push([i,o+k]));const m=new Int32Array(S.ALL).fill(-1);r.forEach(([i,k])=>m[i]=k);left.forEach((i,k)=>m[i]=13551+k);return m})();
// the letters themselves keep the needles away, not a box around them
const mask=(sel,act)=>{const top=act.querySelector('.pin').getBoundingClientRect().top,k=.5,c=document.createElement('canvas'),x=c.getContext('2d',{willReadFrequently:true});c.width=S.W*k;c.height=innerHeight*k;x.scale(k,k);x.lineJoin='round';
  for(const e of act.querySelectorAll(sel)){const s=getComputedStyle(e),big=e.matches('h1,h2');if(!e.matches('h1,h2,p')){const r=e.getBoundingClientRect();x.lineWidth=20;x.beginPath();x.roundRect(r.left,r.top-top-3,r.width,r.height+8,8);x.fill();x.stroke();continue}
    const w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode())for(const q of n.data.matchAll(/\S+/g)){const r=document.createRange();r.setStart(n,q.index);r.setEnd(n,q.index+q[0].length);const b=r.getBoundingClientRect();if(!b.width)continue;
      if(big){x.font=`${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;try{x.fontStretch='expanded'}catch{}x.textBaseline='alphabetic';const m=x.measureText(q[0]),fs=parseFloat(s.fontSize),y=b.top-top+b.height/2+(m.fontBoundingBoxAscent-m.fontBoundingBoxDescent)/2;x.save();x.translate(b.left,y);x.scale(b.width/m.width,1);x.lineWidth=Math.max(16,fs*.29);x.strokeText(q[0],0,0);x.fillText(q[0],0,0);x.restore()}else{x.lineWidth=16;x.beginPath();x.rect(b.left-3,b.top-top+3,b.width+6,b.height-6);x.fill();x.stroke()}}}
  const d=x.getImageData(0,0,c.width,c.height).data;return(X,Y)=>{const u=Math.floor(X*k),v=Math.floor(Y*k);return u>=0&&v>=0&&u<c.width&&v<c.height&&d[(v*c.width+u)*4+3]>90}};
function build(){ // every formation is laid out from the real page, so it always fits
  S.size();const W=S.W,H=innerHeight,m=small(),head=$$('header>button').map(b=>b.getBoundingClientRect()).filter(r=>r.width).map(r=>[r.left-14,r.top-2,r.right+14,r.bottom+2]);
  const A=$$('[data-act]'),field=(name,n,holes,pick,focus,k,mk)=>{const[c,p]=S.cells(n,[...head,...holes],mk);const skip=Math.max(0,Math.floor((c.length-n)/2));S.put(name,i=>pick(i,j=>c[Math.min(c.length-1,j+skip)]),{len:p*k,wd:Math.max(1,p*.2),free:1,focus,p})};
  if(mode==='land'){
    const slot=new Uint32Array(S.N);S.mixed.forEach((v,k)=>slot[v]=k);
    field('hero',S.N,[],(i,c)=>i<S.N&&[...c(slot[i]),0,S.grp[i],1],m?[W*.62,H*.5,1,0]:[W*.7,H*.47,1,0],1.5,mask('h1,.side p,.key',A[0]));
    const box=m?[18,H*.27,W-36,H*.42]:[W*.4,92,W*.38,H-150];B2=S.bands(...box,LA,m?7:14);S.put('bands',i=>i<S.N&&bandAt(B2,i),{len:B2.p*1.25,wd:Math.max(.9,B2.p*.42),free:0,focus:[W/2,H/2,0,0]});
    // what stays closes up on the right; the waste takes over the rest of the screen
    const keep=LA.filter(l=>l[0]!==1&&l[0]!==3),bx=m?[W*.56,H*.40,W*.44-18,H*.34]:[W*.66,H*.2,W*.34-52,H*.62],K2=S.bands(...bx,keep,5),hole=[bx[0]-18,bx[1]-18,K2.right+18,K2.bottom+18];let w0=0;const ks=start(keep),wi=new Int32Array(S.ALL).fill(-1);for(let k=0;k<S.N;k++){const v=S.mixed[k];if(S.grp[v]===1||S.grp[v]===3)wi[v]=w0++}
    field('waste',2716,[hole],(i,c)=>{if(i>=S.N)return;if(wi[i]>=0)return[...c(wi[i]),0,S.grp[i],1];const q=K2.out[ks[S.grp[i]]+i-S.START[S.grp[i]]];return[q[0],q[1],q[2],q[3],K2.p*1.25/40]},[m?W*.5:W*.3,H*.55,1,0],1.25,mask('h2,p',A[2]));S.F.waste.wd=S.F.waste.p*.17;
    after('after',m?[18,H*.25,W-36,H*.36]:[W*.56,92,W*.44-52,H-150]);
    const dr=$('#drop').getBoundingClientRect(),pt=A[4].querySelector('.pin').getBoundingClientRect().top;field('magnet',S.N,[[dr.left,dr.top-pt,dr.right,dr.bottom-pt]],(i,c)=>i<S.N&&[...c(slot[i]),0,S.grp[i],1],[dr.left+dr.width/2,dr.top-pt+dr.height/2,.0,1],1.45);
  }else{const fw=m?W:W*.46,x=m?18:52,y=m?112:96,bw=m?W-36:fw-52-96,bh=m?H*.44-126:H-150;TB=S.bands(x,y,bw,bh,LA,m?5:14);S.put('tbands',i=>i<S.N?bandAt(TB,i):(k=>[TB.x+(k%Math.floor((TB.right-TB.x)/TB.p+.01)+.5)*TB.p,(Math.floor(k/Math.floor((TB.right-TB.x)/TB.p+.01))+.5)*TB.p,S.HATCH[6],6,1])(i-S.N),{len:TB.p*1.25,wd:Math.max(.9,TB.p*.42),free:0,focus:[0,0,0,0]});
    after('tafter',[x,y,m?bw:fw-104,bh]);const cw=(m?bw:fw-104)/21,cols=5,p=Math.min(cw/6.4,(bh-22)/168);TC={x,cw,bottom:y+168*p};S.put('tcols',i=>{if(i>=S.N)return;const c=Math.min(20,Math.floor(i/837)),j=i-c*837,hit=[1,4,7,10,13,16,19].includes(c+1);return[x+c*cw+(j%cols+.5)*p,y+(Math.floor(j/cols)+.5)*p,hit?Math.PI/4:Math.PI/2,hit?3:0,1]},{len:p*1.25,wd:Math.max(.9,p*.42),free:0,focus:[0,0,0,0]})}
}
const start=l=>{const s={};let k=0;for(const[q,n]of l){s[q]=k;k+=n}return s},SA=start(LA),bandAt=(b,i)=>[...b.out[SA[S.grp[i]]+i-S.START[S.grp[i]]],1];
function after(name,[x,y,w,h]){const b=S.bands(x,y,w,h,[[7,4033],...LB],small()?5:12);const off=4033;S.put(name,i=>{if(i>=S.N)return;const k=toB[i],q=b.out[k<13551?off+k:k-13551];return[q[0],q[1],q[2],k<13551?q[3]:7,k<13551?1:.22]},{len:b.p*1.25,wd:Math.max(.9,b.p*.42),free:0,focus:[0,0,0,0]})}
function aim(){for(let i=0;i<8;i++){go[i*4]=go[i*4+1]=go[i*4+2]=0;go[i*4+3]=1}
  if(mode==='diagnose'&&hover>=0)for(let i=0;i<6;i++){if(i===hover){go[i*4]=small()?0:18;go[i*4+2]=Math.PI/2-S.HATCH[i];go[i*4+3]=1.25}else go[i*4+3]=.42}
  if(mode==='fix'){const a=cuts.has('idle'),b=cuts.has('skills'),n=cuts.has('mcp'),gap=TB.gap,ha=TB.pos[1].h+gap,hb=TB.pos[3].h+gap,rows=Math.ceil(780/Math.floor((TB.right-TB.x)/TB.p+.01)),hn=rows*TB.p+gap;let d2=a?ha:0,d4=d2+(b?hb:0),d5=d4-(n?hn:0);go[2*4+1]=d2;go[3*4+1]=d2;go[4*4+1]=d4;go[5*4+1]=d5;
    go[6*4+1]=TB.pos[4].y+d4-hn;go[6*4+3]=n?1:0;for(const[q,c]of[[1,a],[3,b]])if(c){go[q*4]=-S.W*(small()?1.2:.6);go[q*4+2]=2.4;go[q*4+3]=1}}
  if(mode!=='fix')go[6*4+3]=0}
function morph(to){const cur=T.mix>.5?T.b:T.a;T={a:cur in S.F?cur:to,b:to,mix:still?1:0,run:still||cur===to?null:performance.now()};if(cur===to)T.mix=1}
let last=0,raf=0,idle=0;
function frame(now){raf=0;const dt=Math.min(.05,(now-last)/1000||.016);last=now;time+=still?0:dt;const e=q=>still?1:1-Math.exp(-dt*q);if(intro<1)intro=Math.min(1,intro+dt/1.9);
  P+=(Pt-P)*e(7);if(Math.abs(Pt-P)<.0004)P=Pt;
  if(mode==='land'){const i=Math.min(3,Math.floor(P));T.a=ACT[i];T.b=ACT[i+1];T.mix=P-i}else if(T.run!=null){T.mix=cl((now-T.run)/1000);if(T.mix>=1)T.run=null}
  if(!touched&&!still&&S)mt=[S.W*(.66+.17*Math.sin(time*.5)),innerHeight*(.48+.24*Math.sin(time*.73))];
  mouse=mouse.map((v,i)=>v+(mt[i]-v)*e(9));pull+=((mode==='land'?touched?1:.6:touched?.9:0)*pullT-pull)*e(6);
  const k=mode!=='land'?1:P<2.5?ss(.3,.5,P):P<3.5?1-ss(2.35,2.55,P):ss(3.35,3.55,P);bgk+=(k-bgk)*e(12);let mv=Math.hypot(mt[0]-mouse[0],mt[1]-mouse[1])*.01;
  if(S){aim();for(let i=0;i<32;i++){const d=(go[i]-g[i])*e(i%4===3?8:5.2);g[i]+=d;mv+=Math.abs(d)}
   const col=onK.flatMap(c=>c.map((v,j)=>mix(INK[j],v,bgk)));const it=1-(1-intro)**3;S.draw({...T,dy:mode==='land'&&P>=3.99?Math.min(0,acts[4].querySelector('.pin').getBoundingClientRect().top):0,time:time*(1+over*2.5),mouse,pull,intro:it,g,col});wires()}
  const bg=Y.map((v,i)=>mix(v,K[i],bgk)),dk=bgk>.5;document.documentElement.style.background=`rgb(${bg.map(v=>Math.round(v*255)).join()})`;document.body.classList.toggle('dk',dk);document.body.classList.toggle('past',mode==='land'&&acts[4].querySelector('.pin').getBoundingClientRect().top<-8);document.documentElement.style.setProperty('--fg',dk?'#f3f2ee':'#111110');
  idle=mode!=='land'&&T.run==null&&mv<.003&&Math.abs(k-bgk)<.002?idle+1:0;if(!still&&idle<8&&!document.hidden)kick()}
const kick=()=>{raf||=requestAnimationFrame(frame)},wake=()=>{idle=0;if(!raf)last=performance.now()-16;kick()};
/* leader lines from each band to its number */
const wsvg=$('#wires'),NS='http://www.w3.org/2000/svg';for(let i=0;i<6;i++)wsvg.append(document.createElementNS(NS,'path'));const nums=[1,4,7,10,13,16,19].map(v=>{const t=document.createElementNS(NS,'text');t.textContent=v;wsvg.append(t);return t});
function wires(){const land=mode==='land',box=land?$('#tags'):mode==='diagnose'?$('#rows'):null,b=land?B2:TB,on=land?ss(.86,1,P)*(1-ss(1.05,1.2,P)):mode==='diagnose'&&T.run==null?1:0;
  wsvg.querySelectorAll('path').forEach((p,q)=>{const el=box&&b&&on>.02&&!small()&&box.querySelector(`[data-g="${q}"]`);if(!el){p.style.opacity=0;return}const r=el.getBoundingClientRect(),x=b.right+8+g[q*4],y=b.pos[q].mid,ex=r.left-14,ey=r.top+(land?17:r.height/2);p.setAttribute('d',`M${x} ${y}h10L${ex-22} ${ey}H${ex}`);p.style.opacity=ey>80&&ey<innerHeight-10?on:0;p.style.stroke=hover===q&&!land?(dark?'#ffc400':'#8b8981'):q===1||q===3?'#ffc400':'#8b8981'});
  nums.forEach((t,i)=>{const s=mode==='jsonl'&&T.run==null;t.style.opacity=s?1:0;if(s){t.setAttribute('x',TC.x+(i*3)*TC.cw+TC.cw*.4);t.setAttribute('y',TC.bottom+20)}})}

/* ---------- scroll drives the journey ---------- */
const acts=$$('[data-act]');
function scroll(){if(mode!=='land')return wake();const h=innerHeight;let p=0;acts.forEach((a,i)=>{if(i)p+=cl(1-a.getBoundingClientRect().top/h)});Pt=p;if(still)P=p;wake()}
addEventListener('scroll',scroll,{passive:true});function resize(){if(S)build();scroll()}
let rt,rw=innerWidth;addEventListener('resize',()=>{clearTimeout(rt);rt=setTimeout(()=>{if(small()&&innerWidth===rw)return;rw=innerWidth;resize()},90)});
const point=e=>{mt=[e.clientX,e.clientY];touched=1;wake()};addEventListener('pointermove',point,{passive:true});addEventListener('pointerdown',point,{passive:true});document.addEventListener('pointerleave',()=>{touched=0;wake()});document.addEventListener('visibilitychange',wake);

/* ---------- screens ---------- */
const shots={diagnose:'diagnose',fix:'fix',compare:'compare',jsonl:'diagnose',land:'load'};
function show(s){const was=mode;mode=s;const tool=s!=='land';document.body.className=(tool?'tool':'landing')+(document.body.classList.contains('dk')?' dk':'');$('#land').hidden=tool;$('#tool').hidden=!tool;$$('#tool section').forEach(e=>e.hidden=e.id!=='s-'+s);hover=-1;
  $$('nav button').forEach(b=>{const on=b.dataset.go===s||s==='jsonl'&&b.dataset.go==='diagnose';on?b.setAttribute('aria-current','step'):b.removeAttribute('aria-current');b.disabled=s==='jsonl'&&b.dataset.go!=='diagnose'});
  scrollTo(0,0);if(tool){intro=1;const was=T;if(S){S.size();build();T=was;morph(TOOL[s])}$('#main').focus({preventScroll:true})}else{P=Pt=0;resize()}$('#before img').src=`antes-${shots[s]}.jpg`;$('#before img').alt=`Current Hindsight, ${shots[s]} screen`;paint();wake()}
const paint=()=>{$$('.rows li').forEach(l=>{l.style.setProperty('--c',css(onK,l.dataset.g));l.style.setProperty('--h',HX[l.dataset.g])});$('#theme').textContent=dark?'Light theme':'Dark theme'};
const glide=el=>el.scrollIntoView({behavior:still?'auto':'smooth'});
document.addEventListener('click',e=>{const t=e.target.closest('[data-go],[data-open],[data-home],[data-scroll]');if(!t||t.disabled)return;if('open'in t.dataset)show('diagnose');else if('home'in t.dataset){show('land');$('#load').scrollIntoView();}else if(t.dataset.scroll)glide($('#'+t.dataset.scroll));else show(t.dataset.go)});
$('#home').addEventListener('click',()=>mode==='land'?scrollTo({top:0,behavior:still?'auto':'smooth'}):show('land'));
$('#theme').addEventListener('click',()=>{dark=!dark;document.documentElement.dataset.theme=dark?'dark':'light';paint();wake()});
$$('.rows li').forEach(l=>{const on=v=>()=>{hover=v?+l.dataset.g:-1;l.classList.toggle('on',v);wake()};l.addEventListener('pointerenter',on(true));l.addEventListener('pointerleave',on(false));l.addEventListener('focusin',on(true));l.addEventListener('focusout',on(false))});
const D=(L,n)=>L.map(([a,t,p])=>`<details name="${n}"><summary>${a}<span>${t}</span></summary><p>${p}</p></details>`).join('');
$('#finds').innerHTML=D([['Tools loaded and never called','~1,175, estimate','18 of 23 tools stayed idle. Five whole groups can be switched off in a custom mode: skill, subtask, subagent, mode and workflow. High confidence.'],['Skills loaded without being declared','1,541, measured','Skill context was measured while the list of loaded Skills was empty. Up to this amount can come back. High confidence.'],['Docker run through the shell','Not sized','Two shell commands called docker. A Docker MCP server could replace them, and adds about 780 tokens per turn. Medium confidence, matched against a catalogue.'],['No project rules','Not sized','Nothing told the agent how to build or test this repository. High confidence, read from the export.']],'f');
$('#jfinds').innerHTML=D([['The same file was read twice','Lines 1 and 7','Nothing had edited it in between. Medium confidence.'],['Another file, read twice','Lines 4 and 10','Same pattern, one step later. Medium confidence.'],['An edit was retried unchanged','Lines 13 and 16','The first attempt failed and the second sent the same arguments. Medium confidence.'],['The cache may have been lost','Lines 16 and 19','Cache reads fell from 20 to 0 tokens on the same model. Medium confidence.']],'j');
const press=()=>{const v=+$('#win').value.replace(/\D/g,'');$('#press').textContent=v>0?`${(1758400/v).toFixed(1)}% full`:'size needed'};$('#win').addEventListener('input',press);press();
const X=[{id:'skills',d:-1541,t:'Turn off unused Skills',s:'Upper bound, measured',f:'Settings, Skills',p:'Four steps in IBM Bob.',c:'1. Open IBM Bob → Settings → Skills.\n2. Turn off "Allow Bob to use this skill" for any Skill not needed in this workflow.\n3. If you use a project custom mode, omit "- skill" from groups.\n4. Start a new conversation and check that breakdown.skills fell in the next export.'},
{id:'idle',d:-1175,t:'Load only the tool groups in use',s:'Estimate for five groups',f:'.bob/custom_modes.yaml',p:'A mode with the groups this workflow needs.',c:'customModes:\n  - slug: hindsight-optimized\n    name: Hindsight Optimized\n    description: Focused Bob mode enabling only the tool groups needed for this workflow.\n    groups:\n      - read\n      - edit\n      - execute\n      - todo\n      - mcp'},
{id:'mcp',d:780,t:'Add the Docker MCP server',s:'Adds weight on every turn. Estimate',f:'.bob/mcp.json',p:'Worth it only if repeated docker calls justify the fixed cost.',c:'Merge the generated mcpServers entry for mcp-server-docker into .bob/mcp.json, then start a new conversation and check breakdown.mcpToolDefinitions.\n\nhttps://github.com/ckreiling/mcp-server-docker'},
{id:'rules',d:0,t:'Give the repo an AGENTS.md',s:'Its size depends on what you write',f:'AGENTS.md',p:'A draft from three findings. Fill in the commands.',c:'## Commands\n\n- Test: <!-- fill in: test command -->\n- Build: <!-- fill in: build command -->\n- Run the commands above as written; do not explore the repository to rediscover them.\n\n## Environment\n\n- This repo uses `docker` from the shell (2 shell commands observed). Group related commands into a single call.'}];
$('#fixlist').innerHTML=X.map(x=>`<label><input type="checkbox" value="${x.id}"><b>${x.t}</b><em>${x.d?(x.d<0?'−':'+')+fmt(Math.abs(x.d)):''}</em><small>${x.s}</small></label>`).join('');
const sheet=x=>{$('#sheett').textContent=x.f;$('#sheetp').textContent=x.p;$('#sheetc').textContent=x.c;$('#copy').textContent='Copy'};
let shown=17584,ct=0;function total(){const to=17584+X.reduce((a,x)=>a+(cuts.has(x.id)?x.d:0),0),from=shown,t0=performance.now();cancelAnimationFrame(ct);const go=t=>{const p=still?1:cl((t-t0)/600);shown=mix(from,to,1-(1-p)**3);$('#fixn').textContent=(cuts.size&&to!==17584?'About ':'')+fmt(shown)+' tokens';if(p<1)ct=requestAnimationFrame(go)};go(t0);if(!still)ct=requestAnimationFrame(go);
 $('#fixs').textContent=cuts.size?'An estimate. Only a second run confirms it. Copy the files below to apply.':'Switch a fix on and its needles leave the band.'}
$('#fixlist').addEventListener('change',e=>{e.target.checked?cuts.add(e.target.value):cuts.delete(e.target.value);sheet(X.find(x=>x.id===e.target.value));total();wake()});sheet(X[0]);total();
$('#copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText($('#sheetc').textContent);$('#copy').textContent='Copied'}catch{$('#copy').textContent='Select the text'}});
$('#cmp').innerHTML='<thead><tr><th>Measure</th><td>First</td><td>Second</td><td>Change</td></tr></thead><tbody>'+[['Fixed overhead','10,439','7,740','−2,699'],['Conversation','7,145','5,811','−1,334'],['Undeclared Skills','1,541','826','−715'],['Tools available','23','17','−6'],['API cost','$0.337','$0.271','−19.7%'],['Assistant turns','5','6','+1',1],['Shell commands','3','4','+1',1],['Duration','9m 26s','22m 18s','+12m 52s',1],['Project rules','0','121','+121',1]].map(([a,b,c,d,u])=>`<tr class="${u?'up':''}"><th>${a}</th><td>${b}</td><td>${c}</td><td>${d}</td></tr>`).join('')+'</tbody>';
$('#showerr').addEventListener('click',()=>{$('#errs').hidden=!$('#errs').hidden});
const dz=document;dz.addEventListener('dragover',e=>{e.preventDefault();over=1;wake()});dz.addEventListener('dragleave',()=>{over=0});dz.addEventListener('drop',e=>{e.preventDefault();over=0;show('diagnose')});
$('#ba').addEventListener('click',()=>{const b=$('#before'),s=b.hidden;b.hidden=!s;$('#ba').textContent=s?'New version':'Current site';$('#ba').setAttribute('aria-pressed',s)});
$('#replay').addEventListener('click',()=>{if(!$('#before').hidden)$('#ba').click();show('land');intro=still?1:0;wake()});
$('#before img').src='antes-load.jpg';$('#before img').alt='Current Hindsight, load screen';paint();resize();P=Pt;document.fonts?.ready.then(resize);wake();
window.__t=()=>({mode,P,intro,quality:1});
}
