async function smoke(baseUrl) {
  const root = URL.parse('/', baseUrl);
  if (!root || !['http:', 'https:'].includes(root.protocol)) {
    throw new Error('An HTTP(S) URL is required: pnpm run test:smoke "$PREVIEW_URL"');
  }
  const response = await fetch(root, { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
  await response.body?.cancel();
  if (response.status !== 200) throw new Error(`HTTP ${response.status} for /`);
}

if (import.meta.main) {
  try {
    await smoke(process.argv[2]);
    console.log('Smoke passed: HTTP 200 for /');
  } catch (error) {
    const code = error.cause?.code;
    console.error(code ? `${error.message} (${code})` : error.message);
    process.exitCode = 1;
  }
}
