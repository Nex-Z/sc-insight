import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {recordingDirectory} from './recording-name.js';
import {safeFile} from './media.js';

export async function exportFavorite(root, item) {
 const source = safeFile(item);
 const directory = recordingDirectory(root, item.name);
 await fs.mkdir(directory).catch(error => { if (error.code !== 'EEXIST') throw error; });
 if (!(await fs.lstat(directory)).isDirectory()) throw Error('导出目录无效');
 const destination = path.join(directory, item.filename);
 // Fast skip before copying across mounts. The link below also handles races.
 if (await fs.lstat(destination).catch(error => { if (error.code !== 'ENOENT') throw error; })) return false;
 const stat=await fs.lstat(source);
 if (!stat.isFile() || !stat.size) throw Error('没有可导出的非空视频文件');
 try {
  await fs.link(source, destination);
 } catch (error) {
  if (error.code === 'EEXIST') return false;
  if (!['EXDEV','EPERM','EACCES','EOPNOTSUPP'].includes(error.code)) throw error;
  const temp = path.join(directory, '.favorite-' + randomUUID() + '.part');
  try {
   await fs.copyFile(source, temp, fs.constants.COPYFILE_EXCL);
   try { await fs.link(temp, destination); }
   catch (publishError) { if (publishError.code === 'EEXIST') return false; throw publishError; }
  } finally { await fs.rm(temp, {force:true}); }
 }
 return true;
}
