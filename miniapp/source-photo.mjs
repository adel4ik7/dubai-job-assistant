export function safeSourcePhoto(value){try{
 const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
 if(/^cdn[0-9]*\.telesco\.pe$/.test(u.hostname)&&u.pathname.startsWith('/file/'))return u.href;
 if(u.origin==='https://dubai-job-cloud-pilot.adel4ik1926.workers.dev'&&/^\/media\/[a-f0-9]{64}$/.test(u.pathname)&&!u.search&&!u.hash)return u.href;
 return null;
}catch{return null;}}
