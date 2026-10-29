import fs from 'node:fs';
const source=fs.readFileSync('web/index.html','utf8');
const match=source.match(/<script>([\s\S]*?)<\/script>/);
if(!match)throw new Error('Dashboard script is missing.');
const html=source.replace(match[0],'<script data-cfasync="false" src="/assets/dashboard.js" defer></script>');
const server=fs.readFileSync('worker/dashboard-server.js','utf8');
fs.writeFileSync('worker/dashboard.js',`const HTML = ${JSON.stringify(html)};\nconst DASHBOARD_SCRIPT = ${JSON.stringify(match[1])};\n${server}`);
fs.mkdirSync('dist/server',{recursive:true});
fs.copyFileSync('worker/dashboard.js','dist/server/index.js');
if(!process.argv.includes('--selfhost')){fs.mkdirSync('dist/.openai',{recursive:true});fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');}
console.log('Dashboard HTML, external script, and server built.');
