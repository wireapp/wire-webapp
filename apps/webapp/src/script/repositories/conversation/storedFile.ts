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

/** The bytes of a file, kept as bytes because the encryption at rest can't keep a Blob */
export type StoredFile = {
  bytes: Uint8Array;
  type: string;
  /** Only a File has a name */
  name?: string;
  lastModified?: number;
};

/** The bytes of `file` as a record keeps them; the encryption at rest would turn the Blob itself into `{}` */
export async function toStoredFile(file: Blob): Promise<StoredFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (file instanceof File) {
    return {bytes, type: file.type, name: file.name, lastModified: file.lastModified};
  }
  return {bytes, type: file.type};
}

function isStoredFile(fileData: unknown): fileData is StoredFile {
  return (
    typeof fileData === 'object' &&
    fileData !== null &&
    (fileData as StoredFile).bytes instanceof Uint8Array &&
    typeof (fileData as StoredFile).type === 'string'
  );
}

/**
 * The file kept on a record, or `undefined` when it has no bytes to read. A Blob that an unencrypted database kept
 * is still a file, but one that the encryption at rest turned into `{}` is as good as missing.
 */
export function fromStoredFile(fileData: unknown): Blob | undefined {
  if (fileData instanceof Blob) {
    return fileData;
  }
  if (!isStoredFile(fileData)) {
    return undefined;
  }
  const {bytes, type, name, lastModified} = fileData;
  // A copy, because a Blob part needs bytes backed by an ArrayBuffer
  const parts = [new Uint8Array(bytes)];
  return name === undefined ? new Blob(parts, {type}) : new File(parts, name, {type, lastModified});
}
