import http from 'node:http';
const {default:worker}=await import('../worker/dashboard.js');
const port=Number(process.env.PORT||3000);
http.createServer(async(req,res)=>{try{const request=new Request(`http://localhost:${port}${req.url}`,{method:req.method,headers:req.headers});const r=await worker.fetch(request,process.env);res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));}catch{res.writeHead(500);res.end('Server error');}}).listen(port,'127.0.0.1',()=>console.log(`Local: http://localhost:${port}`));
