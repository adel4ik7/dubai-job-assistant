import test from'node:test';import assert from'node:assert/strict';import{isDailyPilotTime}from'./schedule.mjs';
test('pilot runs at 09:00 Dubai and three bounded recovery slots',()=>{
 for(const time of ['05:00','05:20','05:40','06:00'])assert.equal(isDailyPilotTime(Date.parse('2026-11-18T'+time+':00Z')),true);
 for(const time of ['05:02','04:58','05:18','05:22','06:02','09:00'])assert.equal(isDailyPilotTime(Date.parse('2026-11-18T'+time+':00Z')),false);
 assert.equal(isDailyPilotTime(NaN),false);assert.equal(isDailyPilotTime(undefined),false);
});
