// The Quiz Auction House: run with `node server.js`, no packages needed.
const http=require('http'),fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto');
const PORT=process.env.PORT||3000;
const SAMPLE="What is the capital of Australia? | Canberra\nWhich planet is known as the Red Planet? | Mars\nWho painted the Mona Lisa? | Leonardo da Vinci\nIn which year did the Titanic sink? | 1912\nWhat is the chemical symbol for gold? | Au";
const rooms={};
const parseQ=t=>String(t).split('\n').map(l=>l.trim()).filter(Boolean).slice(0,200).map(l=>{const p=l.split('|');return{q:p[0].trim().slice(0,400),a:(p[1]||'').trim().slice(0,200)}});
const qText=R=>R.qs.map(x=>x.q+(x.a?' | '+x.a:'')).join('\n');
function fresh(){return{teams:[1,2,3,4].map(i=>({name:'Team '+i,score:100,bid:0})),qs:parseQ(SAMPLE),idx:-1,phase:'idle',winner:-1,showAns:false,hideQ:true,start:100,endAt:0,msg:'',clients:new Set(),conn:[0,0,0,0],key:crypto.randomBytes(8).toString('hex'),touched:Date.now()}}
function newCode(){let c;do{c=Array.from({length:4},()=>'ABCDEFGHJKLMNPQRSTUVWXYZ'[crypto.randomInt(24)]).join('')}while(rooms[c]);return c}
const maxBid=R=>Math.max(...R.teams.map(t=>t.bid));
function leaders(R){const x=maxBid(R);return x>0?R.teams.map((t,i)=>t.bid===x?i:-1).filter(i=>i>=0):[]}
function view(R,code,host){
  const q=R.qs[R.idx],showQ=q&&(host||!R.hideQ||R.phase!=='bidding');
  const v={code,teams:R.teams,phase:R.phase,idx:R.idx,total:R.qs.length,q:showQ?q.q:null,a:q&&(host||R.showAns)?q.a:null,showAns:R.showAns,winner:R.winner,endAt:R.endAt,now:Date.now(),msg:R.msg,on:R.conn.map(n=>n>0),start:R.start,hideQ:R.hideQ};
  if(host)v.qtext=qText(R);
  return v;
}
function broadcast(R,code){R.touched=Date.now();for(const c of R.clients)c.res.write('data: '+JSON.stringify(view(R,code,c.host))+'\n\n')}
function act(R,b){
  const T=R.teams;R.msg='';
  if(b.type==='bid'){
    const s=b.seat|0,a=Math.round(+b.amt);
    if(s>=0&&s<4&&R.phase==='bidding'&&Date.now()<R.endAt+3000&&a>maxBid(R)&&a<=T[s].score)T[s].bid=a;
    return;
  }
  if(b.key!==R.key)return;
  switch(b.type){
    case'next':
      if(R.idx+1>=R.qs.length){R.phase='end';R.msg='The catalogue is exhausted.';break}
      R.idx++;R.phase='bidding';R.winner=-1;R.showAns=false;T.forEach(t=>t.bid=0);R.endAt=Date.now()+30000;break;
    case'timer':R.endAt=Date.now()+30000;break;
    case'setbid':{const i=b.i|0;if(R.phase==='bidding'&&T[i])T[i].bid=Math.max(0,Math.min(Math.max(0,T[i].score),Math.round(+b.v||0)));break}
    case'hammer':{const L=leaders(R);
      if(!L.length){R.msg='No paddles raised yet.';break}
      if(L.length>1){R.msg=L.length+' teams share the highest bid. Call for a higher one.';break}
      R.winner=L[0];R.phase='answering';break}
    case'show':R.showAns=!R.showAns;break;
    case'ok':case'no':if(R.phase==='answering'){const t=T[R.winner];t.score+=b.type==='ok'?t.bid:-t.bid;R.phase='done';R.showAns=true}break;
    case'name':if(T[b.i|0])T[b.i|0].name=String(b.v).trim().slice(0,24)||'Team '+((b.i|0)+1);break;
    case'setq':{R.qs=parseQ(b.text);R.hideQ=!!b.hideQ;const sp=Math.max(10,+b.start||100);
      if(R.phase==='idle'){R.start=sp;T.forEach(t=>t.score=sp)}if(R.idx>=R.qs.length)R.idx=R.qs.length-1;break}
    case'reset':{const f=fresh();R.qs=R.qs;f.teams.forEach((t,i)=>{t.name=T[i].name;t.score=R.start});Object.assign(R,{teams:f.teams,idx:-1,phase:'idle',winner:-1,showAns:false,endAt:0});break}
  }
}
const send=(res,code,obj)=>{res.writeHead(code,{'content-type':'application/json'});res.end(JSON.stringify(obj))};
http.createServer((req,res)=>{
  const u=new URL(req.url,'http://x');
  if(req.method==='GET'&&u.pathname==='/'){res.writeHead(200,{'content-type':'text/html; charset=utf-8'});return res.end(fs.readFileSync(path.join(__dirname,'index.html')))}
  if(req.method==='POST'&&u.pathname==='/api/host'){const code=newCode();rooms[code]=fresh();return send(res,200,{code,key:rooms[code].key})}
  if(req.method==='GET'&&u.pathname==='/api/stream'){
    const code=(u.searchParams.get('code')||'').toUpperCase(),R=rooms[code];
    if(!R){res.writeHead(404);return res.end()}
    const host=u.searchParams.get('key')===R.key,seat=host?-1:(+u.searchParams.get('seat')|0);
    if(!host&&(seat<0||seat>3)){res.writeHead(400);return res.end()}
    res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache',connection:'keep-alive'});
    const c={res,host};R.clients.add(c);if(!host)R.conn[seat]++;
    res.write('data: '+JSON.stringify(view(R,code,host))+'\n\n');broadcast(R,code);
    const ping=setInterval(()=>res.write(': ping\n\n'),15000);
    req.on('close',()=>{clearInterval(ping);R.clients.delete(c);if(!host)R.conn[seat]=Math.max(0,R.conn[seat]-1);broadcast(R,code)});
    return;
  }
  if(req.method==='POST'&&u.pathname==='/api/act'){
    let body='';req.on('data',d=>{body+=d;if(body.length>20000)req.destroy()});
    req.on('end',()=>{let b;try{b=JSON.parse(body)}catch(e){return send(res,400,{})}
      const code=String(b.code||'').toUpperCase(),R=rooms[code];if(!R)return send(res,404,{});
      act(R,b);broadcast(R,code);send(res,200,{ok:1})});
    return;
  }
  res.writeHead(404);res.end();
}).listen(PORT,'0.0.0.0',()=>{
  console.log('\nThe Quiz Auction House is open.\nOn this computer:  http://localhost:'+PORT);
  for(const l of Object.values(os.networkInterfaces()))for(const i of l)if(i.family==='IPv4'&&!i.internal)console.log('Other devices:     http://'+i.address+':'+PORT);
  console.log('');
});
setInterval(()=>{for(const c in rooms)if(Date.now()-rooms[c].touched>12*3600e3)delete rooms[c]},3600e3);
