import React from 'react';
import { render, screen } from '@testing-library/react';
import { StepTracker } from '@/components/StepTracker';

describe('StepTracker', () => {
  it('checks the steps before the current one and numbers the rest', () => {
    render(<StepTracker steps={['Where', 'Set up', 'Deploy']} current={1} />);
    const [done, current, upcoming] = screen.getAllByRole('listitem');
    expect(done.querySelector('svg')).toBeInTheDocument();
    expect(done).toHaveTextContent(/^Where$/);
    expect(done).not.toHaveAttribute('aria-current');
    expect(current).toHaveAttribute('aria-current', 'step');
    expect(current).toHaveTextContent('2Set up');
    expect(upcoming).toHaveTextContent('3Deploy');
    expect(upcoming).not.toHaveAttribute('aria-current');
    expect(upcoming.querySelector('svg')).toBeNull();
  });
});
