import fs from 'node:fs';
import path from 'node:path';

function findRoot(start: string): string {
  let dir = start;
  while (!fs.existsSync(path.join(dir, 'package.json'))) {
    const parent = path.dirname(dir);
    if (parent === dir) throw new Error('Không tìm thấy thư mục ChốtMẫu');
    dir = parent;
  }
  return dir;
}

export const rootDir = findRoot(import.meta.dirname);
