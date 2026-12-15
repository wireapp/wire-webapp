/*
 * Wire
 * Copyright (C) 2023 Wire Swiss GmbH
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

import type {FunctionComponent} from 'react';

import {isNonEmptyString} from '@sindresorhus/is';

import {styles} from './e2eiCertificateDetails.styles';
import {useCertificateDetailsModal} from './useCertificateDetailsModal';

import {VerificationBadges} from '../../../../../../../components/badge/components/verificationBadges/verificationBadges';
import {E2EIHandler} from '../../../../../../../e2eIdentity/e2eIdentityEnrollment';
import type {WireIdentity} from '../../../../../../../e2eIdentity/e2eIdentityVerification';
import {MLSStatuses} from '../../../../../../../e2eIdentity/mlsStatus';
import {useCertificateStatus} from '../../../../../../../hooks/useCertificateStatus';
import {Button, ButtonVariant} from '../../../../../../../uiKit/inputs/button/button';
import {TabIndex} from '../../../../../../../uiKit/utils/enums';
import {getLogger} from '../../../../../../../util/logger';
import {useApplicationContext} from '../../../../../../rootProvider';

const logger = getLogger('E2EICertificateDetails');

interface E2EICertificateDetailsProps {
  identity?: WireIdentity;
  isCurrentDevice?: boolean;
}

export const E2EICertificateDetails: FunctionComponent<E2EICertificateDetailsProps> = ({
  identity,
  isCurrentDevice,
}: E2EICertificateDetailsProps) => {
  const {fireAndForgetInvoker, translate} = useApplicationContext();
  const [certificate, status] = useCertificateStatus({fireAndForgetInvoker, identity, isCurrentDevice});

  const isActivated = status !== MLSStatuses.NOT_ACTIVATED;

  const showModal = useCertificateDetailsModal(certificate ?? '');

  const getCertificate = async (): Promise<void> => {
    try {
      await E2EIHandler.getInstance().enroll({resetTimers: true});
    } catch (error: unknown) {
      logger.error('Cannot get E2EI instance: ', {error});
    }
  };

  return (
    <div css={styles.container}>
      <h5 css={styles.title}>{translate('E2EI.certificateTitle')}</h5>

      <div data-uie-name="e2ei-identity-status" data-uie-value={status} css={styles.e2eiStatusContainer}>
        <p className="label-1">
          <span>{translate('E2EI.status')}</span>
          <strong css={styles.e2eiStatus(status)}>{translate(`E2EI.${status}`)}</strong>
        </p>

        <VerificationBadges MLSStatus={status} context="device" />
      </div>

      <div css={styles.buttonsGroup}>
        {isActivated && isNonEmptyString(certificate) && (
          <Button
            variant={ButtonVariant.TERTIARY}
            onClick={showModal}
            data-uie-name="show-certificate-details"
            aria-label={translate('E2EI.showCertificateDetails')}
            tabIndex={TabIndex.FOCUSABLE}
          >
            {translate('E2EI.showCertificateDetails')}
          </Button>
        )}

        {isCurrentDevice === true && (
          <>
            {!isActivated && (
              <Button
                variant={ButtonVariant.TERTIARY}
                onClick={getCertificate}
                data-uie-name="get-certificate"
                aria-label={translate('E2EI.getCertificate')}
                tabIndex={TabIndex.FOCUSABLE}
              >
                {translate('E2EI.getCertificate')}
              </Button>
            )}

            {isActivated && (
              <Button
                variant={ButtonVariant.TERTIARY}
                onClick={getCertificate}
                data-uie-name="update-certificate"
                aria-label={translate('E2EI.updateCertificate')}
                tabIndex={TabIndex.FOCUSABLE}
              >
                {translate('E2EI.updateCertificate')}
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
};
