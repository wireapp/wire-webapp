import {describe, expect, it, vi} from 'vitest';

import {streamArchiveOverPort} from './streamArchiveToBrowser';

function setUp(): {
  transfer: Promise<void>;
  command: (message: string) => void;
  exchange: (message: string) => Promise<unknown>;
  launch: ReturnType<typeof vi.fn>;
  openArchive: ReturnType<typeof vi.fn<() => Promise<ReadableStream<Uint8Array>>>>;
  cancel: ReturnType<typeof vi.fn>;
  abort: AbortController;
  close: () => void;
} {
  const channel = new MessageChannel();
  const abort = new AbortController();
  const launch = vi.fn();
  const cancel = vi.fn();
  const openArchive = vi.fn(async () => {
    const chunks = [new Uint8Array([1, 2]), new Uint8Array([3])];
    return new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          const bytes = chunks.shift();
          if (bytes) {
            controller.enqueue(bytes);
          } else {
            controller.close();
          }
        },
        cancel,
      },
      {highWaterMark: 0},
    );
  });
  const transfer = streamArchiveOverPort({port: channel.port1, signal: abort.signal, launch, openArchive});
  const command = (message: string): void => {
    return channel.port2.postMessage(message);
  };
  const exchange = (message: string): Promise<unknown> => {
    return new Promise<unknown>(resolve => {
      channel.port2.onmessage = event => {
        return resolve(event.data);
      };
      command(message);
    });
  };
  return {
    transfer,
    command,
    exchange,
    launch,
    openArchive,
    cancel,
    abort,
    close: () => {
      return channel.port2.close();
    },
  };
}

describe('Cells ZIP browser handoff', () => {
  it('opens the archive on first demand and waits for the worker to finish', async () => {
    const {transfer, command, exchange, launch, openArchive, close} = setUp();
    const finished = vi.fn();
    const completed = transfer.then(finished);
    try {
      command('ready');
      await vi.waitFor(() => {
        return expect(launch).toHaveBeenCalledOnce();
      });
      expect(openArchive).not.toHaveBeenCalled();
      const first = (await exchange('pull')) as {type: string; bytes: Uint8Array};
      const second = (await exchange('pull')) as {type: string; bytes: Uint8Array};
      expect({type: first.type, bytes: [...first.bytes]}).toEqual({type: 'chunk', bytes: [1, 2]});
      expect({type: second.type, bytes: [...second.bytes]}).toEqual({type: 'chunk', bytes: [3]});
      expect(await exchange('pull')).toEqual({type: 'eof'});
      expect(openArchive).toHaveBeenCalledOnce();
      expect(finished).not.toHaveBeenCalled();
      command('end');
      await completed;
      expect(finished).toHaveBeenCalledOnce();
    } finally {
      close();
    }
  });

  it('does not open the archive when the worker rejects the handoff', async () => {
    const {transfer, command, launch, openArchive, close} = setUp();
    try {
      command('error');
      await expect(transfer).rejects.toThrow();
      expect(launch).not.toHaveBeenCalled();
      expect(openArchive).not.toHaveBeenCalled();
    } finally {
      close();
    }
  });

  it('cancels the source when the browser stops consuming bytes', async () => {
    const {transfer, command, exchange, cancel, close} = setUp();
    try {
      command('ready');
      await exchange('pull');
      command('error');
      await expect(transfer).rejects.toThrow();
      expect(cancel).toHaveBeenCalledOnce();
    } finally {
      close();
    }
  });

  it('rejects source errors instead of sending a successful end of file', async () => {
    const {transfer, command, exchange, openArchive, close} = setUp();
    const error = new Error('Archive request failed');
    openArchive.mockRejectedValueOnce(error);
    try {
      command('ready');
      const message = exchange('pull');
      await expect(transfer).rejects.toBe(error);
      expect(await message).toBe('cancel');
    } finally {
      close();
    }
  });

  it('notifies the worker and cancels the source when the page aborts', async () => {
    const {transfer, command, exchange, cancel, abort, close} = setUp();
    try {
      command('ready');
      await exchange('pull');
      abort.abort();
      await expect(transfer).rejects.toMatchObject({name: 'AbortError'});
      expect(cancel).toHaveBeenCalledOnce();
    } finally {
      close();
    }
  });
});
