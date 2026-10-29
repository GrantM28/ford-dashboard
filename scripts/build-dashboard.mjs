import fs from 'node:fs';
const html=fs.readFileSync('web/index.html','utf8');
const server=fs.readFileSync('worker/dashboard-server.js','utf8');
fs.writeFileSync('worker/dashboard.js',`const HTML = ${JSON.stringify(html)};\n${server}`);
fs.mkdirSync('dist/server',{recursive:true});
fs.copyFileSync('worker/dashboard.js','dist/server/index.js');
if (!process.argv.includes('--selfhost')) {
  fs.mkdirSync('dist/.openai',{recursive:true});
  fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');
}
console.log('Dashboard and server built.');
