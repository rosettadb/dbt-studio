import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

// Where the Hub's products are published. Nothing is downloaded from
// anywhere else, whatever a product says.
const DOWNLOAD_HOSTS = [
  'github.com',
  'raw.githubusercontent.com',
  'huggingface.co',
];

/** Downloads a file of a product. */
export const download = async (url: string): Promise<Response> => {
  const { protocol, hostname } = new URL(url);
  if (protocol !== 'https:' || !DOWNLOAD_HOSTS.includes(hostname)) {
    throw new Error(`Studio does not download products from ${hostname}.`);
  }
  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error(
      `Could not reach ${hostname}. Check your internet connection.`,
    );
  }
  if (!response.ok) {
    throw new Error(
      `The download from ${hostname} failed with error ${response.status}.`,
    );
  }
  return response;
};

/** `relativePath` in `folder`; refuses one that leads out of it. */
export const resolveInside = (folder: string, relativePath: string): string => {
  const target = path.resolve(folder, relativePath);
  if (!target.startsWith(path.resolve(folder) + path.sep)) {
    throw new Error(`The product has a file with a bad path: ${relativePath}`);
  }
  return target;
};

/** Downloads a file straight to disk: datasets can be large. */
export const downloadTo = async (
  url: string,
  target: string,
): Promise<void> => {
  const { body } = await download(url);
  await pipeline(
    Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]),
    fs.createWriteStream(target),
  );
};
