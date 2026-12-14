/*
 * Wire
 * Copyright (C) 2024 Wire Swiss GmbH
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

import {useEffect, useState, type FunctionComponent} from 'react';

import {amplify} from 'amplify';

import {teamCreationModalBodyCss, teamCreationModalWrapperCss} from './teamCreation.styles';
import {Confirmation} from './teamCreationSteps/confirmation';
import {Form} from './teamCreationSteps/form';
import {Introduction} from './teamCreationSteps/introduction';
import {Success} from './teamCreationSteps/success';
import {useTeamCreationModal} from './useTeamCreationModal';

import * as Icon from '../../../../../../components/icon';
import {ModalComponent} from '../../../../../../components/modals/modalComponent/modalComponent';
import {EventName} from '../../../../../../repositories/tracking/eventName';
import {Segmentation} from '../../../../../../repositories/tracking/segmentation';
import {WebAppEvents} from '../../../../../../webAppEvents';
import {useApplicationContext} from '../../../../../rootProvider';

enum Step {
  Introduction = 'Introduction',
  Form = 'Form',
  Confirmation = 'Confirmation',
  Success = 'Success',
}

const stepMap = {
  [Step.Introduction]: Introduction,
  [Step.Form]: Form,
  [Step.Confirmation]: Confirmation,
  [Step.Success]: Success,
} as const;

const segmentationModalStepMap = {
  [Step.Introduction]: Segmentation.TEAM_CREATION_STEP.MODAL_DISCLAIMERS,
  [Step.Form]: Segmentation.TEAM_CREATION_STEP.MODAL_TEAM_NAME,
  [Step.Confirmation]: Segmentation.TEAM_CREATION_STEP.MODAL_CONFIRMATION,
} as const;

interface Props {
  onClose: () => void;
  onSuccess: () => void;
  userName: string;
}

export const TeamCreationModal: FunctionComponent<Props> = ({onClose, onSuccess, userName}: Props) => {
  const {translate} = useApplicationContext();
  const stepsSequence = Object.values(Step);
  const [currentStep, setCurrentStep] = useState<Step>(Step.Introduction);
  const [teamName, setTeamName] = useState('');
  const {isModalOpen} = useTeamCreationModal();
  const stepCloseButtonLabelMap = {
    [Step.Introduction]: translate('teamCreationIntroCloseLabel'),
    [Step.Form]: translate('teamCreationCreateTeamCloseLabel'),
    [Step.Confirmation]: translate('teamCreationConfirmCloseLabel'),
    [Step.Success]: translate('teamCreationSuccessCloseLabel'),
  } as const;

  const nextStepHandler = (): void => {
    const currentStepIndex = stepsSequence.indexOf(currentStep);
    const step = stepsSequence[currentStepIndex + 1] as Step;
    setCurrentStep(step);

    if (step != Step.Success) {
      amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.USER.PERSONAL_TEAM_CREATION.FLOW_STARTED, {
        step: segmentationModalStepMap[step],
      });
    }
  };

  const previousStepHandler = (): void => {
    const currentStepIndex = stepsSequence.indexOf(currentStep);
    const step = stepsSequence[currentStepIndex - 1] as Step;
    setCurrentStep(step);

    if (step != Step.Success) {
      amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.USER.PERSONAL_TEAM_CREATION.FLOW_STARTED, {
        step: segmentationModalStepMap[step],
      });
    }
  };

  const closeModalHandler = (): void => {
    if (currentStep === Step.Success) {
      onSuccess();
      return;
    }

    amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.USER.PERSONAL_TEAM_CREATION.FLOW_STOPPED, {
      step: segmentationModalStepMap[currentStep],
    });
    onClose();
  };

  const StepBody = stepMap[currentStep];

  useEffect(() => {
    amplify.publish(WebAppEvents.ANALYTICS.EVENT, EventName.USER.PERSONAL_TEAM_CREATION.FLOW_STARTED, {
      step: Segmentation.TEAM_CREATION_STEP.MODAL_DISCLAIMERS,
    });
  }, []);

  return (
    <ModalComponent
      isShown={isModalOpen}
      onBgClick={closeModalHandler}
      onClosed={closeModalHandler}
      data-uie-name="team-creation-modal"
      wrapperCSS={teamCreationModalWrapperCss}
    >
      <div className="modal__header" data-uie-name="team-creation-modal-header">
        <span className="subline" data-uie-name="team-creation-modal-subline">
          {translate('teamCreationStep', {
            currentStep: (stepsSequence.indexOf(currentStep) + 1).toString(),
            totalSteps: stepsSequence.length.toString(),
          })}
        </span>
        <h2 className="modal__header__title" data-uie-name="team-creation-modal-title">
          {translate('teamCreationTitle')}
        </h2>

        <button
          type="button"
          className="modal__header__button"
          onClick={closeModalHandler}
          data-uie-name="do-close"
          aria-label={stepCloseButtonLabelMap[currentStep]}
        >
          <Icon.CloseIcon />
        </button>
      </div>

      <div className="modal__body" css={teamCreationModalBodyCss} data-uie-name="team-creation-modal-body">
        <StepBody
          userName={userName}
          teamName={teamName}
          setTeamName={setTeamName}
          onNextStep={nextStepHandler}
          onPreviousStep={previousStepHandler}
          onSuccess={onSuccess}
          goToFirstStep={() => {
            return setCurrentStep(Step.Introduction);
          }}
        />
      </div>
    </ModalComponent>
  );
};
