const CT=require('/home/claude/chordtimer/core.js');const fs=require('fs');
const raw=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));const j=JSON.parse(raw[0].text);
const W=[];j.transcription.segments.forEach(s=>(s.words||[]).forEach(w=>W.push({w:w.word,t0:w.start,t1:w.end})));
fs.readFileSync('words2.txt','utf8').trim().split('\n').forEach(l=>{const [w,a,b]=l.split(' ');W.push({w,t0:+a,t1:+b});});
W.sort((a,b)=>a.t0-b.t0);
const ch=CT.parseChart(fs.readFileSync('chart.txt','utf8'));
const order=ch.lines.map((l,i)=>l.type==='lyric'?i:-1).filter(i=>i>=0);
const code=fs.readFileSync('code.txt','utf8').trim().split(/\s+/).slice(2);
const norm=w=>w.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9]+/g,'');
const num={'92':'ninetytwo'};
// chart words (keep hyphenated as one chart word but compare on its joined form)
const C=[];order.forEach((li,k)=>ch.lines[li].words.forEach((w,wi)=>C.push({li,k,wi,w:norm(w.w)})));
const T=W.map(x=>({...x,n:num[norm(x.w)]||norm(x.w)}));
function lev(a,b){if(a===b)return 0;const d=[...Array(b.length+1).keys()];for(let i=1;i<=a.length;i++){let p=d[0];d[0]=i;for(let j=1;j<=b.length;j++){const t=d[j];d[j]=Math.min(d[j]+1,d[j-1]+1,p+(a[i-1]===b[j-1]?0:1));p=t;}}return d[b.length];}
const sc=(a,b)=>{if(a===b)return 2;const d=lev(a,b),L=Math.max(a.length,b.length);return d<=Math.max(1,L*0.34)?1.2:-1;};
// line windows from Pepys to keep alignment honest
const LT={};order.forEach((li,k)=>{const m=/^([\d.]+)-([\d.]+)$/.exec(code[k]);if(m)LT[li]=[+m[1]-2,+m[2]+2];});
const n=C.length,m=T.length,G=-0.6;const S=[],P=[];for(let i=0;i<=n;i++){S.push(new Float64Array(m+1));P.push(new Uint8Array(m+1));}
for(let i=1;i<=n;i++){S[i][0]=i*G;P[i][0]=1;}for(let j=1;j<=m;j++){P[0][j]=2;}
const ok=(i,j)=>{const w=LT[C[i].li];return !w||(T[j].t0>=w[0]&&T[j].t0<=w[1]);};
for(let i=1;i<=n;i++)for(let j=1;j<=m;j++){const s=ok(i-1,j-1)?sc(C[i-1].w,T[j-1].n):-3;const d=S[i-1][j-1]+s,u=S[i-1][j]+G,l=S[i][j-1]+G;if(d>=u&&d>=l){S[i][j]=d;P[i][j]=0;}else if(u>=l){S[i][j]=u;P[i][j]=1;}else{S[i][j]=l;P[i][j]=2;}}
const match=new Array(n).fill(-1);{let i=n,j=m;while(i>0&&j>0){const p=P[i][j];if(p===0){if(ok(i-1,j-1)&&sc(C[i-1].w,T[j-1].n)>0)match[i-1]=j-1;i--;j--;}else if(p===1)i--;else j--;}}
{ // positional fill
  let lastI=-1;for(let i=0;i<=n;i++){if(i<n&&match[i]<0)continue;
    if(i-lastI>1){const a=lastI>=0?match[lastI]:-1,b=i<n?match[i]:m;const gapC=i-lastI-1,gapT=b-a-1;
      if(gapT===gapC&&gapC>0){for(let q=1;q<=gapC;q++){const ci=lastI+q,tj=a+q;if(ok(ci,tj))match[ci]=tj;}}}
    lastI=i;}
}
// per line: need most words matched; fill unmatched words by interpolation between matched neighbours (within the line)
const out=[];let good=0,partial=0;
order.forEach((li,k)=>{const idx=C.map((c,i)=>c.li===li?i:-1).filter(i=>i>=0);const hit=idx.filter(i=>match[i]>=0);
  if(!idx.length||hit.length<Math.max(2,Math.ceil(idx.length*0.5))){out.push('-');return;}
  const st=idx.map(i=>match[i]>=0?T[match[i]].t0:null),en=idx.map(i=>match[i]>=0?T[match[i]].t1:null);
  const known=st.map((v,q)=>v!=null?q:-1).filter(q=>q>=0);
  for(let q=0;q<st.length;q++){if(st[q]!=null)continue;let a=known.filter(x=>x<q).pop(),b=known.find(x=>x>q);
    if(a==null){st[q]=st[b]-(b-q)*0.3;en[q]=st[q]+0.25;}else if(b==null){st[q]=en[a]+(q-a-1)*0.3+0.05;en[q]=st[q]+0.3;}else{const span=st[b]-en[a],cnt=b-a-1,pos=q-a;st[q]=en[a]+span*(pos-1)/cnt;en[q]=en[a]+span*pos/cnt;}}
  for(let q=1;q<st.length;q++){if(st[q]<st[q-1]+0.02)st[q]=st[q-1]+0.02;if(en[q-1]>st[q])en[q-1]=st[q];}
  if(hit.length===idx.length)good++;else partial++;
  out.push(st.map((v,q)=>v.toFixed(2)+'-'+Math.max(v+0.05,en[q]).toFixed(2)).join(';'));});
const ctw='CTW1 n='+order.length+' '+out.join(' ');fs.writeFileSync('ctw.txt',ctw);
console.log('words in transcript',W.length,'| lines fully matched',good,'partly',partial,'none',out.filter(x=>x==='-').length);
console.log(out.map((x,k)=>(k+1)+':'+(x==='-'?'-':x.split(';').length)).join(' '));
