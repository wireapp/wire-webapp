import {describe, expect, it, vi} from 'vitest';
import {createFireAndForgetInvoker} from '@enormora/fire-and-forget';

import {startGuestCleanup} from './guestCleanup';

describe('startGuestCleanup', () => {
  it('starts guest room leaving and database deletion independently and reports failures', async () => {
    const leaveGuestRoomError = new Error('Unable to leave guest room');
    const reportError = vi.fn();
    const fireAndForgetInvoker = createFireAndForgetInvoker({reportError});
    const {promise: pendingLeaveGuestRoom, reject: rejectLeaveGuestRoom} = Promise.withResolvers<void>();
    const leaveGuestRoom = vi.fn(() => {
      return pendingLeaveGuestRoom;
    });
    const deleteDatabase = vi.fn().mockResolvedValue(undefined);

    startGuestCleanup({fireAndForgetInvoker, leaveGuestRoom, deleteDatabase});

    expect(leaveGuestRoom).toHaveBeenCalledTimes(1);
    expect(deleteDatabase).toHaveBeenCalledTimes(1);

    rejectLeaveGuestRoom(leaveGuestRoomError);

    await fireAndForgetInvoker.waitUntilAllSettled();

    expect(reportError.mock.calls).toEqual([[leaveGuestRoomError]]);
    expect(deleteDatabase).toHaveBeenCalledTimes(1);
  });
});
