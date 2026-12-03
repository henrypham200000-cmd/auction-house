// The Auction House: run with `node server.js`, no packages needed.
const http=require('http'),fs=require('fs'),os=require('os'),path=require('path'),crypto=require('crypto');
const PORT=process.env.PORT||3000,START=30000000;
const rooms={};
function fresh(){return{teams:[1,2,3,4].map(i=>({name:'Team '+i,score:START,bid:0})),round:0,phase:'idle',floor:0,winner:-1,paid:0,msg:'',clients:new Set(),conn:[0,0,0,0],key:crypto.randomBytes(8).toString('hex'),touched:Date.now()}}
function newCode(){let c;do{c=Array.from({length:4},()=>'ABCDEFGHJKLMNPQRSTUVWXYZ'[crypto.randomInt(24)]).join('')}while(rooms[c]);return c}
const maxBid=R=>Math.max(...R.teams.map(t=>t.bid));
const price=R=>Math.max(R.floor,maxBid(R));
function view(R,code){return{code,teams:R.teams,phase:R.phase,round:R.round,price:price(R),floor:R.floor,winner:R.winner,paid:R.paid,msg:R.msg,on:R.conn.map(n=>n>0),start:START}}
function broadcast(R,code){R.touched=Date.now();const s='data: '+JSON.stringify(view(R,code))+'\n\n';for(const c of R.clients)c.res.write(s)}
const num=(v,max=1e12)=>Math.max(0,Math.min(max,Math.round(+v||0)));
function act(R,b){
  const T=R.teams;R.msg='';
  if(b.type==='bid'){
    const s=b.seat|0,a=Math.round(+b.amt);
    if(s>=0&&s<4&&R.phase==='bidding'&&a>price(R)&&a<=T[s].score)T[s].bid=a;
    return;
  }
  if(b.key!==R.key)return;
  const i=b.i|0;
  switch(b.type){
    case'start':if(R.phase!=='bidding'){R.round++;R.phase='bidding';R.floor=0;R.winner=-1;R.paid=0;T.forEach(t=>t.bid=0)}break;
    case'raise':if(R.phase==='bidding')R.floor=price(R)+num(b.d,1e10);break;
    case'setbid':if(R.phase==='bidding'&&T[i])T[i].bid=Math.min(num(b.v),Math.max(0,T[i].score));break;
    case'hammer':{
      if(R.phase!=='bidding')break;
      const x=maxBid(R),L=T.filter(t=>t.bid===x).length;
      if(x>0&&x>=R.floor&&L>1){R.msg=L+' teams share the highest bid. Ask for a higher one.';break}
      if(x>0&&x>=R.floor){R.winner=T.findIndex(t=>t.bid===x);R.paid=x;T[R.winner].score-=x}
      else{R.winner=-1;R.paid=0}
      R.phase='sold';break}
    case'undo':if(R.phase==='sold'){if(R.winner>=0)T[R.winner].score+=R.paid;R.phase='bidding';R.winner=-1;R.paid=0}break;
    case'name':if(T[i])T[i].name=String(b.v).trim().slice(0,24)||'Team '+(i+1);break;
    case'purse':if(T[i])T[i].score=num(b.v);break;
    case'reset':T.forEach(t=>{t.score=START;t.bid=0});Object.assign(R,{round:0,phase:'idle',floor:0,winner:-1,paid:0});break;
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
    const c={res};R.clients.add(c);if(!host)R.conn[seat]++;
    broadcast(R,code);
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
  console.log('\nThe Auction House is open.\nOn this computer:  http://localhost:'+PORT);
  for(const l of Object.values(os.networkInterfaces()))for(const i of l)if(i.family==='IPv4'&&!i.internal)console.log('Other devices:     http://'+i.address+':'+PORT);
  console.log('');
});
setInterval(()=>{for(const c in rooms)if(Date.now()-rooms[c].touched>12*3600e3)delete rooms[c]},3600e3);
