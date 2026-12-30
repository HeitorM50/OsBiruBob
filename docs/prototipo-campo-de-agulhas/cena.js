// One needle per token, flat, in WebGL2 with no library. Positions are CSS pixels; the GPU turns and moves them.
window.Scene=(()=>{
const N=17584,ALL=N+780,G=[4228,1175,2470,1541,1025,7145,780],START=[];{let s=0;for(const g of G){START.push(s);s+=g}}
const rnd=(a=>()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296})(11);
const grp=new Uint8Array(ALL);G.forEach((n,g)=>grp.fill(g,START[g],START[g]+n));
const mixed=Uint32Array.from({length:N},(_,i)=>i);for(let i=N-1;i;i--){const j=Math.floor(rnd()*(i+1));[mixed[i],mixed[j]]=[mixed[j],mixed[i]]}
const cv=document.getElementById('scene'),gl=cv.getContext('webgl2',{antialias:false,alpha:true,premultipliedAlpha:true});
if(!gl){document.documentElement.classList.add('no3d');return null}
const VS=`#version 300 es
precision highp float;layout(location=0)in vec4 a;layout(location=1)in vec4 b;layout(location=2)in vec4 s;
uniform vec2 uR,uM;uniform vec4 uA,uB,uFa,uFb;uniform vec4 uG[8],uC[8];uniform float uDy,uMix,uT,uPx,uPull,uIn;out vec2 q;flat out vec2 z;flat out vec4 c;
vec2 dbl(float x){return vec2(cos(2.*x),sin(2.*x));}
void flow(vec2 p,vec4 F,out float an,out float ln){vec2 d=p-F.xy;float r=length(d);an=atan(d.y,d.x)+F.z*(1.12+.42*sin(r*.0085-uT*.55))+F.z*.28*sin(p.x*.006+uT*.3)*sin(p.y*.007-uT*.24);
 float w=.5+.5*sin(r*.021+uT*(F.w>.5?2.4:.9)+F.z*atan(d.y,d.x)*2.);ln=.30+.95*w*w;}
void main(){float t=clamp(uMix*1.55-s.x*.55,0.,1.);t=t*t*(3.-2.*t);int ga=int(a.w),gb=int(b.w);vec4 g=mix(uG[ga],uG[gb],t);
 vec2 p=mix(a.xy,b.xy,t),d=b.xy-a.xy;p+=vec2(-d.y,d.x)*sin(3.14159*t)*(s.y-.35)*.34;p+=g.xy;
 float aa,la,ab,lb;flow(p,uFa,aa,la);flow(p,uFb,ab,lb);
 vec2 da=mix(dbl(a.z),dbl(aa),uA.z),db=mix(dbl(b.z),dbl(ab),uB.z),dd=mix(da,db,t);
 float len=mix(uA.x*mix(1.,la,uA.z),uB.x*mix(1.,lb,uB.z),t)*mix(fract(a.w),fract(b.w),t)*2.,wd=mix(uA.y,uB.y,t);
 if(ga==1||ga==3)wd*=mix(1.55,1.,mix(uA.z,uB.z,t));vec2 m=p-uM+vec2(0.,uDy);float R=mix(mix(90.,190.,uA.z),mix(90.,190.,uB.z),t),f=exp(-dot(m,m)/(R*R))*uPull;dd=mix(dd,dbl(atan(m.y,m.x)),f*.95);
 float an=.5*atan(dd.y,dd.x)+g.z+(1.-uIn)*(s.z*26.+8.)+sin(3.14159*t)*(s.z-.5)*5.;len*=(1.+f*.75)*g.w*mix(.25,1.,uIn);wd*=1.+f*.35;
 c=mix(uC[ga],uC[gb],t);z=vec2(max(len,wd),wd)*.5;vec2 e=z+1./uPx;vec2 k=vec2((gl_VertexID&1)*2-1,(gl_VertexID&2)-1);q=k*e;
 float C=cos(an),S=sin(an);p+=vec2(C*q.x-S*q.y,S*q.x+C*q.y);if(g.w<.01||len<.01)p=vec2(-99.);p.y+=uDy;gl_Position=vec4(p/uR*2.-1.,0,1);gl_Position.y*=-1.;}`;
const FS=`#version 300 es
precision highp float;in vec2 q;flat in vec2 z;flat in vec4 c;uniform float uPx;out vec4 o;void main(){vec2 d=abs(q)-z;float a=clamp(.5-max(d.x,d.y)*uPx,0.,1.)*c.a;o=vec4(c.rgb*a,a);}`;
const P=gl.createProgram();for(const[t,s]of[[gl.VERTEX_SHADER,VS],[gl.FRAGMENT_SHADER,FS]]){const h=gl.createShader(t);gl.shaderSource(h,s);gl.compileShader(h);if(!gl.getShaderParameter(h,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(h));gl.attachShader(P,h)}gl.linkProgram(P);gl.useProgram(P);
const U={},u=n=>U[n]??=gl.getUniformLocation(P,n),vao=gl.createVertexArray();gl.bindVertexArray(vao);const F={},buf={};
const sb=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,sb);gl.bufferData(gl.ARRAY_BUFFER,Float32Array.from({length:ALL*4},rnd),gl.STATIC_DRAW);
for(const l of[0,1,2]){gl.enableVertexAttribArray(l);gl.vertexAttribDivisor(l,1)}gl.vertexAttribPointer(2,4,gl.FLOAT,false,0,0);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
let W=1,H=1,D=1;
const put=(name,f,meta)=>{const o=new Float32Array(ALL*4);for(let i=0;i<ALL;i++){const r=f(i)||[-99,-99,0,0,0];o[i*4]=r[0];o[i*4+1]=r[1];o[i*4+2]=r[2];o[i*4+3]=r[3]+Math.min(.98,r[4])*.5}buf[name]??=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buf[name]);gl.bufferData(gl.ARRAY_BUFFER,o,gl.STATIC_DRAW);F[name]=meta};
// fill the screen with n cells, leaving the text clear
const cells=(n,holes,mask)=>{let lo=2,hi=80,best;const make=p=>{const c=[],cx=Math.ceil(W/p),cy=Math.ceil(H/p),ox=(W-(cx-1)*p)/2,oy=(H-(cy-1)*p)/2;for(let y=0;y<cy;y++)for(let x=0;x<cx;x++){const X=ox+x*p,Y=oy+y*p;let ok=1;for(const h of holes)if(X>h[0]&&X<h[2]&&Y>h[1]&&Y<h[3]){ok=0;break}if(ok&&!(mask&&mask(X,Y)))c.push([X,Y])}return c};for(let i=0;i<16;i++){const m=(lo+hi)/2,c=make(m);if(c.length>=n){best=[c,m];lo=m}else hi=m}return best||[make(lo),lo]};
const HATCH=[Math.PI/2,Math.PI/4,-Math.PI/4,Math.PI/4,0,Math.PI/2,-Math.PI/4,0];
// stacked bands, top to bottom, all at one scale
const bands=(x,y,w,h,list,gap)=>{const n=list.reduce((s,l)=>s+l[1],0),p=Math.sqrt(w*(h-gap*(list.length-1))/n),cols=Math.max(1,Math.floor(w/p)),out=[],pos={};let top=y;for(const[g,c]of list){const rows=Math.ceil(c/cols);pos[g]={y:top,h:rows*p,mid:top+rows*p/2};for(let i=0;i<c;i++)out.push([x+(i%cols+.5)*p,top+(Math.floor(i/cols)+.5)*p,HATCH[g],g]);top+=rows*p+gap}return{out,pos,p,x,right:x+cols*p,bottom:top-gap,gap}};
return{F,G,START,N,ALL,grp,mixed,put,cells,bands,HATCH,get W(){return W},get H(){return H},
size(){W=innerWidth;H=cv.clientHeight||innerHeight;D=Math.min(devicePixelRatio||1,2);cv.width=Math.round(W*D);cv.height=Math.round(H*D)},
draw(s){const A=F[s.a],B=F[s.b];gl.viewport(0,0,cv.width,cv.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);gl.bindBuffer(gl.ARRAY_BUFFER,buf[s.a]);gl.vertexAttribPointer(0,4,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,buf[s.b]);gl.vertexAttribPointer(1,4,gl.FLOAT,false,0,0);
 gl.uniform2f(u('uR'),W,H);gl.uniform2f(u('uM'),...s.mouse);gl.uniform4f(u('uA'),A.len,A.wd,A.free,0);gl.uniform4f(u('uB'),B.len,B.wd,B.free,0);gl.uniform4f(u('uFa'),...A.focus);gl.uniform4f(u('uFb'),...B.focus);gl.uniform4fv(u('uG'),s.g);gl.uniform4fv(u('uC'),s.col);gl.uniform1f(u('uMix'),s.mix);gl.uniform1f(u('uDy'),s.dy);gl.uniform1f(u('uT'),s.time);gl.uniform1f(u('uPx'),D);gl.uniform1f(u('uPull'),s.pull);gl.uniform1f(u('uIn'),s.intro);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,ALL)}}})();
