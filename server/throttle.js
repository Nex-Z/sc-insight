import {pool} from './db.js';
let state={enabled:false};
export async function loadThrottle(){const r=await pool.query("SELECT value FROM settings WHERE key='throttle'");if(r.rows[0])state={enabled:!!r.rows[0].value?.enabled};}
export const throttleState=()=>({...state});
export async function saveThrottle(enabled){state={enabled:!!enabled};await pool.query("INSERT INTO settings(key,value) VALUES('throttle',$1) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[state]);return throttleState();}
export const isThrottled=()=>state.enabled;
