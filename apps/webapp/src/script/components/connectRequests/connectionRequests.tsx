/*
 * Wire
 * Copyright (C) 2022 Wire Swiss GmbH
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

import {useEffect, useRef, type FunctionComponent} from 'react';

import {isNullOrUndefined} from '@sindresorhus/is';
import {container} from 'tsyringe';

import {SidebarTabs, useSidebarStore} from '../../page/leftSidebar/panels/conversations/useSidebarStore';
import {useApplicationContext} from '../../page/rootProvider';
import {useAppMainState, ViewType} from '../../page/state';
import {User} from '../../repositories/entity/user/user';
import {TeamState} from '../../repositories/team/teamState';
import {UserState} from '../../repositories/user/userState';
import {Button, ButtonVariant} from '../../uiKit/inputs/button/button';
import {IconButton, IconButtonVariant} from '../../uiKit/inputs/iconButton/iconButton';
import {useMatchMedia} from '../../uiKit/layout/matchMedia/matchMedia';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {Avatar, AVATAR_SIZE} from '../avatar/avatar';
import {UserClassifiedBar} from '../classifiedBar/classifiedBar';
import {UnverifiedUserWarning} from '../modals/userModal/userModal';
import {UserName} from '../userName/userName';

interface ConnectRequestsProps {
  readonly userState: UserState;
  readonly teamState: TeamState;
}

export const ConnectRequests: FunctionComponent<ConnectRequestsProps> = ({
  userState = container.resolve(UserState),
  teamState = container.resolve(TeamState),
}: ConnectRequestsProps) => {
  const connectRequestsRefEnd = useRef<HTMLDivElement | null>(null);
  const temporaryConnectRequestsCount = useRef<number>(0);
  const {fireAndForgetInvoker, mainViewModel, translate} = useApplicationContext();
  const {classifiedDomains} = useKoSubscribableChildren(teamState, ['classifiedDomains']);
  const {connectRequests: unsortedConnectionRequests} = useKoSubscribableChildren(userState, ['connectRequests']);
  const connectionRequests = unsortedConnectionRequests.toSorted((user1, user2) => {
    const user1Connection = user1.connection();
    const user2Connection = user2.connection();

    if (isNullOrUndefined(user1Connection) || isNullOrUndefined(user2Connection)) {
      return 0;
    }

    return new Date(user1Connection.lastUpdate).getTime() - new Date(user2Connection.lastUpdate).getTime();
  });

  // To be changed when design chooses a breakpoint, the conditional can be integrated to the ui-kit directly
  const smBreakpoint = useMatchMedia('max-width: 640px');

  const {setCurrentView} = useAppMainState(state => {
    return state.responsiveView;
  });

  const {setCurrentTab: setCurrentSidebarTab} = useSidebarStore();

  const scrollToBottom = (behavior: ScrollBehavior = 'auto'): void => {
    if (!isNullOrUndefined(connectRequestsRefEnd.current)) {
      connectRequestsRefEnd.current.scrollIntoView({behavior});
    }
  };

  useEffect(() => {
    if (temporaryConnectRequestsCount.current + 1 === connectionRequests.length) {
      scrollToBottom('smooth');
    }

    temporaryConnectRequestsCount.current = connectionRequests.length;
  }, [connectionRequests]);

  useEffect(() => {
    scrollToBottom();
  }, []);

  const actionsViewModel = mainViewModel.actions;

  const onIgnoreClick = (userEntity: User): void => {
    fireAndForgetInvoker.fireAndForget(async () => {
      await actionsViewModel.ignoreConnectionRequest(userEntity);
    });
  };

  const onAcceptClick = async (userEntity: User): Promise<void> => {
    await actionsViewModel.acceptConnectionRequest(userEntity);

    const conversationEntity = await actionsViewModel.getOrCreate1to1Conversation(userEntity);

    if (connectionRequests.length === 1) {
      /**
       * In the connect request view modal, we show an overview of all incoming connection requests. When there are multiple open connection requests, we want that the user sees them all and can accept them one-by-one. When the last open connection request gets accepted, we want the user to switch to this conversation.
       */
      setCurrentSidebarTab(SidebarTabs.RECENT);
      return actionsViewModel.open1to1Conversation(conversationEntity);
    }
  };

  return (
    <div className="connect-request-wrapper">
      <div id="connect-requests" className="connect-requests" style={{overflowY: 'scroll'}}>
        <div className="connect-requests-inner" style={{overflowY: 'hidden'}}>
          {smBreakpoint && (
            <div css={{width: '100%'}}>
              <IconButton
                variant={IconButtonVariant.SECONDARY}
                className="connect-requests-icon-back icon-back"
                css={{marginBottom: 0}}
                onClick={() => {
                  return setCurrentView(ViewType.MOBILE_LEFT_SIDEBAR);
                }}
              />
            </div>
          )}
          {connectionRequests.map(connectRequest => {
            return (
              <div
                key={connectRequest.id}
                className="connect-request"
                data-uie-uid={connectRequest.id}
                data-uie-name="connect-request"
              >
                <div className="connect-request-name ellipsis">
                  <UserName user={connectRequest} />
                </div>

                <div className="connect-request-username label-username">{connectRequest.handle}</div>

                {isNullOrUndefined(classifiedDomains) ? (
                  classifiedDomains
                ) : (
                  <UserClassifiedBar users={[connectRequest]} classifiedDomains={classifiedDomains} />
                )}

                <Avatar
                  className="connect-request-avatar avatar-no-filter cursor-default"
                  participant={connectRequest}
                  avatarSize={AVATAR_SIZE.X_LARGE}
                  fireAndForgetInvoker={fireAndForgetInvoker}
                  noBadge
                  noFilter
                  hideAvailabilityStatus
                  hideProfilePicture={
                    connectRequest.domain === 'wire.com' || connectRequest.domain === 'staging.zinfra.io'
                  }
                />

                <UnverifiedUserWarning />

                <div className="connect-request-button-group">
                  <Button
                    variant={ButtonVariant.SECONDARY}
                    data-uie-name="do-ignore"
                    aria-label={translate('connectionRequestIgnore')}
                    onClick={() => {
                      return onIgnoreClick(connectRequest);
                    }}
                  >
                    {translate('connectionRequestIgnore')}
                  </Button>

                  <Button
                    onClick={() => {
                      fireAndForgetInvoker.fireAndForget(async () => {
                        await onAcceptClick(connectRequest);
                      });
                    }}
                    data-uie-name="do-accept"
                    aria-label={translate('connectionRequestConnect')}
                  >
                    {translate('connectionRequestConnect')}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="connect-request-list-end" ref={connectRequestsRefEnd} />
      </div>
    </div>
  );
};
