// Primary 09:00 Dubai, three bounded recovery slots on the existing 2-min cron.
export function isDailyPilotTime(time){
 if(!Number.isFinite(time))return false;
 const d=new Date(time),h=d.getUTCHours(),m=d.getUTCMinutes();
 return (h===5&&[0,20,40].includes(m))||(h===6&&m===0);
}
