export function isDailyPilotTime(time){if(!Number.isFinite(time))return false;const d=new Date(time);return d.getUTCHours()===5&&d.getUTCMinutes()===0;}
