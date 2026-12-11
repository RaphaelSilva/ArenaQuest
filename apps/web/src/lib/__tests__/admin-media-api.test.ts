import { describe, it, expect, vi } from 'vitest';
import { createAdminMediaApi } from '../admin-media-api';
import type { HttpTransport } from '../api-client';

function makeResponse(jsonData: unknown = {}, overrides: Partial<Response> = {}): Response {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve(jsonData),
    ...overrides,
  } as unknown as Response;
}

const PATH = '/admin/topics/topic-1/media/media-1/finalize';

describe('createAdminMediaApi — finalize', () => {
  it('sends no body when no duration is given, exactly as before', async () => {
    const http = vi.fn().mockResolvedValue(makeResponse({ id: 'media-1' }));
    const api = createAdminMediaApi(http as unknown as HttpTransport);

    await api.finalize('topic-1', 'media-1');
    await api.finalize('topic-1', 'media-1', {});

    expect(http.mock.calls).toEqual([
      ['POST', PATH],
      ['POST', PATH],
    ]);
  });

  it('sends durationSeconds when given', async () => {
    const http = vi.fn().mockResolvedValue(makeResponse({ id: 'media-1', durationSeconds: 754 }));
    const api = createAdminMediaApi(http as unknown as HttpTransport);

    const media = await api.finalize('topic-1', 'media-1', { durationSeconds: 754 });

    expect(http).toHaveBeenCalledWith('POST', PATH, {
      body: JSON.stringify({ durationSeconds: 754 }),
    });
    expect(media.durationSeconds).toBe(754);
  });

  it('still surfaces the server detail on a rejection', async () => {
    const http = vi.fn().mockResolvedValue(
      makeResponse({ error: 'BadRequest', detail: 'nope' }, { ok: false, status: 400 }),
    );
    const api = createAdminMediaApi(http as unknown as HttpTransport);

    await expect(api.finalize('topic-1', 'media-1', { durationSeconds: 754 })).rejects.toThrow('nope');
  });
});
