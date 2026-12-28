import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';

// Where the Hub's products are published, and where those sites send the
// download on to. Nothing is downloaded from anywhere else, whatever a
// product says.
const DOWNLOAD_HOSTS = [
  'github.com',
  'codeload.github.com',
  'raw.githubusercontent.com',
  'huggingface.co',
];
// Hugging Face sends large files from several servers of its own.
const HUGGING_FACE_SERVERS = /\.(hf|huggingface)\.co$/;

const MAX_REDIRECTS = 5;

/** Downloads a file of a product. */
export const download = async (url: string): Promise<Response> => {
  let address = new URL(url);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const { protocol, hostname } = address;
    if (
      protocol !== 'https:' ||
      !(
        DOWNLOAD_HOSTS.includes(hostname) || HUGGING_FACE_SERVERS.test(hostname)
      )
    ) {
      throw new Error(`Studio does not download products from ${hostname}.`);
    }
    let response: Response;
    try {
      // Redirects are followed here, so each address is checked first.
      // eslint-disable-next-line no-await-in-loop
      response = await fetch(address.href, { redirect: 'manual' });
    } catch {
      throw new Error(
        `Could not reach ${hostname}. Check your internet connection.`,
      );
    }
    if (response.ok) return response;
    const isRedirect = response.status >= 300 && response.status < 400;
    const location = response.headers.get('location');
    if (!isRedirect || !location) {
      throw new Error(
        `The download from ${hostname} failed with error ${response.status}.`,
      );
    }
    address = new URL(location, address);
  }
  throw new Error(`The download from ${url} has too many redirects.`);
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
