/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import archiver from 'archiver';

import {createWriteStream, existsSync, mkdirSync} from 'node:fs';
import path from 'node:path';

const rootPath = path.resolve(import.meta.dirname, '../..');
const serverPath = path.resolve(rootPath, 'apps/server');
const distributionPath = path.resolve(serverPath, 'dist');
const s3Path = path.resolve(distributionPath, 's3');

if (!existsSync(s3Path)) {
  mkdirSync(s3Path, {recursive: true});
}

const output = createWriteStream(path.join(s3Path, 'ebs.zip'));
const archive = archiver('zip');

archive.file(path.join(rootPath, '.env.defaults'), {name: '.env.defaults'});
archive.file(path.join(serverPath, 'Procfile'), {name: 'Procfile'});
archive.glob('**/*', {
  cwd: distributionPath,
  ignore: ['s3/**', '.ebextensions/**'],
});
archive.directory(path.join(serverPath, '.ebextensions'), '.ebextensions');
archive.directory(path.join(serverPath, '.platform'), '.platform');

archive.pipe(output);
archive.finalize();
