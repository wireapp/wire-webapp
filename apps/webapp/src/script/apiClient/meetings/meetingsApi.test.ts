/*
 * Wire
 * Copyright (C) 2026 Wire Swiss GmbH
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see http://www.gnu.org/licenses/.
 *
 */

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

import {nodePlatform} from '../shims/node/platform';

import {createFireAndForgetInvoker, type FireAndForgetInvoker} from '@enormora/fire-and-forget';
import {ZodError} from 'zod';

import {APIClient} from '../apiClient';
import {Config, MINIMUM_API_VERSION} from '../config';
import {MeetingRecurrenceFrequency} from './meetingRecurrence';

const reportedDetachedErrors: unknown[] = [];
const fireAndForgetInvokerForTest = createFireAndForgetInvoker({
  reportError(error: unknown) {
    reportedDetachedErrors.push(error);
  },
});

describe('MeetingsAPI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await fireAndForgetInvokerForTest.waitUntilAllSettled();
    expect(reportedDetachedErrors.splice(0)).toEqual([]);
  });

  const testConfig: Config & {readonly fireAndForgetInvoker: FireAndForgetInvoker} = {
    urls: {rest: 'https://test.zinfra.io', ws: '', name: 'test'},
    fireAndForgetInvoker: fireAndForgetInvokerForTest,
  };

  const validMeeting = {
    created_at: '2026-06-15T09:00:00.000Z',
    updated_at: '2026-06-15T09:00:00.000Z',
    start_time: '2026-06-16T10:00:00.000Z',
    end_time: '2026-06-16T11:00:00.000Z',
    has_password: false,
    invited_emails: [],
    title: 'Weekly sync',
    type: 'scheduled',
    qualified_conversation: {id: 'conversation-id', domain: 'example.com'},
    qualified_creator: {id: 'creator-id', domain: 'example.com'},
    qualified_id: {id: 'meeting-id', domain: 'example.com'},
    link: 'https://wire.example/meeting/',
    tzid: 'Europe/Berlin',
    recurrence: {frequency: MeetingRecurrenceFrequency.WEEKLY},
  };

  const validMeetingWithConversation = {
    ...validMeeting,
    conversation: {
      qualified_id: validMeeting.qualified_conversation,
      creator: validMeeting.qualified_creator.id,
      type: 0,
      name: validMeeting.title,
      group_conv_type: 'meeting',
      protocol: 'mls',
      group_id: 'group-id',
      epoch: 0,
      cells_state: 'ready',
      access: ['invite', 'private'],
      access_role: 'activated',
      members: {
        self: {
          id: validMeeting.qualified_creator.id,
          conversation_role: 'wire_admin',
          hidden: false,
          hidden_ref: null,
          otr_archived: false,
          otr_archived_ref: null,
          otr_muted_ref: null,
          otr_muted_status: null,
          service: null,
          status_ref: '0.0',
          status_time: '1970-01-01T00:00:00.000Z',
        },
        others: [],
      },
    },
  };

  it('sends meeting requests through the versioned HTTP client', async () => {
    using client = new APIClient({...testConfig, platform: nodePlatform});

    vi.spyOn(client.transport.http, 'sendRequest').mockResolvedValue({
      data: {supported: [MINIMUM_API_VERSION, 19], domain: 'test.zinfra.io'},
    } as never);

    await client.useVersion(MINIMUM_API_VERSION, 19);

    const sendJSONSpy = vi.spyOn(client.transport.http, 'sendJSON').mockResolvedValue({data: []} as never);

    await client.api.meetings.getMeetingsList();

    expect(client.transport.http.getBaseUrl()).toBe('https://test.zinfra.io/v19');
    expect(sendJSONSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'get',
        url: '/meetings/list',
      }),
    );
  });

  it('throws when meeting responses fail schema validation', async () => {
    using client = new APIClient({...testConfig, platform: nodePlatform});

    vi.spyOn(client.transport.http, 'sendRequest').mockResolvedValue({
      data: {supported: [MINIMUM_API_VERSION, 19], domain: 'test.zinfra.io'},
    } as never);

    await client.useVersion(MINIMUM_API_VERSION, 19);

    vi.spyOn(client.transport.http, 'sendJSON').mockResolvedValue({data: [{title: 'invalid'}]} as never);

    await expect(client.api.meetings.getMeetingsList()).rejects.toBeInstanceOf(ZodError);
  });

  it('returns parsed meeting responses for valid payloads', async () => {
    using client = new APIClient({...testConfig, platform: nodePlatform});

    vi.spyOn(client.transport.http, 'sendRequest').mockResolvedValue({
      data: {supported: [MINIMUM_API_VERSION, 19], domain: 'test.zinfra.io'},
    } as never);

    await client.useVersion(MINIMUM_API_VERSION, 19);

    vi.spyOn(client.transport.http, 'sendJSON').mockResolvedValue({data: validMeeting} as never);

    const meeting = await client.api.meetings.getMeeting({id: 'meeting-id', domain: 'example.com'});

    expect(meeting).toEqual(validMeeting);
  });

  it('returns parsed create meeting responses with embedded conversation', async () => {
    using client = new APIClient({...testConfig, platform: nodePlatform});

    vi.spyOn(client.transport.http, 'sendRequest').mockResolvedValue({
      data: {supported: [MINIMUM_API_VERSION, 19], domain: 'test.zinfra.io'},
    } as never);

    await client.useVersion(MINIMUM_API_VERSION, 19);

    const sendJSONSpy = vi.spyOn(client.transport.http, 'sendJSON').mockResolvedValue({
      data: validMeetingWithConversation,
    } as never);

    const meeting = await client.api.meetings.createMeeting({
      title: validMeeting.title,
      start_time: validMeeting.start_time,
      end_time: validMeeting.end_time,
      type: 'scheduled',
      tzid: validMeeting.tzid,
    });

    expect(meeting).toEqual(validMeetingWithConversation);
    expect(sendJSONSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          title: validMeeting.title,
          start_time: validMeeting.start_time,
          end_time: validMeeting.end_time,
          type: 'scheduled',
          tzid: validMeeting.tzid,
        },
        method: 'post',
        url: '/meetings',
      }),
    );
  });

  it('returns parsed update meeting responses with embedded conversation', async () => {
    using client = new APIClient({...testConfig, platform: nodePlatform});

    vi.spyOn(client.transport.http, 'sendRequest').mockResolvedValue({
      data: {supported: [MINIMUM_API_VERSION, 19], domain: 'test.zinfra.io'},
    } as never);

    await client.useVersion(MINIMUM_API_VERSION, 19);

    vi.spyOn(client.transport.http, 'sendJSON').mockResolvedValue({data: validMeetingWithConversation} as never);

    const meeting = await client.api.meetings.updateMeeting(
      {id: 'meeting-id', domain: 'example.com'},
      {title: 'Updated title'},
    );

    expect(meeting).toEqual(validMeetingWithConversation);
    expect(client.transport.http.sendJSON).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {title: 'Updated title'},
        method: 'put',
        url: '/meetings/example.com/meeting-id',
      }),
    );
  });

  it('posts email invitation additions and removals to their respective routes', async () => {
    using client = new APIClient({...testConfig, platform: nodePlatform});
    vi.spyOn(client.transport.http, 'sendRequest').mockResolvedValue({
      data: {supported: [MINIMUM_API_VERSION, 19], domain: 'test.zinfra.io'},
    } as never);
    await client.useVersion(MINIMUM_API_VERSION, 19);
    const sendJSONSpy = vi.spyOn(client.transport.http, 'sendJSON').mockResolvedValue({data: undefined} as never);
    const id = {id: 'meeting-id', domain: 'example.com'};

    await client.api.meetings.addInvitedEmails(id, ['new@example.com']);
    await client.api.meetings.removeInvitedEmails(id, ['old@example.com']);

    expect(sendJSONSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        data: {emails: ['new@example.com']},
        method: 'post',
        url: '/meetings/example.com/meeting-id/invitations',
      }),
    );
    expect(sendJSONSpy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        data: {emails: ['old@example.com']},
        method: 'post',
        url: '/meetings/example.com/meeting-id/invitations/delete',
      }),
    );
  });

  it.each([
    ['secret-password', {password: 'secret-password'}],
    [undefined, {}],
  ])('refreshes a meeting link with the requested password payload', async (password, expectedData) => {
    using client = new APIClient({...testConfig, platform: nodePlatform});
    vi.spyOn(client.transport.http, 'sendRequest').mockResolvedValue({
      data: {supported: [MINIMUM_API_VERSION, 19], domain: 'test.zinfra.io'},
    } as never);

    await client.useVersion(MINIMUM_API_VERSION, 19);
    const sendJSONSpy = vi.spyOn(client.transport.http, 'sendJSON').mockResolvedValue({
      data: validMeetingWithConversation,
    } as never);

    await expect(
      client.api.meetings.rotateMeetingLink({id: 'meeting-id', domain: 'example.com'}, password),
    ).resolves.toEqual(validMeetingWithConversation);
    expect(sendJSONSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expectedData,
        method: 'post',
        url: '/meetings/example.com/meeting-id/link/refresh',
      }),
    );
  });

  it('rejects a refresh response without a meeting link', async () => {
    using client = new APIClient({...testConfig, platform: nodePlatform});
    vi.spyOn(client.transport.http, 'sendRequest').mockResolvedValue({
      data: {supported: [MINIMUM_API_VERSION, 19], domain: 'test.zinfra.io'},
    } as never);

    await client.useVersion(MINIMUM_API_VERSION, 19);
    vi.spyOn(client.transport.http, 'sendJSON').mockResolvedValue({
      data: {...validMeetingWithConversation, link: undefined},
    } as never);

    await expect(
      client.api.meetings.rotateMeetingLink({id: 'meeting-id', domain: 'example.com'}),
    ).rejects.toBeInstanceOf(ZodError);
  });

  it('deletes a meeting by qualified id', async () => {
    using client = new APIClient({...testConfig, platform: nodePlatform});

    vi.spyOn(client.transport.http, 'sendRequest').mockResolvedValue({
      data: {supported: [MINIMUM_API_VERSION, 19], domain: 'test.zinfra.io'},
    } as never);

    await client.useVersion(MINIMUM_API_VERSION, 19);

    const sendJSONSpy = vi.spyOn(client.transport.http, 'sendJSON').mockResolvedValue({data: undefined} as never);

    await client.api.meetings.deleteMeeting({id: 'meeting-id', domain: 'example.com'});

    expect(sendJSONSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'delete',
        url: '/meetings/example.com/meeting-id',
      }),
    );
  });

  it.each([
    [
      'createMeeting',
      async (meetings: APIClient['api']['meetings']) => {
        return meetings.createMeeting({
          title: validMeeting.title,
          start_time: validMeeting.start_time,
          end_time: validMeeting.end_time,
          type: 'scheduled',
          tzid: validMeeting.tzid,
        });
      },
      validMeetingWithConversation,
    ],
    [
      'updateMeeting',
      async (meetings: APIClient['api']['meetings']) => {
        return meetings.updateMeeting({id: 'meeting-id', domain: 'example.com'}, {title: 'Updated title'});
      },
      validMeetingWithConversation,
    ],
    [
      'deleteMeeting',
      async (meetings: APIClient['api']['meetings']) => {
        return meetings.deleteMeeting({id: 'meeting-id', domain: 'example.com'});
      },
      undefined,
    ],
    [
      'getMeetingsList',
      async (meetings: APIClient['api']['meetings']) => {
        return meetings.getMeetingsList();
      },
      [validMeeting],
    ],
    [
      'getMeeting',
      async (meetings: APIClient['api']['meetings']) => {
        return meetings.getMeeting({id: 'meeting-id', domain: 'example.com'});
      },
      validMeeting,
    ],
  ] as const)('disables infinite network retries for %s', async (_name, callMeetingsApi, responseData) => {
    using client = new APIClient({...testConfig, platform: nodePlatform});

    vi.spyOn(client.transport.http, 'sendRequest').mockResolvedValue({
      data: {supported: [MINIMUM_API_VERSION, 19], domain: 'test.zinfra.io'},
    } as never);

    await client.useVersion(MINIMUM_API_VERSION, 19);

    const sendJSONSpy = vi.spyOn(client.transport.http, 'sendJSON').mockResolvedValue({data: responseData} as never);

    await callMeetingsApi(client.api.meetings);

    expect(sendJSONSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        'axios-retry': {retries: 0},
      }),
    );
  });
});
