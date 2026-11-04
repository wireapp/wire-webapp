import {type Request, type Response} from 'express';
import {StatusCodes as HTTP_STATUS} from 'http-status-codes';
import {Maybe} from 'true-myth';

import {
  createJoinConversationRedirectUrl,
  redirectToJoinConversation,
  createJoinMeetingRedirectUrl,
  redirectToJoinMeeting,
} from './redirectRoutes';
import {describe, expect, it} from 'vitest';

type JoinRedirectResponse = {
  readonly response: Response;
  readonly redirectCalls: {readonly statusCode: number; readonly url: string}[];
  readonly sentStatusCodes: number[];
};

function createJoinRedirectResponse(): JoinRedirectResponse {
  const redirectCalls: {readonly statusCode: number; readonly url: string}[] = [];
  const sentStatusCodes: number[] = [];
  const response = {
    redirect(statusCode: number, url: string): Response {
      redirectCalls.push({statusCode, url});

      return response as unknown as Response;
    },
    sendStatus(statusCode: number): Response {
      sentStatusCodes.push(statusCode);

      return response as unknown as Response;
    },
  } as unknown as Response;

  return {
    response,
    redirectCalls,
    sentStatusCodes,
  };
}

function createJoinRedirectRequest(query: Request['query']): Request {
  return {
    query,
  } as unknown as Request;
}

describe('RedirectRoutes join redirect', () => {
  it('creates a redirect URL with join key, join code and join conversation hash', () => {
    const redirectUrl = createJoinConversationRedirectUrl({
      key: 'conversation-key',
      code: 'conversation-code',
    });

    expect(redirectUrl).toStrictEqual(
      Maybe.just('/auth/?join_key=conversation-key&join_code=conversation-code#/join-conversation'),
    );
  });

  it('keeps an encoded ampersand inside the join key value', () => {
    const originalJoinKey = 'safe&destination_url=https://example.invalid#/custom-env-redirect';
    const redirectUrl = createJoinConversationRedirectUrl({
      key: originalJoinKey,
      code: 'code',
    });

    const parsedRedirectUrl = new URL(redirectUrl.unwrapOr(''), 'https://app.wire.com');

    expect(parsedRedirectUrl.searchParams.get('destination_url')).toBeNull();
    expect(parsedRedirectUrl.searchParams.get('join_key')).toBe(originalJoinKey);
    expect(parsedRedirectUrl.searchParams.get('join_code')).toBe('code');
    expect(parsedRedirectUrl.hash).toBe('#/join-conversation');
  });

  it.each([
    {key: 'safe#/custom-env-redirect', code: 'code'},
    {key: 'key', code: 'safe#/custom-env-redirect'},
  ])('keeps an encoded hash inside the join query value', query => {
    const redirectUrl = createJoinConversationRedirectUrl(query);

    const parsedRedirectUrl = new URL(redirectUrl.unwrapOr(''), 'https://app.wire.com');

    expect(parsedRedirectUrl.searchParams.get('join_key')).toBe(query.key);
    expect(parsedRedirectUrl.searchParams.get('join_code')).toBe(query.code);
    expect(parsedRedirectUrl.hash).toBe('#/join-conversation');
  });

  it.each([
    {query: {code: 'code'}, description: 'missing key'},
    {query: {key: 'key'}, description: 'missing code'},
    {query: {key: ['first-key', 'second-key'], code: 'code'}, description: 'repeated key'},
    {query: {key: 'key', code: ['first-code', 'second-code']}, description: 'repeated code'},
  ])('returns HTTP 400 for $description', ({query}) => {
    const {response, redirectCalls, sentStatusCodes} = createJoinRedirectResponse();
    const request = createJoinRedirectRequest(query);

    redirectToJoinConversation(request, response);

    expect(sentStatusCodes).toStrictEqual([HTTP_STATUS.BAD_REQUEST]);
    expect(redirectCalls).toStrictEqual([]);
  });

  it('redirects valid join query parameters with HTTP 302', () => {
    const {response, redirectCalls, sentStatusCodes} = createJoinRedirectResponse();
    const request = createJoinRedirectRequest({
      key: 'key',
      code: 'code',
    });

    redirectToJoinConversation(request, response);

    expect(redirectCalls).toStrictEqual([
      {
        statusCode: HTTP_STATUS.MOVED_TEMPORARILY,
        url: '/auth/?join_key=key&join_code=code#/join-conversation',
      },
    ]);
    expect(sentStatusCodes).toStrictEqual([]);
  });
});

describe('meeting join redirect', () => {
  it('preserves meeting credentials and password in the existing auth join flow', () => {
    const value = createJoinMeetingRedirectUrl({
      domain: 'example.com',
      key: 'key&other=unsafe',
      code: 'code#fragment',
      password: 'secret',
    }).unwrapOr('');
    const url = new URL(value, 'https://app.example.com');
    expect(url.pathname).toBe('/auth/');
    expect(url.hash).toBe('#/join-meeting');
    expect(url.searchParams.get('meeting_domain')).toBe('example.com');
    expect(url.searchParams.get('meeting_key')).toBe('key&other=unsafe');
    expect(url.searchParams.get('meeting_code')).toBe('code#fragment');
    expect(url.searchParams.get('meeting_password')).toBe('secret');
    expect(url.searchParams.get('join_key')).toBeNull();
    expect(url.searchParams.get('other')).toBeNull();
  });
  it.each([
    {key: 'key', code: 'code'},
    {domain: 'example.com', code: 'code'},
    {domain: 'example.com', key: 'key'},
    {domain: ['a', 'b'], key: 'key', code: 'code'},
    {domain: 'example.com', key: {}, code: 'code'},
    {domain: 'example.com', key: 'key', code: ['a', 'b']},
    {domain: 'example.com', key: 'key', code: 'code', password: ['a', 'b']},
  ])('rejects malformed meeting queries: %j', query => {
    const {response, sendStatus, redirect} = createJoinRedirectResponse();
    redirectToJoinMeeting(createJoinRedirectRequest(query), response);
    expect(sendStatus).toHaveBeenCalledWith(400);
    expect(redirect).not.toHaveBeenCalled();
  });
  it('redirects valid meeting URLs with HTTP 302', () => {
    const {response, redirect} = createJoinRedirectResponse();
    redirectToJoinMeeting(createJoinRedirectRequest({domain: 'example.com', key: 'key', code: 'code'}), response);
    expect(redirect).toHaveBeenCalledWith(
      302,
      '/auth/?meeting_domain=example.com&meeting_key=key&meeting_code=code#/join-meeting',
    );
  });
});
