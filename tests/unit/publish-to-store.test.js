import { beforeEach, describe, expect, test } from 'vitest';
import { publishToStore } from '../../scripts/publish-to-store.js';

const STORE = 'https://chromewebstore.googleapis.com';
const ITEM = 'v2/publishers/publisher/items/extension';
const UPLOAD = `POST ${STORE}/upload/${ITEM}:upload`;
const STATUS = `GET ${STORE}/${ITEM}:fetchStatus`;
const PUBLISH = `POST ${STORE}/${ITEM}:publish`;

const zip = new TextEncoder().encode('the zip');
const store = { token: 'token', publisherId: 'publisher', extensionId: 'extension', checkEvery: 0 };

let answers;
let requests;

beforeEach(() => {
  requests = [];
  answers = {
    [UPLOAD]: [{ uploadState: 'SUCCEEDED' }],
    [STATUS]: [],
    [PUBLISH]: [{ state: 'PENDING_REVIEW' }],
  };

  fetch.mockImplementation(async (url, { method, headers, body }) => {
    const name = `${method} ${url}`;
    requests.push({ name, body, authorization: headers.Authorization });
    // The last answer repeats, like a store that stays in one state
    const answer = answers[name].length > 1 ? answers[name].shift() : answers[name][0];
    return { ok: true, status: 200, text: async () => JSON.stringify(answer), ...answer.failure };
  });
});

const called = () => requests.map((request) => request.name);

describe('Sending a release to the Chrome Web Store', () => {
  test('uploads the zip, then submits it for review', async () => {
    await expect(publishToStore(zip, store)).resolves.toBe('PENDING_REVIEW');

    expect(called()).toEqual([UPLOAD, PUBLISH]);
    expect(requests[0].body).toBe(zip);
    expect(requests.every((request) => request.authorization === 'Bearer token')).toBe(true);
  });

  test.each(['IN_PROGRESS', 'UPLOAD_IN_PROGRESS'])('waits while the upload is %s', async (state) => {
    answers[UPLOAD] = [{ uploadState: state }];
    answers[STATUS] = [{ lastAsyncUploadState: state }, { lastAsyncUploadState: 'SUCCEEDED' }];

    await publishToStore(zip, store);

    expect(called()).toEqual([UPLOAD, STATUS, STATUS, PUBLISH]);
  });

  test('submits nothing when the store turns the zip down', async () => {
    answers[UPLOAD] = [{ uploadState: 'IN_PROGRESS' }];
    answers[STATUS] = [{ lastAsyncUploadState: 'FAILED' }];

    await expect(publishToStore(zip, store)).rejects.toThrow('The upload did not finish: FAILED');
    expect(called()).not.toContain(PUBLISH);
  });

  test('gives up on an upload that never finishes', async () => {
    answers[UPLOAD] = [{ uploadState: 'IN_PROGRESS' }];
    answers[STATUS] = [{ lastAsyncUploadState: 'IN_PROGRESS' }];

    await expect(publishToStore(zip, store)).rejects.toThrow('The upload did not finish: IN_PROGRESS');
    expect(called()).not.toContain(PUBLISH);
  });

  test("shows the store's reason when a request fails", async () => {
    const failure = { ok: false, status: 400, text: async () => 'The version is not higher' };
    answers[UPLOAD] = [{ failure }];

    await expect(publishToStore(zip, store)).rejects.toThrow(/400: The version is not higher/);
    expect(called()).toEqual([UPLOAD]);
  });
});
