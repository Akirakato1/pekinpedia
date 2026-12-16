import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, realpath, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

const usage = `Usage: node scripts/extract-review-frames.mjs <local-video> <output-dir> <label=time> ...

Example:
  node scripts/extract-review-frames.mjs video.mp4 review-frames runes=00:00:12 lane=00:02:41 final-hud=27:08 postgame=27:45

Use a local video you are authorized to process and have FFmpeg on your PATH.
Use times in the video timeline as seconds, M:SS, or H:MM:SS, optionally with milliseconds.
Convert the in-game lane timer (around 1:50–2:10) to the timeline before entering it.
Each checkpoint saves a full-resolution PNG without replacing existing files.
`;

function localPath(value) {
  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(value);
  const isDrivePath = /^[a-z]:[/\\]/i.test(value);
  if (/^[/\\]{2}/.test(value) || (hasScheme && !isDrivePath)) {
    throw new Error('Use local filesystem paths for the video and output directory.');
  }
  return resolve(value);
}

function parseCheckpoint(argument) {
  const match = /^([a-z0-9][a-z0-9_-]{0,63})=(.+)$/i.exec(argument);
  if (!match) throw new Error(`Invalid checkpoint ${argument}. Use label=time.`);
  const [, label, time] = match;
  if (!/^(?:\d+|\d+:(?:[0-5]\d:)?[0-5]\d)(?:\.\d{1,3})?$/.test(time)) {
    throw new Error(`Invalid time ${time}. Use seconds, M:SS, or H:MM:SS.`);
  }
  const seconds = time.split(':').reduce((total, part) => total * 60 + Number(part), 0);
  if (seconds > Number.MAX_SAFE_INTEGER / 1000) throw new Error(`Time ${time} is too large.`);
  const seek = String(Number(seconds.toFixed(3)));
  return { label, time, seek, filename: `${label}-${seek}s.png` };
}

async function captureFrame(input, directory, { label, time, seek, filename }) {
  const staging = join(directory, `.frame-${randomUUID()}.png`);
  try {
    const result = spawnSync('ffmpeg', [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-n',
      '-protocol_whitelist', 'file', '-ss', seek, '-i', input,
      '-map', '0:V:0', '-frames:v', '1', '-c:v', 'png', '-f', 'image2', '-update', '1', staging,
    ], { encoding: 'utf8', windowsHide: true });
    if (result.error?.code === 'ENOENT') throw new Error('FFmpeg is missing from PATH.');
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(result.stderr.trim() || 'FFmpeg failed.');
    const frame = await stat(staging).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!frame?.size) throw new Error('No frame was available. Check that the time is inside the video.');
    await copyFile(staging, join(directory, filename), constants.COPYFILE_EXCL);
    console.log(`${label} at ${time} → ${filename}`);
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error(`${filename} already exists.`);
    throw new Error(`${label} at ${time}: ${error.message}`);
  } finally {
    await rm(staging, { force: true });
  }
}

async function main(args) {
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log(usage);
    return;
  }
  const [video, destination, ...entries] = args;
  if (!destination || entries.length === 0) throw new Error(usage);
  const checkpoints = entries.map(parseCheckpoint);
  const uniqueNames = new Set(checkpoints.map(({ filename }) => filename.toLowerCase()));
  if (uniqueNames.size !== checkpoints.length) throw new Error('Each checkpoint must have a unique output filename.');

  const input = localPath(await realpath(localPath(video)));
  const output = localPath(destination);
  if (!(await stat(input)).isFile()) throw new Error('The video path must be a regular file.');
  await mkdir(output, { recursive: true });
  const directory = localPath(await realpath(output));

  for (const checkpoint of checkpoints) {
    try {
      await captureFrame(input, directory, checkpoint);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}

main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
