import '../../../../util/test/mock/wireEnvMock';
import '../../../../../../test/vitest/intersectionObserverTestSetup';
import '@testing-library/jest-dom/vitest';

import 'core-js/full/reflect';

import '../../../../../../test/vitest/reactActTestSetup';
import '../../../../../../test/vitest/reactCleanupTestSetup';

import {noop} from 'noop-esm';
import {render, screen} from '@testing-library/react';
import {VIDEO_STATE} from '@wireapp/avs';
import {CallingParticipantList} from './callingParticipantList';
import {compareStatsParticipants} from '../../../../repositories/calling/networkStatsSource';
import {Participant} from '../../../../repositories/calling/participant';
import {User} from '../../../../repositories/entity/user/user';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../../util/test/translateForTest';
import {describe, expect, it} from 'vitest';

const wrapper = createRootProviderWrapperForTest(createRootContextValueForTest({translate: translateForTest}));
const participant = (name: string, media: 'screen' | 'video' | 'audio' | 'none', self = false): Participant => {
  const user = new User(name, '', translateForTest);
  user.name(name);
  user.isMe = self;
  const p = new Participant(user, name);
  p.videoState(
    media === 'screen' ? VIDEO_STATE.SCREENSHARE : media === 'video' ? VIDEO_STATE.STARTED : VIDEO_STATE.STOPPED,
  );
  p.isAudioEstablished(media === 'audio');
  return p;
};

describe('connection statistics integration', () => {
  describe('participant statistics sidebar', () => {
    it('pins self and orders media groups alphabetically without changing the source array', () => {
      const people = [
        participant('Zoe', 'audio'),
        participant('bob', 'video'),
        participant('Anna', 'none'),
        participant('Self', 'none', true),
        participant('Zack', 'screen'),
        participant('Alice', 'video'),
        participant('Amy', 'audio'),
        participant('Aaron', 'screen'),
      ];
      expect(
        [...people].sort(compareStatsParticipants).map(p => {
          return p.user.name();
        }),
      ).toEqual(['Self', 'Aaron', 'Zack', 'Alice', 'bob', 'Amy', 'Zoe', 'Anna']);
      expect(people[0].user.name()).toBe('Zoe');
    });
  });

  it('keeps the normal participant list free of statistics controls', () => {
    const alice = participant('Alice', 'audio');
    const bob = participant('Bob', 'video');
    render(
      <CallingParticipantList
        participants={[alice, bob]}
        handRaisedParticipants={[]}
        callingRepository={{sendModeratorMute: noop}}
        conversation={{qualifiedId: {id: 'conversation', domain: 'example.com'}}}
        showParticipants
        onClose={noop}
      />,
      {wrapper},
    );
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Bob')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('region', {name: /statistics/})).not.toBeInTheDocument();
  });
});
