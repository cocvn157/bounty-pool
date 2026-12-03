import React, { useState } from 'react';
import { ShieldAlert, Play, CheckCircle2, XCircle } from 'lucide-react';
import {
  BountyPoolRealm,
  DEMO_ADDRESSES,
  computeWorkDigest,
} from '../engine/bountyPoolRealm';

interface VectorResult {
  id: string;
  title: string;
  invariant: string;
  passed: boolean;
  detail: string;
}

function runAllSafetyVectors(): VectorResult[] {
  const revs = `${DEMO_ADDRESSES.rev1},${DEMO_ADDRESSES.rev2},${DEMO_ADDRESSES.rev3}`;
  const results: VectorResult[] = [];

  // 1. CodeRealm MITM boundary blocked
  {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    let blockedPost = false;
    try {
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: false, sentUgnot: 500000 },
        'MITM Bounty',
        'https://github.com/cocvn157/bounty-pool/issues/1',
        revs,
        2,
        1,
        50000,
        10,
        40,
      );
    } catch (err) {
      blockedPost = String(err).includes('EOA');
    }
    const bid = sim.postBounty(
      { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 500000 },
      'EOA Guard Bounty',
      'https://github.com/cocvn157/bounty-pool/issues/2',
      revs,
      2,
      1,
      50000,
      10,
      40,
    );
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 50000 }, bid, 1);
    const h = computeWorkDigest(DEMO_ADDRESSES.hunter1, bid, 1, 'https://github.com/cocvn157/bounty-pool/pull/1', 'ok');
    sim.submitWork({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid, 1, h, 'https://github.com/cocvn157/bounty-pool/pull/1');
    sim.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, bid, 1, true, 'Approved 1');
    sim.voteReview({ address: DEMO_ADDRESSES.rev2, isUserCall: true }, bid, 1, true, 'Approved 2');

    let blockedClaim = false;
    try {
      sim.claimPayout({ address: DEMO_ADDRESSES.hunter1, isUserCall: false }, bid);
    } catch (err) {
      blockedClaim = String(err).includes('EOA');
    }

    results.push({
      id: 'vec-1',
      title: '1. CodeRealm / MsgRun EOA payment boundary',
      invariant: 'cur.Previous().IsUserCall() enforced on PostBounty and ClaimPayout',
      passed: blockedPost && blockedClaim,
      detail: 'Intermediary CodeRealm calls reverted with EOA boundary error before state mutation or coin transfer.',
    });
  }

  // 2. Anti-Spam Exact Claim Bond & Role Separation
  {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = sim.postBounty(
      { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 400000 },
      'Bond Guard Bounty',
      'https://github.com/cocvn157/bounty-pool/issues/3',
      revs,
      2,
      1,
      45000,
      15,
      60,
    );
    let blockedUnderBond = false;
    let blockedSponsor = false;
    let blockedReviewer = false;
    try {
      sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 10000 }, bid, 1);
    } catch (err) {
      blockedUnderBond = String(err).includes('exact ClaimBondUgnot');
    }
    try {
      sim.claimBounty({ address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 45000 }, bid, 1);
    } catch (err) {
      blockedSponsor = String(err).includes('sponsor cannot claim');
    }
    try {
      sim.claimBounty({ address: DEMO_ADDRESSES.rev1, isUserCall: true, sentUgnot: 45000 }, bid, 1);
    } catch (err) {
      blockedReviewer = String(err).includes('reviewer cannot claim');
    }
    results.push({
      id: 'vec-2',
      title: '2. Anti-spam claim bond and role separation',
      invariant: 'ClaimBounty enforces exact ClaimBondUgnot and blocks sponsor/reviewers',
      passed: blockedUnderBond && blockedSponsor && blockedReviewer,
      detail: 'Underfunded 10,000 ugnot bond, sponsor self-claim, and reviewer self-claim all reverted.',
    });
  }

  // 3. Stale Claim TTL Expiry Slashes Bond & Cleanly Reopens Slot
  {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = sim.postBounty(
      { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 600000 },
      'TTL Slash Bounty',
      'https://github.com/cocvn157/bounty-pool/issues/4',
      revs,
      2,
      1,
      50001,
      10,
      60,
    );
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 50001 }, bid, 1);
    sim.advanceBlocks(10); // exact deadline, need > deadline
    let blockedPremature = false;
    try {
      sim.expireStaleClaim({ address: DEMO_ADDRESSES.hunter2, isUserCall: true }, bid, 1);
    } catch (err) {
      blockedPremature = String(err).includes('not expired');
    }
    sim.advanceBlocks(1);
    const slashed = sim.expireStaleClaim({ address: DEMO_ADDRESSES.hunter2, isUserCall: true }, bid, 1);
    const b = sim.getBounty(bid);
    const conserved = b.lockedUgnot + b.claimableUgnot + b.claimedUgnot + b.slashedUgnot === b.depositedUgnot;
    results.push({
      id: 'vec-3',
      title: '3. Stale claim TTL expiry and zero-dust slash',
      invariant: 'ExpireStaleClaim unlocks only after ClaimDeadlineBlk, slashes bond 50/50, and reopens slot',
      passed: blockedPremature && slashed === 50001 && b.slots[0].status === 'OPEN' && b.slashedUgnot === 25001 && conserved,
      detail: 'Premature expiry blocked; +1 block past deadline slashed 50,001 bond (25,000 sponsor / 25,001 reserve) and reopened slot.',
    });
  }

  // 4. Exclusive Lock & Active Hunter Submission Guard
  {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = sim.postBounty(
      { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 500000 },
      'Exclusive Lock Bounty',
      'https://github.com/cocvn157/bounty-pool/issues/5',
      revs,
      2,
      1,
      50000,
      15,
      60,
    );
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 50000 }, bid, 1);
    let blockedSecondClaim = false;
    let blockedSpoofSubmit = false;
    try {
      sim.claimBounty({ address: DEMO_ADDRESSES.hunter2, isUserCall: true, sentUgnot: 50000 }, bid, 1);
    } catch (err) {
      blockedSecondClaim = String(err).includes('not OPEN');
    }
    const h = computeWorkDigest(DEMO_ADDRESSES.hunter1, bid, 1, 'https://github.com/cocvn157/bounty-pool/pull/5', 'work');
    try {
      sim.submitWork({ address: DEMO_ADDRESSES.hunter2, isUserCall: true }, bid, 1, h, 'https://github.com/cocvn157/bounty-pool/pull/5');
    } catch (err) {
      blockedSpoofSubmit = String(err).includes('only active slot hunter');
    }
    results.push({
      id: 'vec-4',
      title: '4. Exclusive slot lock and hunter-only SubmitWork',
      invariant: 'Only active slot hunter submits SHA-256 work while slot is exclusively locked',
      passed: blockedSecondClaim && blockedSpoofSubmit,
      detail: 'Concurrent ClaimBounty and spoofed SubmitWork from second hunter both reverted.',
    });
  }

  // 5. Reviewer Quorum Sybil / Double-Vote & Reject Reopen Guard
  {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = sim.postBounty(
      { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 700000 },
      'Reviewer Quorum Bounty',
      'https://github.com/cocvn157/bounty-pool/issues/6',
      revs,
      2,
      1,
      40000,
      15,
      60,
    );
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 40000 }, bid, 1);
    const h = computeWorkDigest(DEMO_ADDRESSES.hunter1, bid, 1, 'https://github.com/cocvn157/bounty-pool/pull/6', 'work');
    sim.submitWork({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid, 1, h, 'https://github.com/cocvn157/bounty-pool/pull/6');

    let blockedNonRev = false;
    let blockedDoubleVote = false;
    try {
      sim.voteReview({ address: DEMO_ADDRESSES.sponsor, isUserCall: true }, bid, 1, false, 'Spoof');
    } catch (err) {
      blockedNonRev = String(err).includes('not an appointed reviewer');
    }
    sim.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, bid, 1, false, 'Reject 1');
    try {
      sim.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, bid, 1, false, 'Double');
    } catch (err) {
      blockedDoubleVote = String(err).includes('already voted');
    }
    const out = sim.voteReview({ address: DEMO_ADDRESSES.rev2, isUserCall: true }, bid, 1, false, 'Reject 2');
    const b = sim.getBounty(bid);
    results.push({
      id: 'vec-5',
      title: '5. Reviewer quorum sybil guard and reject-reopen slashing',
      invariant: 'Appointed reviewers vote once; reject quorum slashes claim bond and reopens slot',
      passed: blockedNonRev && blockedDoubleVote && out === 'REOPENED' && b.slots[0].status === 'OPEN' && b.slashedTotalUgnot === 40000,
      detail: 'Non-reviewer and double-vote rejected; 2/3 reject quorum slashed 40,000 ugnot bond and reopened slot.',
    });
  }

  // 6. Active Claim Protected on ReclaimExpired + Zero-Dust Split + CEI Double-Claim Guard
  {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = sim.postBounty(
      { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 1000001 },
      'Zero Dust & Reclaim Guard',
      'https://github.com/cocvn157/bounty-pool/issues/7',
      revs,
      2,
      3,
      30000,
      10,
      20,
    );
    const b0 = sim.getBounty(bid);
    const sum = b0.slots.reduce((acc, s) => acc + s.rewardUgnot, 0);

    // Claim slot 1 and submit work before bounty expires
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 30000 }, bid, 1);
    const h = computeWorkDigest(DEMO_ADDRESSES.hunter1, bid, 1, 'https://github.com/cocvn157/bounty-pool/pull/7', 'fix');
    sim.submitWork({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid, 1, h, 'https://github.com/cocvn157/bounty-pool/pull/7');

    sim.advanceBlocks(21); // bounty expired; slot 1 SUBMITTED, slots 2 & 3 OPEN
    const reclaimed = sim.reclaimExpired({ address: DEMO_ADDRESSES.sponsor, isUserCall: true }, bid);

    // Slot 1 still completes cleanly for hunter1; double ClaimPayout reverts
    sim.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, bid, 1, true, 'Pass 1');
    sim.voteReview({ address: DEMO_ADDRESSES.rev2, isUserCall: true }, bid, 1, true, 'Pass 2');
    const paidHunter = sim.claimPayout({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid);
    let blockedDoubleClaim = false;
    try {
      sim.claimPayout({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid);
    } catch (err) {
      blockedDoubleClaim = String(err).includes('no claimable payout');
    }
    const bEnd = sim.getBounty(bid);
    const conserved =
      bEnd.lockedUgnot + bEnd.claimableUgnot + bEnd.claimedUgnot + bEnd.slashedUgnot === bEnd.depositedUgnot;

    results.push({
      id: 'vec-6',
      title: '6. Zero-dust multi-slot split, active-work protection, and CEI ClaimPayout',
      invariant: 'ReclaimExpired spares SUBMITTED slots; Locked + Claimable + Claimed + Slashed == Deposited',
      passed:
        sum === 1000001 &&
        reclaimed === 666668 &&
        paidHunter === 363333 &&
        blockedDoubleClaim &&
        conserved,
      detail: 'Odd 1,000,001 reward split 333,333/333,333/333,335; ReclaimExpired reclaimed OPEN slots 2 & 3 (666,668) while sparing SUBMITTED slot 1 (363,333 paid).',
    });
  }

  return results;
}

export const SafetyLab: React.FC = () => {
  const [results, setResults] = useState<VectorResult[]>(() => runAllSafetyVectors());

  const passCount = results.filter((r) => r.passed).length;

  return (
    <div className="panel stack-md">
      <div className="panel-header" style={{ marginBottom: 0 }}>
        <div>
          <h2 className="panel-title">Adversarial safety &amp; conservation lab</h2>
          <p className="panel-subtitle">
            Six deterministic attack and rounding-dust vectors executed directly against the BountyPool engine
          </p>
        </div>
        <div className="row-wrap">
          <span className="badge badge-approved tabular">
            {passCount} / {results.length} passed
          </span>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setResults(runAllSafetyVectors())}
          >
            <Play size={14} strokeWidth={1.5} />
            Re-run all vectors
          </button>
        </div>
      </div>

      <div className="stack-sm">
        {results.map((vec) => (
          <div
            key={vec.id}
            style={{
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: 16,
              backgroundColor: 'var(--surface-raised)',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
              <span style={{ fontWeight: 600, fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <ShieldAlert size={15} strokeWidth={1.5} />
                {vec.title}
              </span>
              <span className={`badge ${vec.passed ? 'badge-approved' : 'badge-danger'}`}>
                {vec.passed ? (
                  <>
                    <CheckCircle2 size={13} strokeWidth={1.5} />
                    PASS
                  </>
                ) : (
                  <>
                    <XCircle size={13} strokeWidth={1.5} />
                    FAIL
                  </>
                )}
              </span>
            </div>
            <div className="mono" style={{ fontSize: 12, color: 'var(--accent)' }}>
              Invariant: {vec.invariant}
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{vec.detail}</div>
          </div>
        ))}
      </div>
    </div>
  );
};
