export const exportHistorySchema = `
 CREATE TABLE IF NOT EXISTS favorite_export_history (
  id bigserial PRIMARY KEY, kind text NOT NULL, item_id bigint NOT NULL,
  name text NOT NULL, filename text NOT NULL, status text NOT NULL,
  reason text NOT NULL, time timestamptz NOT NULL DEFAULT now()
 );
 CREATE INDEX IF NOT EXISTS favorite_export_history_item
 ON favorite_export_history(kind,item_id,id DESC)`;

export async function recordResult(db,item,status,reason='') {
 if (status==='重名跳过' && ['成功','重名跳过'].includes(item.last_status)) return;
 if (status==='失败' && item.last_status===status && item.last_reason===reason) return;
 await db.query(`INSERT INTO favorite_export_history(kind,item_id,name,filename,status,reason)
  VALUES ($1,$2,$3,$4,$5,$6)`,[item.kind,item.id,item.name,item.filename,status,reason]);
}
