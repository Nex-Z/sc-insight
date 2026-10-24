import 'dotenv/config';
import pg from 'pg';
import {createDatabasePool,concurrencyLimit} from './database-pool.js';
const max=Number(process.env.DB_POOL_MAX||16);
if(!Number.isInteger(max)||max<8||max>32)throw new Error('DB_POOL_MAX must be an integer from 8 to 32');
export const pool=createDatabasePool({max,application_name:'sc-insight-business'});
export const lockPool=new pg.Pool({max:4,connectionTimeoutMillis:5000,application_name:'sc-insight-locks'});
let closing=false;
lockPool.on('connect',client=>client.on('error',()=>{if(!closing){console.error('数据库锁连接丢失，停止服务以避免重复录制');process.kill(process.pid,'SIGTERM');}}));
lockPool.on('error',()=>console.error('数据库锁连接异常'));
const background=concurrencyLimit(4);
export const backgroundQuery=(...args)=>background(()=>pool.query(...args));
export const databaseState=()=>({business:pool.state(),locks:{max:4,total:lockPool.totalCount,idle:lockPool.idleCount,waiting:lockPool.waitingCount},background:background.state()});
export async function closeDatabase(){closing=true;await lockPool.end();await pool.end();}
