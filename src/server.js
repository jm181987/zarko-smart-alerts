import http from 'node:http';import{readFile}from'node:fs/promises';import{demo,alerts}from'./events.js';import{fetchEvents}from'./metabase.js';import{pool,company,init,login,session,ingest,latest,saveAlerts,scope,passwordHash}from'./db.js';
const mode=process.env.DATA_MODE||'demo';if(!['demo','metabase'].includes(mode))throw Error('Invalid mode');await init();if(mode==='demo'&&!(await latest(mode)).length)await ingest(demo(),mode);
let busy=false,lastSync=null,lastError=false;async function tick(){if(busy)return;busy=true;try{if(mode==='metabase'){const rows=await fetchEvents();await ingest(rows,mode);await pool.query('INSERT INTO sync_logs(company_id,mode,received) VALUES($1,$2,$3)',[company,mode,rows.length]);lastSync=new Date().toISOString();}await saveAlerts(mode,alerts(await latest(mode)));lastError=false;}catch{lastError=true;console.error('Worker failed');}finally{busy=false;}}
await tick();setInterval(tick,Math.max(15000,Number(process.env.SYNC_INTERVAL_MS)||30000)).unref();
const attempts=new Map();function json(res,status,body){res.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'});res.end(JSON.stringify(body));}
async function body(req){let s='';for await(const chunk of req){s+=chunk;if(s.length>8192)throw Error('Body too large');}return JSON.parse(s);}
async function html(res,name){res.writeHead(200,{'content-type':'text/html; charset=utf-8','cache-control':'no-store'});res.end(await readFile(new URL('../public/'+name,import.meta.url)));}
http.createServer(async(req,res)=>{const path=new URL(req.url,'http://localhost').pathname;try{
if(path==='/health'){await pool.query('SELECT 1');return json(res,200,{ok:true});}
if(path==='/login'&&req.method==='GET')return html(res,'login.html');
if(path==='/api/login'&&req.method==='POST'){if(!req.headers['content-type']?.startsWith('application/json'))return json(res,415,{});const ip=req.socket.remoteAddress,now=Date.now();for(const[k,v]of attempts)if(v.until<now)attempts.delete(k);const a=attempts.get(ip)||{count:0,until:now+60000};if(++a.count>10)return json(res,429,{});attempts.set(ip,a);const b=await body(req);if(typeof b.email!=='string'||typeof b.password!=='string'||b.password.length>1024)return json(res,400,{});const token=await login(b.email,b.password);if(!token)return json(res,401,{});res.setHeader('Set-Cookie','zarko_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800'+(process.env.NODE_ENV==='production'?'; Secure':''));return json(res,200,{ok:true});}
const u=await session(req);if(!u){if(path==='/'){res.writeHead(302,{location:'/login'});return res.end();}return json(res,401,{});}
if(path==='/api/me'&&req.method==='GET')return json(res,200,u);
if(path==='/api/logout'&&req.method==='POST'){const token=(req.headers.cookie||'').match(/(?:^|;\s*)zarko_session=([a-f0-9]{64})(?:;|$)/)?.[1];if(token){const {createHash}=await import('node:crypto');await pool.query('DELETE FROM sessions WHERE token_hash=$1 AND user_id=$2',[createHash('sha256').update(token).digest('hex'),u.id]);}res.setHeader('Set-Cookie','zarko_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0; Secure');return json(res,200,{ok:true});}
if(['/api/users','/api/teams','/api/agents','/api/sync-logs','/api/metabase-queries'].includes(path)){
if(u.role!=='admin')return json(res,403,{error:'Forbidden'});
const tables={'/api/users':'users','/api/teams':'teams','/api/agents':'agents','/api/sync-logs':'sync_logs','/api/metabase-queries':'metabase_queries'};
if(req.method==='GET'){const fields=path==='/api/users'?'id,email,role,team_id,agent_id,active':'*';return json(res,200,{rows:(await pool.query('SELECT '+fields+' FROM '+tables[path]+' WHERE company_id=$1 LIMIT 500',[u.company_id])).rows});}
if(req.method!=='POST'||!req.headers['content-type']?.startsWith('application/json'))return json(res,405,{});
const b=await body(req);
if(path==='/api/teams'&&typeof b.id==='string'&&b.id.trim()&&typeof b.name==='string'&&b.name.trim()){await pool.query('INSERT INTO teams(company_id,id,name) VALUES($1,$2,$3)',[u.company_id,b.id,b.name]);return json(res,201,{ok:true});}
if(path==='/api/agents'&&typeof b.id==='string'&&b.id.trim()&&typeof b.team_id==='string'){await pool.query('INSERT INTO agents(company_id,id,team_id) VALUES($1,$2,$3)',[u.company_id,b.id,b.team_id]);return json(res,201,{ok:true});}
if(path==='/api/users'&&typeof b.email==='string'&&b.email.includes('@')&&typeof b.password==='string'&&b.password.length>=16&&b.password.length<=1024&&['manager','supervisor','agent'].includes(b.role)){if(b.role==='agent'&&!(await pool.query('SELECT 1 FROM agents WHERE company_id=$1 AND id=$2',[u.company_id,b.agent_id])).rowCount)return json(res,400,{error:'Agente inexistente'});await pool.query('INSERT INTO users(company_id,email,password_hash,role,team_id,agent_id) VALUES($1,$2,$3,$4,$5,$6)',[u.company_id,b.email.trim().toLowerCase(),passwordHash(b.password),b.role,b.team_id||null,b.agent_id||null]);return json(res,201,{ok:true});}
return json(res,400,{error:'Datos inválidos'});
}
if(req.method!=='GET')return json(res,405,{});if(path==='/')return html(res,'index.html');
if(path==='/api/config'){if(u.role!=='admin')return json(res,403,{});return json(res,200,{mode,timezone:'America/Montevideo',metabaseConfigured:!!process.env.METABASE_API_KEY});}
const rows=await scope(u,await latest(mode)),a=alerts(rows);
if(path==='/api/alerts')return json(res,200,{alerts:a});
if(path==='/api/summary')return json(res,200,{mode,agents:new Set(rows.map(x=>x.agent_id)).size,events:rows.length,alerts:a.length,critical:a.filter(x=>x.severity==='critical').length,lastSync,lastError});
return json(res,404,{});}catch{if(!res.headersSent)json(res,500,{error:'Internal server error'});else res.end();}}).listen(Number(process.env.PORT)||3000,process.env.HOST||'0.0.0.0');