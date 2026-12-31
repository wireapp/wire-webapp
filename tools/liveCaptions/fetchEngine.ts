/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see http://www.gnu.org/licenses/.
 *
 */

import {createHash} from 'node:crypto';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import path from 'node:path';

const tinyAsrCommit = 'c2e03f26442ab2e4b9e14c3919a85eede2f86d84';
const sourceUrl = `https://raw.githubusercontent.com/dkaraush/tinyasr/${tinyAsrCommit}`;
const downloadTimeoutInMilliseconds = 300_000;
const outputDirectory = path.resolve(import.meta.dirname, '../../apps/webapp/assets/liveCaptions/engine');

type EngineFile = {
  readonly sourcePath: string;
  readonly sha256: string;
};

const engineFiles: readonly EngineFile[] = [
  {sourcePath: 'web/tinyasr.wasm', sha256: 'feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7'},
  {sourcePath: 'web/tinyasr-relaxed.wasm', sha256: '02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d'},
  {sourcePath: 'models/silero_vad.onnx.gz', sha256: '4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13'},
  {sourcePath: 'models/en-ru-uk.tzf.gz', sha256: '5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53'},
  {sourcePath: 'models/en-es-it-pt.tzf.gz', sha256: '7f2dcfcf16abd076769291aff538afa48ae08697c1ec69b90c7b9896f28b2e20'},
  {sourcePath: 'models/fr-de.tzf.gz', sha256: 'bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226'},
];

const calculateSha256 = (content: Uint8Array): string => {
  return createHash('sha256').update(content).digest('hex');
};

const hasExpectedFile = async (filePath: string, sha256: string): Promise<boolean> => {
  try {
    return calculateSha256(await readFile(filePath)) === sha256;
  } catch {
    return false;
  }
};

const fetchEngineFile = async ({sourcePath, sha256}: EngineFile): Promise<void> => {
  const fileName = path.basename(sourcePath);
  const outputPath = path.join(outputDirectory, fileName);
  if (await hasExpectedFile(outputPath, sha256)) {
    process.stdout.write(`${fileName}: up to date\n`);
    return;
  }

  const response = await fetch(`${sourceUrl}/${sourcePath}`, {
    signal: AbortSignal.timeout(downloadTimeoutInMilliseconds),
  });
  if (!response.ok) {
    throw new Error(`${fileName}: download failed with status ${response.status}`);
  }

  const content = new Uint8Array(await response.arrayBuffer());
  const actualSha256 = calculateSha256(content);
  if (actualSha256 !== sha256) {
    throw new Error(`${fileName}: expected checksum ${sha256}, received ${actualSha256}`);
  }

  const temporaryPath = `${outputPath}.part`;
  await writeFile(temporaryPath, content);
  await rename(temporaryPath, outputPath);
  process.stdout.write(`${fileName}: downloaded\n`);
};

await mkdir(outputDirectory, {recursive: true});
await Promise.all(engineFiles.map(fetchEngineFile));
