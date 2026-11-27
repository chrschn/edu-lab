import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchChatAvailable } from '../chat/chat_api.js';

const fetchMock = vi.fn<typeof fetch>();

function initResponse(enabled: boolean): Response {
  return new Response(JSON.stringify({ chat: { enabled } }), { status: 200 });
}

beforeEach(() => {
  vi.useFakeTimers();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('fetchChatAvailable', () => {
  it('reads the chat flag from the server', async () => {
    fetchMock.mockResolvedValueOnce(initResponse(true));
    await expect(fetchChatAvailable()).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries while the server is unreachable', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('', { status: 502 }))
      .mockResolvedValueOnce(initResponse(true));
    const available = fetchChatAvailable();
    await vi.runAllTimersAsync();
    await expect(available).resolves.toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('gives up after the last retry', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response('', { status: 503 })));
    const available = fetchChatAvailable();
    await vi.runAllTimersAsync();
    await expect(available).resolves.toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('does not retry an answer from the server', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(fetchChatAvailable()).resolves.toBe(false);
    fetchMock.mockResolvedValueOnce(initResponse(false));
    await expect(fetchChatAvailable()).resolves.toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
