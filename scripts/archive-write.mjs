import { randomUUID } from 'node:crypto';
import { open, readFile, rename, rm, writeFile } from 'node:fs/promises';

async function replaceArchive(archivePath, archive) {
  const temporary = new URL(`.archive-write-${process.pid}-${randomUUID()}.tmp`, archivePath);
  try {
    await writeFile(temporary, `${JSON.stringify(archive, null, 2)}\n`, { flag: 'wx' });
    await rename(temporary, archivePath);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function withArchiveWrite(archivePath, update) {
  const lockPath = new URL('.archive.lock', archivePath);
  let lock;
  try {
    lock = await open(lockPath, 'wx');
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const owner = (await readFile(lockPath, 'utf8').catch(() => '')).trim();
    const processLabel = /^\d+$/.test(owner) ? ` Process ${owner} holds the lock.` : '';
    throw new Error(`The archive is locked.${processLabel} Rerun after the writer finishes. If the writer has exited, remove the stale data/.archive.lock before retrying.`, { cause: error });
  }

  try {
    await lock.writeFile(`${process.pid}\n`);
    const archive = JSON.parse(await readFile(archivePath, 'utf8'));
    return await update(archive, (nextArchive = archive) => replaceArchive(archivePath, nextArchive));
  } finally {
    try {
      await lock.close();
    } finally {
      await rm(lockPath, { force: true });
    }
  }
}
