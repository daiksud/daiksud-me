import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { GetObjectCommand, ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';

function createClient() {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY } = process.env;
  if (!/^[a-f0-9]{32}$/i.test(R2_ACCOUNT_ID ?? '') || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY) {
    throw new Error('R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY are required');
  }
  return new S3Client({
    region: 'auto', endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`, forcePathStyle: true,
    credentials: { accessKeyId: R2_ACCESS_KEY_ID, secretAccessKey: R2_SECRET_ACCESS_KEY },
    maxAttempts: 3, requestHandler: { connectionTimeout: 10_000, socketTimeout: 30_000 },
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

async function readObject(client, bucket, stream, object, onRow) {
  function accept(line) {
    if (!line.trim()) return;
    const row = JSON.parse(line);
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Expected a Logpush record');
    onRow(stream, row);
  }

  try {
    const { Body, ContentLength } = await client.send(new GetObjectCommand({
      Bucket: bucket, Key: object.Key, IfMatch: object.ETag,
    }));
    await pipeline(Body, async function* (chunks) {
      let size = 0;
      for await (const bytes of chunks) {
        size += bytes.byteLength;
        yield bytes;
      }
      if ((object.Size !== undefined && size !== object.Size) || (ContentLength !== undefined && size !== ContentLength)) {
        throw new Error('Truncated R2 object');
      }
    }, createGunzip(), async (chunks) => {
      const decoder = new TextDecoder('utf-8', { fatal: true });
      let remaining = '';
      for await (const bytes of chunks) {
        const lines = (remaining + decoder.decode(bytes, { stream: true })).split('\n');
        remaining = lines.pop();
        for (const line of lines) accept(line);
      }
      accept(remaining + decoder.decode());
    });
  } catch {
    // SDK, parser and callback errors may contain a raw record, a private object key or a URL.
    throw new Error(`Unable to read a complete ${stream} Logpush batch from R2`);
  }
}

async function readPrefix(client, bucket, stream, onRow) {
  const prefix = `${stream}/`;
  const seen = new Map();
  const tokens = new Set();
  let token;
  do {
    let page;
    try {
      page = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
    } catch {
      throw new Error(`Unable to list the ${stream} Logpush prefix in R2`);
    }
    if (typeof page?.IsTruncated !== 'boolean' || (page.Contents !== undefined && !Array.isArray(page.Contents))) {
      throw new Error(`Incomplete R2 listing for ${stream}`);
    }
    const entries = page.Contents ?? [];
    if (page.KeyCount !== undefined && page.KeyCount !== entries.length) throw new Error(`Incomplete R2 listing for ${stream}`);
    token = page.IsTruncated ? page.NextContinuationToken : undefined;
    if (page.IsTruncated && (typeof token !== 'string' || !token || tokens.has(token))) {
      throw new Error(`Invalid R2 pagination for ${stream}`);
    }
    if (token) tokens.add(token);

    const objects = [];
    for (const object of entries) {
      const key = object?.Key;
      if (typeof key !== 'string' || !key.startsWith(prefix)) throw new Error(`Unexpected R2 key in ${stream}`);
      const name = key.split('/').at(-1);
      if ((!name && object.Size === 0) || name === 'test.txt.gz' || /^ownership-challenge-[\w-]+\.txt$/.test(name)) continue;
      if (!name.endsWith('.log.gz')) throw new Error(`Unknown Logpush object format in ${stream}`);
      if (seen.has(key)) {
        if (seen.get(key) !== object.ETag) throw new Error(`A ${stream} Logpush object changed during the listing`);
        continue;
      }
      seen.set(key, object.ETag);
      objects.push(object);
    }

    // Wait for all in-flight bodies before returning an error to the archive writer.
    const parallel = 8;
    for (let i = 0; i < objects.length; i += parallel) {
      const batch = await Promise.allSettled(objects.slice(i, i + parallel).map((object) => readObject(client, bucket, stream, object, onRow)));
      const failure = batch.find((result) => result.status === 'rejected');
      if (failure) throw failure.reason;
    }
  } while (token);
}

export async function readR2Logs({ onRow, client, bucket = process.env.R2_BUCKET_NAME }) {
  if (!bucket) throw new Error('R2_BUCKET_NAME is required');
  const connection = client ?? createClient();
  try {
    for (const stream of ['traffic', 'pages']) {
      await readPrefix(connection, bucket, stream, onRow);
    }
  } finally {
    if (!client) connection.destroy();
  }
}
