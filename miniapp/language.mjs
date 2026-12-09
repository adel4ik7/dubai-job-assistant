// Uses the verified Telegram owner, never a client-supplied user ID.
export async function languageApi(request, env, {signed, limit, body, json, now}) {
  const {owner} = await signed(request, env);
  await limit('language:' + owner, 30);
  if (request.method === 'GET') {
    const row = await env.JOBS.prepare('SELECT language FROM job_languages WHERE owner=?').bind(owner).first();
    return json({language: row?.language ?? null});
  }
  if (request.method === 'POST') {
    const value = JSON.parse(await body(request, 128));
    if (!value || Array.isArray(value) || Object.keys(value).join() !== 'language' || !['ru', 'en'].includes(value.language)) {
      return json({error: 'input'}, 400);
    }
    await env.JOBS.prepare('INSERT INTO job_languages VALUES (?,?,?) ON CONFLICT(owner) DO UPDATE SET language=excluded.language,updated_at=excluded.updated_at')
      .bind(owner, value.language, now()).run();
    return json({language: value.language});
  }
  return json({error: 'method'}, 405);
}
