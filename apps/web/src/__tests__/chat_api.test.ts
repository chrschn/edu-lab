import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchChatAvailable } from '../chat/chat_api.js';

const fetchMock = vi.fn<typeof fetch>();

function initResponse(enabled: boolean, access = 'anonymous'): Response {
  return new Response(JSON.stringify({ chat: { enabled, access } }), { status: 200 });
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
  it('tells when the chat is only for logged-in users', async () => {
    fetchMock.mockResolvedValueOnce(initResponse(true, 'login'));
    await expect(fetchChatAvailable()).resolves.toBe('login');
  });

  it('reads the chat flag from the server', async () => {
    fetchMock.mockResolvedValueOnce(initResponse(true));
    await expect(fetchChatAvailable()).resolves.toBe('anonymous');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries while the server is unreachable', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response('', { status: 502 }))
      .mockResolvedValueOnce(initResponse(true));
    const available = fetchChatAvailable();
    await vi.runAllTimersAsync();
    await expect(available).resolves.toBe('anonymous');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('gives up after the last retry', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(new Response('', { status: 503 })));
    const available = fetchChatAvailable();
    await vi.runAllTimersAsync();
    await expect(available).resolves.toBe(null);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('does not retry an answer from the server', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(fetchChatAvailable()).resolves.toBe(null);
    fetchMock.mockResolvedValueOnce(initResponse(false));
    await expect(fetchChatAvailable()).resolves.toBe(null);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
