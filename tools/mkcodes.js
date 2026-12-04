const CT=require('/home/claude/chordtimer/core.js');const fs=require('fs');
const mm=JSON.parse(fs.readFileSync('mm.json'));
const ch=CT.parseChart(fs.readFileSync('chart.txt','utf8'));
const seq=ch.seq;
const code=fs.readFileSync('code.txt','utf8').trim().split(/\s+/).slice(2);
const order=ch.lines.map((l,i)=>l.type==='lyric'?i:-1).filter(i=>i>=0);
const LT={};order.forEach((li,k)=>{const m=/^([\d.]+)-([\d.]+)$/.exec(code[k]);if(m)LT[li]=[+m[1],+m[2]];});
const win=seq.map(c=>{if(LT[c.li])return [LT[c.li][0]-1.5,LT[c.li][1]+1.0];
  let lo=-1,hi=1e9;for(let li=c.li-1;li>=0;li--)if(LT[li]){lo=LT[li][1]-0.5;break;}for(let li=c.li+1;li<ch.lines.length;li++)if(LT[li]){hi=LT[li][0]+0.5;break;}return [lo,hi];});
const M=mm.chords.filter(c=>c[2]!=='N').map(([t0,t1,s])=>{const [r,q]=s.split(':');const sym=r+(q==='min'?'m':'');return {t0,t1,sym,c:CT.parseChord(sym)};});
const tri=(c)=>{const m=c.w.map((v,i)=>v>=0.79?i:-1).filter(i=>i>=0);return new Set(m);};
const isMin=(s)=>/^[A-G][#b]?(m(?!aj)|min|-)/.test(s);
const sc0=(a,b)=>{const A=CT.parseChord(a.sym||a),B=b.c;if(A.root===B.root&&isMin(a.sym||a)===isMin(b.sym))return 2;if(A.root===B.root)return 1;const ta=tri(A),tb=tri(B);let sh=0;ta.forEach(x=>{if(tb.has(x))sh++;});return sh>=2?0.2:-1;};
const sc=(a,b,i)=>{const w=win[i];if(b.t0<w[0]||b.t0>w[1])return -1e6;return sc0(a,b);};
// line windows from Pepys code to keep alignment time-consistent
const n=seq.length,m=M.length,G=-0.7;const S=[],P=[];for(let i=0;i<=n;i++){S.push(new Float64Array(m+1));P.push(new Uint8Array(m+1));}
for(let i=1;i<=n;i++){S[i][0]=i*G;P[i][0]=1;}for(let j=1;j<=m;j++){S[0][j]=j*G*0.5;P[0][j]=2;}
for(let i=1;i<=n;i++)for(let j=1;j<=m;j++){const d=S[i-1][j-1]+Math.max(sc(seq[i-1],M[j-1],i-1),-5),u=S[i-1][j]+G,l=S[i][j-1]+G*0.5;if(d>=u&&d>=l){S[i][j]=d;P[i][j]=0;}else if(u>=l){S[i][j]=u;P[i][j]=1;}else{S[i][j]=l;P[i][j]=2;}}
const match=new Array(n).fill(-1);let i=n,j=m;while(i>0&&j>0){const p=P[i][j];if(p===0){if(sc(seq[i-1],M[j-1],i-1)>=1)match[i-1]=j-1;i--;j--;}else if(p===1)i--;else j--;}
const times=match.map(k=>k>=0?M[k].t0:null);
const exact=match.filter((k,i)=>k>=0&&sc0(seq[i],M[k])===2).length;
console.log('chart chords',n,'timed from madmom',match.filter(k=>k>=0).length,'(same chord',exact+')');
const ctc='CTC1 n='+n+' '+times.map(t=>t==null?'-':t.toFixed(2)).join(' ');
const ctb='CTB1 '+mm.beats.filter(b=>b[1]===1).map(b=>b[0].toFixed(2)).join(' ');
fs.writeFileSync('ctc.txt',ctc);fs.writeFileSync('ctb.txt',ctb);
console.log(ctc.length,ctb.length);
// flag differences: chart chord where madmom heard a different chord at that moment
const diffs=[];seq.forEach((c,i)=>{if(match[i]>=0&&sc0(c,M[match[i]])===1)diffs.push(`${M[match[i]].t0.toFixed(1)}s: chart ${c.sym}, recording sounds like ${M[match[i]].sym}`);});
console.log(diffs.join('\n'));
// ---- unmatched chords: a repeated chord (G G) is a re-strike on the next downbeat; others are left to the tool's own placement
const downs=mm.beats.filter(b=>b[1]===1).map(b=>b[0]);
const full=times.slice();
for(let i=1;i<n;i++){ if(full[i]!=null||seq[i].sym!==seq[i-1].sym||full[i-1]==null)continue;
  let tn=null;for(let j=i+1;j<n;j++)if(full[j]!=null){tn=full[j];break;}
  const d=downs.find(t=>t>full[i-1]+0.5&&t>=win[i][0]&&t<=win[i][1]&&(tn==null||t<tn-0.3)); if(d!=null)full[i]=d; }
// notes for chords where the recording sounds different
const notes=[];
seq.forEach((c,i)=>{if(match[i]<0)return;const at=M[match[i]];if(sc0(c,at)!==1)return;
  notes.push({k:i,t:+at.t0.toFixed(2),text:`Your chart has ${c.sym}; the recording sounds more like ${at.sym}. Listen for major vs. minor here.`});});
const doc={id:'xmas-'+Date.now(),title:'The Christmas Song (Hootie & the Blowfish)',nLines:order.length,nChords:n,
  ctl:fs.readFileSync('code.txt','utf8').trim(),ctc:'CTC1 n='+n+' '+full.map(t=>t==null?'-':t.toFixed(2)).join(' '),ctb:fs.readFileSync('ctb.txt','utf8').trim(),notes};
fs.writeFileSync('doc.json',JSON.stringify(doc));
console.log('notes',notes.length);notes.forEach(x=>console.log(' ',x.t,x.text));
