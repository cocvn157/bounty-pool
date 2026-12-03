import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { App } from '../App';

describe('BountyPool Workbench UI', () => {
  it('renders topbar, conservation stats, and seeded bounties', () => {
    render(<App />);
    expect(screen.getByText('BountyPool')).toBeInTheDocument();
    expect(screen.getByText(/GnoVM Storage Gas/)).toBeInTheDocument();
    expect(screen.getByText(/IBC-Lite Relayer/)).toBeInTheDocument();
    expect(screen.getByText(/gnokey Multisig/)).toBeInTheDocument();
  });

  it('approves Bounty #1 Slot #2 via VoteReview and enables Hunter #2 ClaimPayout', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Approve Slot \(Unlock Payout\)/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/outcome: APPROVED/);

    const claimButtons = screen.getAllByRole('button', { name: 'ClaimPayout' });
    const activeClaimBtn = claimButtons.find((btn) => !(btn as HTMLButtonElement).disabled);
    expect(activeClaimBtn).toBeDefined();
    fireEvent.click(activeClaimBtn!);
    expect(screen.getByRole('status')).toHaveTextContent(/ClaimPayout transferred/);
  });

  it('switches to Bounty #1 Slot #3, expires stale claim after advancing blocks, and slashes bond', () => {
    render(<App />);
    fireEvent.click(screen.getByText('Slot #3'));
    fireEvent.click(screen.getByRole('button', { name: /\+30 blk/i }));
    fireEvent.click(screen.getByRole('button', { name: /ExpireStaleClaim/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/Expired stale claim on Slot #3/);
  });

  it('creates a new multi-slot bounty via PostBounty form', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Post bounty/i }));
    fireEvent.change(screen.getByLabelText(/Bounty title/i), {
      target: { value: 'Deterministic Gas Profiler' },
    });
    fireEvent.change(screen.getByLabelText(/Total reward/i), {
      target: { value: '1200000' },
    });
    fireEvent.click(screen.getByRole('button', { name: /PostBounty & lock reward/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/Posted Bounty #4/);
    expect(screen.getByText(/Deterministic Gas Profiler/)).toBeInTheDocument();
  });

  it('claims an OPEN slot on Bounty #2 and submits SHA-256 work', () => {
    render(<App />);
    fireEvent.click(screen.getByText(/IBC-Lite Relayer Proof Verifier/));
    fireEvent.click(screen.getByRole('button', { name: /ClaimBounty/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/Locked Slot #1/);

    fireEvent.click(screen.getByRole('button', { name: /SubmitWork/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/Submitted SHA-256 deliverable/);
  });

  it('navigates gnoweb Render() explorer routes and toggles raw markdown', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: /gnoweb Render/i }));
    expect(screen.getAllByText(/GetPoolStatsJSON\(\)/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: ':audit' }));
    expect(screen.getByText(/SHA-256 Chained Audit Ledger/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Raw markdown/i }));
    expect(screen.getByText(/# BountyPool — SHA-256 Chained Audit Ledger/)).toBeInTheDocument();
  });

  it('rejects a submitted deliverable via VoteReview and reopens the slot cleanly', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /Reject & Slash Bond/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/outcome: VOTED/);

    fireEvent.change(screen.getByLabelText(/Voting reviewer/i), {
      target: { value: 'g1wymu47drhr0kuq2098m792lytgtj2nyx77yrsm' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Reject & Slash Bond/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/outcome: REOPENED/);
  });

  it('runs all 6 Adversarial Safety Lab vectors and passes 6 / 6', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: /Safety Lab/i }));
    expect(screen.getByText('6 / 6 passed')).toBeInTheDocument();
    expect(screen.getByText(/1\. CodeRealm \/ MsgRun EOA payment boundary/)).toBeInTheDocument();
    expect(screen.getByText(/6\. Zero-dust multi-slot split/)).toBeInTheDocument();
  });

  it('renders PowerShell gnokey CLI commands and Gno source inspector', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('tab', { name: /gnokey CLI/i }));
    expect(screen.getByText(/PowerShell gnokey CLI commands/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Target Gno network/i), {
      target: { value: 'gnoland-1' },
    });
    expect(screen.getAllByText(/gnoland-1/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'render.gno' }));
    expect(screen.getByText(/gno\/r\/cocvn157\/bountypool\/render\.gno/)).toBeInTheDocument();
  });

  it('resets state cleanly back to seeded bounties', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /\+30 blk/i }));
    fireEvent.click(screen.getByRole('button', { name: /Reset seed/i }));
    expect(screen.getByRole('status')).toHaveTextContent(/Reset ledger to seeded onyx-1 bounties/);
  });
});
