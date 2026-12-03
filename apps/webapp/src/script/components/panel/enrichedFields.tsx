/*
 * Wire
 * Copyright (C) 2019 Wire Swiss GmbH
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

import {useEffect, useId, useState, type FunctionComponent} from 'react';

import {isNonEmptyString} from '@sindresorhus/is';
import {container} from 'tsyringe';

import {Availability} from '@wireapp/protocol-messaging';

import type {RichInfoField} from '../../apiClient/user/richInfo';
import {RootContextValue, useApplicationContext} from '../../page/rootProvider';
import type {User} from '../../repositories/entity/user';
import {RichProfileRepository} from '../../repositories/user/richProfileRepository';
import {availabilityStatus, availabilityTranslationKeys} from '../../util/availabilityStatus';
import {useKoSubscribableChildren} from '../../util/componentUtil';
import {noop} from '../../util/util';

interface EnrichedFieldsProps {
  onFieldsLoaded?: (richFields: RichInfoField[]) => void;
  richProfileRepository?: RichProfileRepository;
  showDomain?: boolean;
  user: User;
  showAvailability?: boolean;
}

type UseEnrichedFieldsOptions = {
  readonly user: User;
  readonly addDomain: boolean;
  readonly addEmail: boolean;
  readonly translate: RootContextValue['translate'];
  readonly fireAndForgetInvoker: RootContextValue['fireAndForgetInvoker'];
  readonly richProfileRepository?: RichProfileRepository;
  readonly onFieldsLoaded?: (richFields: RichInfoField[]) => void;
};

export const useEnrichedFields = (options: UseEnrichedFieldsOptions): RichInfoField[] => {
  const {
    user,
    addDomain,
    addEmail,
    translate,
    fireAndForgetInvoker,
    richProfileRepository = container.resolve(RichProfileRepository),
    onFieldsLoaded = noop,
  } = options;
  const [fields, setFields] = useState<RichInfoField[]>([]);
  const {email} = useKoSubscribableChildren(user, ['email']);
  useEffect(() => {
    let cancel = false;
    const returnFields: RichInfoField[] =
      addEmail && isNonEmptyString(email) ? [{type: translate('userProfileEmail'), value: email}] : [];

    if (addDomain && isNonEmptyString(user.domain)) {
      returnFields.push({
        type: translate('userProfileDomain'),
        value: user.domain,
      });
    }

    const loadRichFields = async (): Promise<void> => {
      try {
        const richProfile = await richProfileRepository.getUserRichProfile(user.id);
        returnFields.push(...(richProfile?.fields ?? []));
      } catch {
        // ignore errors
      } finally {
        if (!cancel) {
          onFieldsLoaded?.(returnFields);
          setFields(returnFields);
        }
      }
    };

    fireAndForgetInvoker.fireAndForget(async () => {
      await loadRichFields();
    });
    return () => {
      cancel = true;
    };
  }, [addDomain, addEmail, email, onFieldsLoaded, richProfileRepository, translate, user, fireAndForgetInvoker]);
  return fields;
};

const EnrichedFields: FunctionComponent<EnrichedFieldsProps> = ({
  onFieldsLoaded = noop,
  showDomain = false,
  richProfileRepository = container.resolve(RichProfileRepository),
  user,
  showAvailability = false,
}: EnrichedFieldsProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const fields = useEnrichedFields({
    user,
    addDomain: showDomain,
    addEmail: true,
    translate,
    fireAndForgetInvoker,
    richProfileRepository,
    onFieldsLoaded,
  });

  const {availability} = useKoSubscribableChildren(user, ['availability']);
  const enrichedFieldsId = useId();

  if (fields?.length < 1 && !showAvailability) {
    return null;
  }

  const shouldShowAvailability =
    showAvailability && availability !== undefined && availability !== Availability.Type.NONE;

  return (
    <div className="enriched-fields">
      {shouldShowAvailability && (
        <div className="enriched-fields__entry">
          <p className="enriched-fields__entry__key" data-uie-name="item-enriched-key">
            {translate('availability.status')}
          </p>
          <p
            className="enriched-fields__entry__value availability-status"
            data-uie-name="item-enriched-value"
            data-uie-value={availability}
          >
            {availabilityStatus[availability]}
            <span>{translate(availabilityTranslationKeys[availability])}</span>
          </p>
        </div>
      )}

      {fields?.length >= 1 &&
        fields.map(({type, value}) => {
          return (
            <div key={type} className="enriched-fields__entry">
              <p
                id={`${enrichedFieldsId}-${type}`}
                className="enriched-fields__entry__key"
                data-uie-name="item-enriched-key"
              >
                {type}
              </p>
              <p
                aria-labelledby={`${enrichedFieldsId}-${type}`}
                className="enriched-fields__entry__value"
                data-uie-name="item-enriched-value"
                data-uie-value={value}
              >
                {value}
              </p>
            </div>
          );
        })}
    </div>
  );
};

export {EnrichedFields};
