export const exportHistorySchema = `
 CREATE TABLE IF NOT EXISTS favorite_export_history (
  id bigserial PRIMARY KEY, kind text NOT NULL, item_id bigint NOT NULL,
  name text NOT NULL, filename text NOT NULL, status text NOT NULL,
  reason text NOT NULL, time timestamptz NOT NULL DEFAULT now()
 );
 CREATE INDEX IF NOT EXISTS favorite_export_history_item
 ON favorite_export_history(kind,item_id,id DESC)`;

export function makeExportHistoryHandler(db){
 return async(req,res)=>{
  const before=req.query.before||'9223372036854775807';
  const {status=''}=req.query;
  if(!/^[1-9][0-9]{0,18}$/.test(before)||BigInt(before)>9223372036854775807n)return res.status(400).json({error:'无效分页参数'});
  if(!['','成功','失败','重名跳过'].includes(status))return res.status(400).json({error:'无效导出状态'});
  const {rows}=await db.query(`SELECT id,time,name,filename,status,reason FROM favorite_export_history
   WHERE id<$1${status?' AND status=$2':''} ORDER BY id DESC LIMIT 26`,status?[before,status]:[before]);
  return res.json({items:rows.slice(0,25),more:rows.length>25});
 };
}

export async function recordResult(db,item,status,reason='') {
 if (status==='重名跳过' && ['成功','重名跳过'].includes(item.last_status)) return;
 if (status==='失败' && item.last_status===status && item.last_reason===reason) return;
 await db.query(`INSERT INTO favorite_export_history(kind,item_id,name,filename,status,reason)
  VALUES ($1,$2,$3,$4,$5,$6)`,[item.kind,item.id,item.name,item.filename,status,reason]);
}
