import React from 'react';
import { StepTracker } from '@/components/StepTracker';
import { useWebhookCreateFormContext } from '@/hoc/FormStepContextProvider';

export const FormStepTracker = () => {
  const { steps, stepIndex } = useWebhookCreateFormContext();
  return <StepTracker steps={steps.map((step) => step.getTitle())} current={stepIndex} />;
};
