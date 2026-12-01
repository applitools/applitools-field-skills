// @ts-check
// Close the run's Eyes batch. The eyes-playwright fixture keeps batches open, so without this every
// run would wait for the server's timeout.
export default async function globalTeardown() {
  const id = process.env.FIGMA_BATCH_ID;
  const key = process.env.APPLITOOLS_API_KEY;
  if (!id || !key) return;
  const server = (process.env.APPLITOOLS_SERVER_URL ?? 'https://eyesapi.applitools.com').replace(/\/$/, '');
  const res = await fetch(`${server}/api/sessions/batches/${encodeURIComponent(id)}/close/bypointerid`, {
    method: 'DELETE',
    headers: { 'X-Eyes-Api-Key': key },
  });
  if (!res.ok && res.status !== 404) console.warn(`[figma] batch close returned HTTP ${res.status}`);
}
