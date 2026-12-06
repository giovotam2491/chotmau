import fs from 'node:fs';
import path from 'node:path';
import { rootDir } from './paths.js';

export function ensureDemoAssets(uploadsDir: string) {
  function copyArtwork(name: string) {
    const filename = 'demo-' + name + '.svg';
    const source = path.join(rootDir, 'public', 'artwork', name + '.svg');
    const destination = path.join(uploadsDir, filename);
    fs.copyFileSync(source, destination);
    return '/uploads/' + filename;
  }
  return {
    signV1Path: copyArtwork('moc-mien-v1'),
    signV2Path: copyArtwork('moc-mien-v2'),
    signV2SidePath: copyArtwork('moc-mien-bien-vay'),
    labelV1Path: copyArtwork('tra-sen-ho-tay'),
  };
}
