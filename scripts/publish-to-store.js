#!/usr/bin/env node

// Uploads a release zip to the Chrome Web Store and submits it for review.
// https://developer.chrome.com/docs/webstore/using-api

import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const MAX_CHECKS = 60;

/**
 * @param {Uint8Array} zip
 * @param {{ token: string, publisherId: string, extensionId: string, checkEvery?: number }} store
 * @returns {Promise<string>} The item's state, such as PENDING_REVIEW
 */
export async function publishToStore(zip, { token, publisherId, extensionId, checkEvery = 5000 }) {
  const item = `v2/publishers/${publisherId}/items/${extensionId}`;

  async function call(method, path, body) {
    const response = await fetch(`https://chromewebstore.googleapis.com/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}` },
      body,
    });
    const answer = await response.text();
    if (!response.ok) {
      throw new Error(`${path} answered ${response.status}: ${answer}`);
    }
    return JSON.parse(answer);
  }

  let { uploadState } = await call('POST', `upload/${item}:upload`, zip);

  // Google's docs call this both IN_PROGRESS and UPLOAD_IN_PROGRESS
  for (let checks = 0; uploadState?.endsWith('IN_PROGRESS') && checks < MAX_CHECKS; checks++) {
    await wait(checkEvery);
    uploadState = (await call('GET', `${item}:fetchStatus`)).lastAsyncUploadState;
  }

  if (uploadState !== 'SUCCEEDED') {
    throw new Error(`The upload did not finish: ${uploadState}`);
  }

  return (await call('POST', `${item}:publish`)).state;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { CHROME_ACCESS_TOKEN, CHROME_PUBLISHER_ID, CHROME_EXTENSION_ID } = process.env;
  const state = await publishToStore(await readFile(process.argv[2]), {
    token: CHROME_ACCESS_TOKEN,
    publisherId: CHROME_PUBLISHER_ID,
    extensionId: CHROME_EXTENSION_ID,
  });
  console.log(`Submitted to the Chrome Web Store: ${state}`);
}
