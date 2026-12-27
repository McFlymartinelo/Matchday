import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const T={'.js':'text/javascript','.html':'text/html','.png':'image/png'};
http.createServer((q,r)=>{const p=decodeURIComponent(new URL(q.url,'http://x').pathname);
 if(q.method==='POST'){const n=path.basename(p);const c=[];q.on('data',d=>c.push(d)).on('end',()=>{fs.writeFileSync('out/'+n,Buffer.concat(c));r.end('ok')});return}
 const f=path.join(process.cwd(),path.normalize(p));fs.readFile(f,(e,d)=>{if(e){r.statusCode=404;return r.end()}r.setHeader('Content-Type',T[path.extname(f)]??'application/octet-stream');r.setHeader('Cache-Control','no-store');r.end(d)})}).listen(3377,'127.0.0.1');
