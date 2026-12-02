import {noop} from 'noop-esm';
import {setStrings, setLocale} from '../../../../util/localizerUtil';
import statsEnglish from '../../../../../i18n/en-US.json';
import statsGerman from '../../../../../i18n/de-DE.json';
import {render, screen, within, act} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {VIDEO_STATE} from '@wireapp/avs';
import {CallingParticipantList, compareStatsParticipants} from './callingParticipantList';
import {Participant} from '../../../../repositories/calling/participant';
import {User} from '../../../../repositories/entity/user';
import {
  createRootContextValueForTest,
  createRootProviderWrapperForTest,
} from '../../../../page/testSupport/rootContextTestSupport';
import {translateForTest} from '../../../../util/test/translateForTest';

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

    it('expands statistics below a participant and reorders when media changes', async () => {
      const user = userEvent.setup();
      const alice = participant('Alice', 'audio');
      const bob = participant('Bob', 'video');
      render(
        <CallingParticipantList
          participants={[alice, bob]}
          handRaisedParticipants={[]}
          callingRepository={{sendModeratorMute: noop}}
          conversation={{qualifiedId: {id: 'conversation', domain: 'example.com'}}}
          showParticipants
          showStats
          onClose={noop}
        />,
        {wrapper},
      );
      const rows = (): HTMLElement[] => {
        return within(screen.getByRole('list')).getAllByRole('button');
      };
      expect(rows()[0]).toHaveTextContent('Bob');
      await user.click(screen.getByRole('button', {name: /Alice/}));
      expect(screen.getByRole('region', {name: 'Network statistics for Alice'})).toBeInTheDocument();
      await user.click(screen.getByRole('button', {name: /Bob/}));
      expect(screen.queryByRole('region', {name: 'Network statistics for Alice'})).not.toBeInTheDocument();
      expect(screen.getByRole('region', {name: 'Network statistics for Bob'})).toBeInTheDocument();
      act(() => {
        return alice.videoState(VIDEO_STATE.SCREENSHARE);
      });
      expect(rows()[0]).toHaveTextContent('Alice');
      await user.click(screen.getByRole('button', {name: /Bob/}));
      expect(screen.queryByRole('region', {name: 'Network statistics for Bob'})).not.toBeInTheDocument();
    });
    it('keeps connection details visible and reuses participant rows with avatars and arrows', async () => {
      const user = userEvent.setup();
      const self = participant('Me', 'audio', true);
      const alice = participant('Alice', 'audio');
      render(
        <CallingParticipantList
          participants={[alice, self]}
          handRaisedParticipants={[]}
          callingRepository={{sendModeratorMute: noop}}
          conversation={{qualifiedId: {id: 'conversation', domain: 'example.com'}}}
          showParticipants
          showStats
          onClose={noop}
        />,
        {wrapper},
      );
      expect(screen.getByRole('region', {name: 'Connection statistics'})).toBeInTheDocument();
      expect(screen.getByRole('combobox')).toBeInTheDocument();
      expect(screen.queryByRole('region', {name: 'Audio statistics'})).not.toBeInTheDocument();
      const row = screen.getByRole('button', {name: /Alice/});
      expect(row).toHaveAttribute('data-uie-name', 'item-user');
      expect(row.querySelector('[data-uie-name="element-avatar-user"]')).not.toBeNull();
      expect(row).not.toHaveTextContent('+');
      expect(row).not.toHaveTextContent('−');
      await user.click(row);
      expect(row).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('region', {name: 'Audio statistics'})).toBeInTheDocument();
      await user.click(screen.getByRole('button', {name: /Me/}));
      expect(screen.getAllByRole('combobox')).toHaveLength(1);
      expect(screen.getAllByRole('region', {name: 'Connection statistics'})).toHaveLength(1);
      await user.keyboard('{Enter}');
      expect(screen.queryByRole('region', {name: 'Audio statistics'})).not.toBeInTheDocument();
      expect(screen.getByRole('region', {name: 'Connection statistics'})).toBeInTheDocument();
    });
  });

  // Use real locale strings for the statistics UI assertions.
  beforeAll(() => {
    setStrings({en: statsEnglish, de: statsGerman});
    setLocale('en');
  });

  it('localizes stats captions and hides participant status icons in the stats list', async () => {
    setLocale('de');
    try {
      const user = userEvent.setup();
      const self = participant('Me', 'video', true);
      const other = participant('Alice', 'audio');
      render(
        <CallingParticipantList
          participants={[self, other]}
          handRaisedParticipants={[]}
          callingRepository={{sendModeratorMute: noop}}
          conversation={{qualifiedId: {id: 'conversation', domain: 'example.com'}}}
          showParticipants
          showStats
          onClose={noop}
        />,
        {wrapper},
      );
      expect(screen.getByText('Video · Senden')).toBeInTheDocument();
      expect(screen.getByText('Audio · Empfangen')).toBeInTheDocument();
      expect(screen.getByText('Aktualisierungsintervall')).toBeInTheDocument();
      expect(screen.getByText('Verbindungsqualität')).toBeInTheDocument();
      expect(screen.getByText('Teilnehmerstatistiken')).toBeInTheDocument();
      expect(screen.queryByText(/^Aktualisiert /)).not.toBeInTheDocument();
      expect(
        screen.getByText('Verbindungsqualität').compareDocumentPosition(screen.getByRole('combobox')) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(screen.getByText('Verbindungsqualität').closest('.network-stats-settings')).toContainElement(
        screen.getByRole('combobox'),
      );
      expect(screen.getByRole('combobox')).toHaveStyle({width: '100%', minWidth: 0, maxWidth: '100%'});
      expect(screen.queryByRole('heading', {name: 'Connection'})).not.toBeInTheDocument();
      expect(document.querySelector('.participant-mic-on-icon')).toBeNull();
      await user.click(screen.getByRole('button', {name: /Alice/}));
      expect(screen.getByRole('region', {name: 'Audio-Statistik'})).toBeInTheDocument();
    } finally {
      setLocale('en');
    }
  });
});
