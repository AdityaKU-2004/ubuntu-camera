import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT_DIR = process.cwd();
const MASTER_ICON_PATH = path.join(ROOT_DIR, 'assets', 'Icon.png');
const OUTPUT_DIR = path.join(ROOT_DIR, 'build', 'icons');
const REQUIRED_SIZES = [16, 24, 32, 48, 64, 128, 256, 512];
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function readPngMetadata(filePath) {
  const buffer = fs.readFileSync(filePath);
  if (buffer.length < 24) {
    throw new Error(`Invalid PNG (file too small: ${buffer.length} bytes): ${filePath}`);
  }
  if (!buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new Error(`Invalid PNG signature (not a real PNG file): ${filePath}`);
  }
  const ihdrTag = buffer.subarray(12, 16).toString('ascii');
  if (ihdrTag !== 'IHDR') {
    throw new Error(`Invalid PNG IHDR chunk in ${filePath}`);
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  return { width, height, bytes: buffer.length };
}

function commandExists(cmd) {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function detectResizeTool() {
  if (commandExists('magick')) return 'magick';
  if (commandExists('convert')) return 'convert';
  if (commandExists('ffmpeg')) return 'ffmpeg';
  return null;
}

function resizePng(tool, sourcePath, destPath, size) {
  if (tool === 'magick') {
    execFileSync(
      'magick',
      [
        sourcePath,
        '-resize',
        `${size}x${size}`,
        '-background',
        'transparent',
        '-gravity',
        'center',
        '-extent',
        `${size}x${size}`,
        '-strip',
        `PNG32:${destPath}`,
      ],
      { stdio: 'pipe' }
    );
    return;
  }

  if (tool === 'convert') {
    execFileSync(
      'convert',
      [
        sourcePath,
        '-resize',
        `${size}x${size}`,
        '-background',
        'transparent',
        '-gravity',
        'center',
        '-extent',
        `${size}x${size}`,
        '-strip',
        `PNG32:${destPath}`,
      ],
      { stdio: 'pipe' }
    );
    return;
  }

  if (tool === 'ffmpeg') {
    execFileSync(
      'ffmpeg',
      ['-y', '-v', 'error', '-i', sourcePath, '-vf', `scale=${size}:${size}:flags=lanczos`, destPath],
      { stdio: 'pipe' }
    );
    return;
  }

  throw new Error(
    'No supported image resizing tool found (expected ImageMagick "convert"/"magick" or "ffmpeg").\n' +
      'Install on Ubuntu with: sudo apt-get update && sudo apt-get install -y imagemagick'
  );
}

function main() {
  console.log('[Icons] Checking master application icon...');
  if (!fs.existsSync(MASTER_ICON_PATH)) {
    console.error(`[Icons] ERROR: Master icon not found at ${MASTER_ICON_PATH}`);
    process.exit(1);
  }

  const masterInfo = readPngMetadata(MASTER_ICON_PATH);
  console.log(
    `[Icons] Master icon verified: assets/Icon.png (${masterInfo.width}x${masterInfo.height}, ${masterInfo.bytes} bytes)`
  );

  if (masterInfo.width < 512 || masterInfo.height < 512) {
    console.warn(
      `[Icons] WARNING: Master icon resolution (${masterInfo.width}x${masterInfo.height}) is smaller than 512x512.`
    );
  }

  const tool = detectResizeTool();
  if (!tool) {
    console.error(
      '[Icons] ERROR: No image conversion tool found ("magick", "convert", or "ffmpeg").\n' +
        'On Ubuntu/Debian run: sudo apt-get update && sudo apt-get install -y imagemagick'
    );
    process.exit(1);
  }
  console.log(`[Icons] Using image tool: ${tool}`);

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  for (const size of REQUIRED_SIZES) {
    const outPath = path.join(OUTPUT_DIR, `${size}x${size}.png`);
    resizePng(tool, MASTER_ICON_PATH, outPath, size);

    const meta = readPngMetadata(outPath);
    if (meta.width !== size || meta.height !== size) {
      throw new Error(
        `Generated icon ${outPath} has unexpected dimensions ${meta.width}x${meta.height} (expected ${size}x${size})`
      );
    }
    console.log(`[Icons] Generated ${path.relative(ROOT_DIR, outPath)} (${meta.width}x${meta.height}, ${meta.bytes} bytes)`);
  }

  const primary512 = path.join(OUTPUT_DIR, '512x512.png');
  const fallbackIcon = path.join(OUTPUT_DIR, 'icon.png');
  fs.copyFileSync(primary512, fallbackIcon);
  const fallbackMeta = readPngMetadata(fallbackIcon);
  console.log(
    `[Icons] Generated ${path.relative(ROOT_DIR, fallbackIcon)} (${fallbackMeta.width}x${fallbackMeta.height}, ${fallbackMeta.bytes} bytes)`
  );

  console.log('[Icons] Linux icon set generation completed and verified.');
}

try {
  main();
} catch (err) {
  console.error(`[Icons] ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
