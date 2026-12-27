import { getStore } from '@netlify/blobs';

const ADMIN_KEY = 'fz18z';

const STORE = 'xunji_leaderboard';
const KEY = 'entries';
const MAX_ROWS = 500;

const CORS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'no-store'
};
const ok = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: CORS });

export default async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('', {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type,x-admin-key'
      }
    });
  }

  const store = getStore(STORE);
  try {
    if (req.method === 'GET' || req.method === 'HEAD') {
      const rows = await store.get(KEY, { type: 'json' }) || [];
      return ok({ rows: Array.isArray(rows) ? rows : [] });
    }

    if (req.method === 'POST') {
      let row;
      try { row = await req.json(); } catch { return ok({ error: '无效的请求体' }, 400); }
      if (!row || typeof row.name !== 'string') return ok({ error: '缺少必要字段' }, 400);

      const clean = {
        name: String(row.name).slice(0, 12),
        score: Math.max(0, Math.min(100000, Number(row.score) || 0)),
        coins: Math.max(0, Math.min(1000, Number(row.coins) || 0)),
        time: Math.max(0, Math.min(120, Number(row.time) || 0)),
        hits: Math.max(0, Math.min(10000, Number(row.hits) || 0)),
        levelKey: String(row.levelKey || '其他').trim().slice(0, 60),
        level: String(row.level || row.levelKey || '其他').trim().slice(0, 60),
        date: Number(row.date) || Date.now()
      };

      for (let i = 0; i < 6; i++) {
        const entry = await store.getWithMetadata(KEY, { type: 'json' });
        const rows = Array.isArray(entry?.data) ? entry.data.slice() : [];
        const norm = v => String(v || '').trim();

        const idx = rows.findIndex(r =>
          r.name === clean.name &&
          norm(r.levelKey || r.level) === norm(clean.levelKey)
        );

        let result;
        if (idx < 0) {
          rows.push(clean);
          result = 'new';
        } else {
          const old = rows[idx];
          const better = clean.score > old.score ||
            (clean.score === old.score && clean.time < old.time);
          if (better) {
            rows[idx] = clean;
            result = 'improved';
          } else {
            return ok({ ok: true, result: 'kept' });
          }
        }

        rows.sort((a, b) => b.score - a.score || a.time - b.time);
        const trimmed = rows.slice(0, MAX_ROWS);

        try {
          const res = await store.setJSON(
            KEY,
            trimmed,
            entry?.etag ? { onlyIfMatch: entry.etag } : {}
          );
          if (res?.modified !== false) return ok({ ok: true, result });
        } catch (conflict) {}
      }

      return ok({ error: '提交繁忙，请重试' }, 503);
    }

    if (req.method === 'DELETE') {
      const key = req.headers.get('x-admin-key') || '';
      if (key !== ADMIN_KEY) return ok({ error: '口令错误' }, 403);
      await store.delete(KEY);
      return ok({ ok: true });
    }

    return ok({ error: '不支持的请求方式' }, 405);
  } catch (e) {
    return ok({ error: '服务器错误：' + (e?.message || e) }, 500);
  }
};