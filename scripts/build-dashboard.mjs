import fs from 'node:fs';
<<<<<<< HEAD
const html=fs.readFileSync('web/index.html','utf8');
const model=fs.readFileSync('web/ford-data.mjs','utf8').replace(/^export /gm,'');
const ui=fs.readFileSync('web/dashboard-ui.js','utf8');
const script=`const FordData = (()=>{\n${model}\nreturn {humanize,convertReading,flattenMetrics,departureSchedules,normalizeFordSnapshot};\n})();\n${ui}`;
=======
const html=fs.readFileSync('web/index.html','utf8').replace('<!--DASHBOARD_STYLE-->','<style>'+fs.readFileSync('web/dashboard.css','utf8')+'</style>');
const model=fs.readFileSync('web/ford-data.mjs','utf8').replace(/^export /gm,'');
const ui=fs.readFileSync('web/dashboard-ui.js','utf8');
const script=`const FordData = (()=>{\n${model}\nreturn {humanize,metricCategory,estimateBatteryHealth,convertReading,flattenMetrics,departureSchedules,normalizeFordSnapshot};\n})();\n${ui}`;
>>>>>>> 672bd30 (ui changes)
const server=fs.readFileSync('worker/dashboard-server.js','utf8');
fs.writeFileSync('worker/dashboard.js',`const HTML = ${JSON.stringify(html)};\nconst DASHBOARD_SCRIPT = ${JSON.stringify(script)};\n${server}`);
fs.mkdirSync('dist/server',{recursive:true});fs.copyFileSync('worker/dashboard.js','dist/server/index.js');
if(!process.argv.includes('--selfhost')){fs.mkdirSync('dist/.openai',{recursive:true});fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');}
console.log('Live Ford dashboard, external script, and server built.');
