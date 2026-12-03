import { describe, it, expect } from 'vitest';
import { sha256Hex } from '../engine/sha256';
import { isValidGnoAddress } from '../engine/bech32';
import { buildGnokeyCommands, BUILDER_ADDRESS } from '../engine/gnokeyCli';
import {
  BountyPoolRealm,
  DEMO_ADDRESSES,
  computeWorkDigest,
  createSeededBountyPoolRealm,
} from '../engine/bountyPoolRealm';

const REVS = `${DEMO_ADDRESSES.rev1},${DEMO_ADDRESSES.rev2},${DEMO_ADDRESSES.rev3}`;

function setupDefaultBounty(
  sim: BountyPoolRealm,
  reward = 900000,
  slots = 3,
  bond = 50000,
  claimTTL = 20,
  bountyTTL = 100,
) {
  return sim.postBounty(
    { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: reward },
    'AVL Storage Gas Audit',
    'https://github.com/cocvn157/bounty-pool/issues/1',
    REVS,
    2,
    slots,
    bond,
    claimTTL,
    bountyTTL,
  );
}

describe('SHA-256 & Bech32 Primitives', () => {
  it('computes NIST FIPS 180-4 empty string SHA-256', () => {
    expect(sha256Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('computes NIST FIPS 180-4 abc SHA-256', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('produces deterministic domain-separated ComputeWorkDigest hashes', () => {
    const d1 = computeWorkDigest(DEMO_ADDRESSES.hunter1, 1, 1, 'https://github.com/cocvn157/bounty-pool/pull/1', 'Fix');
    const d2 = computeWorkDigest(` ${DEMO_ADDRESSES.hunter1} `, 1, 1, ' https://github.com/cocvn157/bounty-pool/pull/1 ', ' Fix ');
    const d3 = computeWorkDigest(DEMO_ADDRESSES.hunter1, 1, 2, 'https://github.com/cocvn157/bounty-pool/pull/1', 'Fix');
    expect(d1).toHaveLength(64);
    expect(d1).toBe(d2);
    expect(d1).not.toBe(d3);
  });

  it('validates all demo Bech32 g1 addresses', () => {
    for (const addr of Object.values(DEMO_ADDRESSES)) {
      expect(isValidGnoAddress(addr)).toBe(true);
    }
  });

  it('rejects malformed or wrong-checksum Bech32 addresses', () => {
    expect(isValidGnoAddress('')).toBe(false);
    expect(isValidGnoAddress('g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf5')).toBe(false);
    expect(isValidGnoAddress('cosmos1fhl5xrwkjy3enekd3puz5w8j2d4252uw')).toBe(false);
  });
});

describe('PostBounty Validation, Zero-Dust Split & EOA Guards', () => {
  it('rejects CodeRealm / MsgRun calls on PostBounty', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: false, sentUgnot: 500000 },
        'MITM Bounty',
        'https://github.com/cocvn157/bounty-pool/issues/1',
        REVS,
        2,
        1,
        50000,
        10,
        50,
      ),
    ).toThrow(/EOA/);
  });

  it('rejects reward below maxSlots', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 2 },
        'Too Small',
        '',
        REVS,
        2,
        3,
        1000,
        10,
        50,
      ),
    ).toThrow(/attached ugnot >= maxSlots/);
  });

  it('rejects title shorter than 3 chars or longer than 96 chars', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 100000 },
        'ab',
        '',
        REVS,
        2,
        1,
        10000,
        10,
        50,
      ),
    ).toThrow(/title/);
    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 100000 },
        'x'.repeat(97),
        '',
        REVS,
        2,
        1,
        10000,
        10,
        50,
      ),
    ).toThrow(/title/);
  });

  it('rejects sponsor in reviewers list and duplicate reviewers', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 100000 },
        'Sponsor Reviewer',
        '',
        `${DEMO_ADDRESSES.rev1},${DEMO_ADDRESSES.sponsor}`,
        2,
        1,
        10000,
        10,
        50,
      ),
    ).toThrow(/cannot be bounty sponsor/);
    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 100000 },
        'Dup Reviewer',
        '',
        `${DEMO_ADDRESSES.rev1},${DEMO_ADDRESSES.rev1}`,
        2,
        1,
        10000,
        10,
        50,
      ),
    ).toThrow(/duplicate reviewer/);
  });

  it('rejects non-majority quorumThreshold', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 100000 },
        'Weak Quorum',
        '',
        REVS,
        1,
        1,
        10000,
        10,
        50,
      ),
    ).toThrow(/strict majority/);
  });

  it('rejects out-of-range maxSlots, non-positive claimBond, and invalid TTLs', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 100000 },
        'Bad Slots',
        '',
        REVS,
        2,
        13,
        10000,
        10,
        50,
      ),
    ).toThrow(/maxSlots/);
    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 100000 },
        'Zero Bond',
        '',
        REVS,
        2,
        1,
        0,
        10,
        50,
      ),
    ).toThrow(/claimBondUgnot/);
    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 100000 },
        'Bad Claim TTL',
        '',
        REVS,
        2,
        1,
        10000,
        0,
        50,
      ),
    ).toThrow(/claimTTLBlocks/);
    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 100000 },
        'Bad Bounty TTL',
        '',
        REVS,
        2,
        1,
        10000,
        20,
        10,
      ),
    ).toThrow(/bountyTTLBlocks/);
  });

  it('splits odd totalReward across multi-slots with exact zero rounding dust', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim, 1000001, 3, 50001);
    const b = sim.getBounty(bid);
    expect(b.slots[0].rewardUgnot).toBe(333333);
    expect(b.slots[1].rewardUgnot).toBe(333333);
    expect(b.slots[2].rewardUgnot).toBe(333335);
    const sum = b.slots.reduce((acc, s) => acc + s.rewardUgnot, 0);
    expect(sum).toBe(1000001);
  });
});

describe('ClaimBounty & SubmitWork Guards', () => {
  it('blocks sponsor and appointed reviewers from claiming bounty slots', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim);
    expect(() =>
      sim.claimBounty({ address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 50000 }, bid, 1),
    ).toThrow(/sponsor cannot claim/);
    expect(() =>
      sim.claimBounty({ address: DEMO_ADDRESSES.rev1, isUserCall: true, sentUgnot: 50000 }, bid, 1),
    ).toThrow(/reviewer cannot claim/);
  });

  it('requires exact ClaimBondUgnot and enforces exclusive slot lock', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim, 900000, 2, 50000);

    expect(() =>
      sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 49999 }, bid, 1),
    ).toThrow(/exact ClaimBondUgnot/);

    const deadline = sim.claimBounty(
      { address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 50000 },
      bid,
      1,
    );
    expect(deadline).toBe(1020);

    expect(() =>
      sim.claimBounty({ address: DEMO_ADDRESSES.hunter2, isUserCall: true, sentUgnot: 50000 }, bid, 1),
    ).toThrow(/not OPEN/);
  });

  it('blocks ClaimBounty after bounty TTL expires', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim, 500000, 1, 25000, 10, 20);
    sim.advanceBlocks(21);
    expect(() =>
      sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 25000 }, bid, 1),
    ).toThrow(/bounty TTL has already expired/);
  });

  it('blocks non-hunter SubmitWork, attached ugnot, invalid hash, and late submission', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim, 500000, 1, 25000, 10, 50);
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 25000 }, bid, 1);
    const h = computeWorkDigest(DEMO_ADDRESSES.hunter1, bid, 1, 'https://github.com/cocvn157/bounty-pool/pull/1', 'ok');

    expect(() =>
      sim.submitWork({ address: DEMO_ADDRESSES.hunter2, isUserCall: true }, bid, 1, h, 'https://github.com/cocvn157/bounty-pool/pull/1'),
    ).toThrow(/only active slot hunter/);

    expect(() =>
      sim.submitWork({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 1 }, bid, 1, h, 'https://github.com/cocvn157/bounty-pool/pull/1'),
    ).toThrow(/does not accept attached ugnot/);

    expect(() =>
      sim.submitWork({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid, 1, 'short', 'https://github.com/cocvn157/bounty-pool/pull/1'),
    ).toThrow(/64-character/);

    sim.advanceBlocks(11);
    expect(() =>
      sim.submitWork({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid, 1, h, 'https://github.com/cocvn157/bounty-pool/pull/1'),
    ).toThrow(/claim TTL has already expired/);
  });
});

describe('VoteReview, ExpireStaleClaim, ReclaimExpired & ClaimPayout', () => {
  it('blocks non-reviewer and duplicate reviewer votes, unlocks reward + bond on approve quorum', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim, 1000001, 3, 50001, 20, 100);
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 50001 }, bid, 1);
    const h1 = computeWorkDigest(DEMO_ADDRESSES.hunter1, bid, 1, 'https://github.com/cocvn157/bounty-pool/pull/10', 'PR 10');
    sim.submitWork({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid, 1, h1, 'https://github.com/cocvn157/bounty-pool/pull/10');

    expect(() =>
      sim.voteReview({ address: DEMO_ADDRESSES.sponsor, isUserCall: true }, bid, 1, true, 'Spoof'),
    ).toThrow(/not an appointed reviewer/);

    expect(sim.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, bid, 1, true, 'Good 1')).toBe('VOTED');
    expect(() =>
      sim.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, bid, 1, true, 'Double'),
    ).toThrow(/already voted/);

    expect(sim.voteReview({ address: DEMO_ADDRESSES.rev2, isUserCall: true }, bid, 1, true, 'Good 2')).toBe('APPROVED');

    // Slot 1 reward = 333,333 + bond 50,001 = 383,334
    expect(sim.getClaimable(bid, DEMO_ADDRESSES.hunter1)).toBe(383334);
    expect(sim.claimPayout({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid)).toBe(383334);
    expect(sim.getBalance(DEMO_ADDRESSES.hunter1)).toBe(383334);

    expect(() =>
      sim.claimPayout({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid),
    ).toThrow(/no claimable payout/);
  });

  it('slashes claim bond 50/50 and cleanly reopens slot when reviewer quorum rejects', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim, 900000, 3, 50001, 20, 100);
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter2, isUserCall: true, sentUgnot: 50001 }, bid, 2);
    const h2 = computeWorkDigest(DEMO_ADDRESSES.hunter2, bid, 2, 'https://github.com/cocvn157/bounty-pool/pull/11', 'PR 11');
    sim.submitWork({ address: DEMO_ADDRESSES.hunter2, isUserCall: true }, bid, 2, h2, 'https://github.com/cocvn157/bounty-pool/pull/11');

    sim.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, bid, 2, false, 'Fail 1');
    const res = sim.voteReview({ address: DEMO_ADDRESSES.rev3, isUserCall: true }, bid, 2, false, 'Fail 2');
    expect(res).toBe('REOPENED');

    const b = sim.getBounty(bid);
    expect(b.slots[1].status).toBe('OPEN');
    expect(b.slots[1].hunter).toBe('');
    expect(b.slots[1].slashCount).toBe(1);
    expect(b.slashedTotalUgnot).toBe(50001);
    expect(b.slashedUgnot).toBe(25001);
    expect(sim.getClaimable(bid, DEMO_ADDRESSES.sponsor)).toBe(25000);
    expect(b.lockedUgnot + b.claimableUgnot + b.claimedUgnot + b.slashedUgnot).toBe(b.depositedUgnot);

    // Another hunter can immediately claim the reopened slot and earn it
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 50001 }, bid, 2);
    const h2b = computeWorkDigest(DEMO_ADDRESSES.hunter1, bid, 2, 'https://github.com/cocvn157/bounty-pool/pull/12', 'PR 12');
    sim.submitWork({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid, 2, h2b, 'https://github.com/cocvn157/bounty-pool/pull/12');
    sim.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, bid, 2, true, 'Clean');
    expect(sim.voteReview({ address: DEMO_ADDRESSES.rev2, isUserCall: true }, bid, 2, true, 'Approved')).toBe('APPROVED');
    expect(sim.getClaimable(bid, DEMO_ADDRESSES.hunter1)).toBe(350001);
  });

  it('enforces ClaimTTLBlocks on ExpireStaleClaim, protects SUBMITTED slots, and slashes stale claims', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim, 600000, 2, 50001, 15, 100);
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 50001 }, bid, 1);
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter2, isUserCall: true, sentUgnot: 50001 }, bid, 2);

    const h2 = computeWorkDigest(DEMO_ADDRESSES.hunter2, bid, 2, 'https://github.com/cocvn157/bounty-pool/pull/2', 'Done');
    sim.submitWork({ address: DEMO_ADDRESSES.hunter2, isUserCall: true }, bid, 2, h2, 'https://github.com/cocvn157/bounty-pool/pull/2');

    sim.advanceBlocks(15); // exact deadline: still not expired (needs > deadline)
    expect(() =>
      sim.expireStaleClaim({ address: DEMO_ADDRESSES.sponsor, isUserCall: true }, bid, 1),
    ).toThrow(/not expired/);

    sim.advanceBlocks(1); // past deadline
    // Slot 2 is SUBMITTED, cannot be expired
    expect(() =>
      sim.expireStaleClaim({ address: DEMO_ADDRESSES.sponsor, isUserCall: true }, bid, 2),
    ).toThrow(/not in CLAIMED/);

    // Slot 1 is CLAIMED and expired -> slashed & reopened
    const slashed = sim.expireStaleClaim({ address: DEMO_ADDRESSES.hunter2, isUserCall: true }, bid, 1);
    expect(slashed).toBe(50001);
    const b = sim.getBounty(bid);
    expect(b.slots[0].status).toBe('OPEN');
    expect(b.slots[0].slashCount).toBe(1);
    expect(b.slashedTotalUgnot).toBe(50001);
    expect(b.slashedUgnot).toBe(25001);
    expect(sim.getClaimable(bid, DEMO_ADDRESSES.sponsor)).toBe(25000);
  });

  it('allows Sponsor ReclaimExpired only after BountyTTLBlocks and only on OPEN slots', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim, 900000, 3, 30000, 10, 25);

    sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 30000 }, bid, 1);
    const h1 = computeWorkDigest(DEMO_ADDRESSES.hunter1, bid, 1, 'https://github.com/cocvn157/bounty-pool/pull/1', 'Done');
    sim.submitWork({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid, 1, h1, 'https://github.com/cocvn157/bounty-pool/pull/1');

    sim.advanceBlocks(25); // exact expiry, need > expiry
    expect(() =>
      sim.reclaimExpired({ address: DEMO_ADDRESSES.sponsor, isUserCall: true }, bid),
    ).toThrow(/not expired/);

    sim.advanceBlocks(1); // height 1026 > 1025
    expect(() =>
      sim.reclaimExpired({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid),
    ).toThrow(/only bounty sponsor/);

    const reclaimed = sim.reclaimExpired({ address: DEMO_ADDRESSES.sponsor, isUserCall: true }, bid);
    expect(reclaimed).toBe(600000); // slots 2 & 3 only; slot 1 stays SUBMITTED

    const b = sim.getBounty(bid);
    expect(b.slots[0].status).toBe('SUBMITTED');
    expect(b.slots[1].status).toBe('RECLAIMED');
    expect(b.slots[2].status).toBe('RECLAIMED');

    // No open slots left -> calling again reverts
    expect(() =>
      sim.reclaimExpired({ address: DEMO_ADDRESSES.sponsor, isUserCall: true }, bid),
    ).toThrow(/no OPEN un-claimed slots/);
  });

  it('enforces EOA check on ClaimPayout and returns 0 for invalid GetClaimable address', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim);
    expect(sim.getClaimable(bid, 'not-an-address')).toBe(0);
    expect(() =>
      sim.claimPayout({ address: DEMO_ADDRESSES.hunter1, isUserCall: false }, bid),
    ).toThrow(/EOA/);
    expect(() =>
      sim.claimPayout({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 10 }, bid),
    ).toThrow(/does not accept attached ugnot/);
  });
});

describe('Seeded State, Audit Hash Chain, Render() & gnokey CLI', () => {
  it('creates seeded onyx-1 bounties across IN_REVIEW, OPEN (reopened), and COMPLETED', () => {
    const sim = createSeededBountyPoolRealm();
    const list = sim.listBounties();
    expect(list).toHaveLength(3);
    expect(sim.getBounty(1).status).toBe('IN_REVIEW');
    expect(sim.getBounty(2).status).toBe('OPEN');
    expect(sim.getBounty(2).slots[0].slashCount).toBe(1);
    expect(sim.getBounty(3).status).toBe('COMPLETED');
  });

  it('maintains global conservation invariant across all seeded bounties', () => {
    const sim = createSeededBountyPoolRealm();
    const stats = sim.getStats();
    expect(
      stats.totalLockedUgnot +
        stats.totalClaimableUgnot +
        stats.totalClaimedUgnot +
        stats.totalSlashedUgnot,
    ).toBe(stats.totalDepositedUgnot);
  });

  it('maintains continuous SHA-256 hash chaining across all audit entries', () => {
    const sim = createSeededBountyPoolRealm();
    const chronological = [...sim.listAudits()].reverse();
    expect(chronological.length).toBeGreaterThanOrEqual(15);
    for (let i = 1; i < chronological.length; i++) {
      expect(chronological[i].prevDigest).toBe(chronological[i - 1].digest);
      expect(chronological[i].seq).toBe(chronological[i - 1].seq + 1);
    }
  });

  it('renders gnoweb markdown for /, bounty/:id, audit, safety, and 404 routes', () => {
    const sim = createSeededBountyPoolRealm();
    expect(sim.render('')).toContain('BountyPool — Permissionless Bug & Task Bounty Escrow Realm');
    expect(sim.render('bounty/1')).toContain('GnoVM Storage Gas & AVL Cursor Audit');
    expect(sim.render('bounty/2')).toContain('Reopened (1 slash)');
    expect(sim.render('audit')).toContain('SHA-256 Chained Audit Ledger');
    expect(sim.render('safety')).toContain('Zero-Dust Multi-Slot Allocation');
    expect(sim.render('bounty/999')).toContain('404');
    expect(sim.render('bounty/0')).toContain('404');
    expect(sim.render('bad/path')).toContain('404');
  });

  it('outputs valid JSON from GetBountyJSON and GetPoolStatsJSON', () => {
    const sim = createSeededBountyPoolRealm();
    const bJson = JSON.parse(sim.getBountyJSON(1));
    expect(bJson.id).toBe(1);
    expect(bJson.slots).toHaveLength(3);
    expect(bJson.slots[1].approveVotes).toBe(1);
    const sJson = JSON.parse(sim.getPoolStatsJSON());
    expect(sJson.bountyCount).toBe(3);
  });

  it('generates PowerShell gnokey commands for onyx-1, test12, and gnoland-1', () => {
    const onyx = buildGnokeyCommands('onyx-1');
    expect(onyx.addpkgPs).toContain(`gno.land/r/${BUILDER_ADDRESS}/bountypool`);
    expect(onyx.addpkgPs).toContain('-chainid "onyx-1"');
    expect(onyx.postBountyPs).toContain('PostBounty');
    expect(onyx.claimBountyPs).toContain('ClaimBounty');
    expect(onyx.submitWorkPs).toContain('SubmitWork');
    expect(onyx.voteReviewPs).toContain('VoteReview');
    expect(onyx.expireStaleClaimPs).toContain('ExpireStaleClaim');
    expect(onyx.reclaimExpiredPs).toContain('ReclaimExpired');
    expect(onyx.claimPayoutPs).toContain('ClaimPayout');
    expect(onyx.qevalJsonPs).toContain('GetBountyJSON');

    const test12 = buildGnokeyCommands('test-latest');
    const mainnet = buildGnokeyCommands('gnoland-1');
    expect(test12.addpkgPs).toContain('-chainid "test12"');
    expect(mainnet.addpkgPs).toContain('-chainid "gnoland-1"');
    expect(mainnet.qrenderPs).toContain('https://rpc.gno.land:443');
  });
});

describe('Additional Boundary Guards & Edge Cases', () => {
  it('supports single-slot (maxSlots=1) and max-slot (maxSlots=12) zero-dust allocation', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bSingle = setupDefaultBounty(sim, 777777, 1, 10000, 10, 40);
    expect(sim.getBounty(bSingle).slots).toHaveLength(1);
    expect(sim.getBounty(bSingle).slots[0].rewardUgnot).toBe(777777);

    const bMax = setupDefaultBounty(sim, 1000007, 12, 10000, 10, 40);
    const slots = sim.getBounty(bMax).slots;
    expect(slots).toHaveLength(12);
    expect(slots.reduce((acc, s) => acc + s.rewardUgnot, 0)).toBe(1000007);
  });

  it('rejects specURI > 280 chars and invalid reviewer addresses or >9 reviewers', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 100000 },
        'Long Spec',
        'x'.repeat(281),
        REVS,
        2,
        1,
        10000,
        10,
        40,
      ),
    ).toThrow(/specURI/);

    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 100000 },
        'Bad Rev',
        '',
        'g1invalidaddress',
        1,
        1,
        10000,
        10,
        40,
      ),
    ).toThrow(/invalid reviewer/);

    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 100000 },
        'Empty Rev',
        '',
        ' , ',
        1,
        1,
        10000,
        10,
        40,
      ),
    ).toThrow(/1\.\.9 reviewers/);
  });

  it('rejects out-of-range slotIdx and unknown bountyId across calls', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim);
    expect(() =>
      sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 50000 }, bid, 0),
    ).toThrow(/out of bounds/);
    expect(() =>
      sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 50000 }, bid, 4),
    ).toThrow(/out of bounds/);
    expect(() =>
      sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 50000 }, 999, 1),
    ).toThrow(/bounty not found/);
  });

  it('rejects deliverableURI shorter than 3 chars or longer than 280 chars', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim);
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 50000 }, bid, 1);
    const h = computeWorkDigest(DEMO_ADDRESSES.hunter1, bid, 1, 'https://example.com/pr/1', 'ok');
    expect(() =>
      sim.submitWork({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid, 1, h, 'ab'),
    ).toThrow(/deliverableURI/);
    expect(() =>
      sim.submitWork({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid, 1, h, 'u'.repeat(281)),
    ).toThrow(/deliverableURI/);
  });

  it('rejects VoteReview on OPEN or CLAIMED slots and rejects short rationale', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim);
    expect(() =>
      sim.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, bid, 1, true, 'LGTM'),
    ).toThrow(/not in SUBMITTED/);

    sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 50000 }, bid, 1);
    expect(() =>
      sim.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, bid, 1, true, 'LGTM'),
    ).toThrow(/not in SUBMITTED/);

    const h = computeWorkDigest(DEMO_ADDRESSES.hunter1, bid, 1, 'https://example.com/pr/1', 'ok');
    sim.submitWork({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid, 1, h, 'https://example.com/pr/1');
    expect(() =>
      sim.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, bid, 1, true, 'ok'),
    ).toThrow(/rationale/);
  });

  it('rejects ExpireStaleClaim on OPEN, APPROVED, and RECLAIMED slots', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim, 600000, 2, 50000, 10, 20);
    expect(() =>
      sim.expireStaleClaim({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid, 1),
    ).toThrow(/not in CLAIMED/);

    sim.advanceBlocks(21);
    sim.reclaimExpired({ address: DEMO_ADDRESSES.sponsor, isUserCall: true }, bid);
    expect(() =>
      sim.expireStaleClaim({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, bid, 1),
    ).toThrow(/not in CLAIMED/);
  });

  it('rejects attached ugnot on VoteReview, ExpireStaleClaim, and ReclaimExpired', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim, 600000, 1, 50000, 10, 20);
    expect(() =>
      sim.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true, sentUgnot: 1 }, bid, 1, true, 'Valid'),
    ).toThrow(/does not accept attached ugnot/);
    expect(() =>
      sim.expireStaleClaim({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 1 }, bid, 1),
    ).toThrow(/does not accept attached ugnot/);
    expect(() =>
      sim.reclaimExpired({ address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 1 }, bid),
    ).toThrow(/does not accept attached ugnot/);
  });

  it('preserves strict conservation across 3 consecutive slash-and-reopen cycles before final approval', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim, 500000, 1, 30001, 10, 200);

    // Cycle 1: stale claim expire
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 30001 }, bid, 1);
    sim.advanceBlocks(11);
    sim.expireStaleClaim({ address: DEMO_ADDRESSES.hunter2, isUserCall: true }, bid, 1);

    // Cycle 2: rejected by reviewer quorum
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter2, isUserCall: true, sentUgnot: 30001 }, bid, 1);
    const hBad = computeWorkDigest(DEMO_ADDRESSES.hunter2, bid, 1, 'https://example.com/pr/bad', 'bad');
    sim.submitWork({ address: DEMO_ADDRESSES.hunter2, isUserCall: true }, bid, 1, hBad, 'https://example.com/pr/bad');
    sim.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, bid, 1, false, 'Fails tests');
    sim.voteReview({ address: DEMO_ADDRESSES.rev2, isUserCall: true }, bid, 1, false, 'Confirmed fail');

    // Cycle 3: stale claim expire again
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 30001 }, bid, 1);
    sim.advanceBlocks(11);
    sim.expireStaleClaim({ address: DEMO_ADDRESSES.sponsor, isUserCall: true }, bid, 1);

    // Final cycle: approved and claimed
    sim.claimBounty({ address: DEMO_ADDRESSES.hunter2, isUserCall: true, sentUgnot: 30001 }, bid, 1);
    const hGood = computeWorkDigest(DEMO_ADDRESSES.hunter2, bid, 1, 'https://example.com/pr/good', 'good');
    sim.submitWork({ address: DEMO_ADDRESSES.hunter2, isUserCall: true }, bid, 1, hGood, 'https://example.com/pr/good');
    sim.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, bid, 1, true, 'Clean PR');
    sim.voteReview({ address: DEMO_ADDRESSES.rev3, isUserCall: true }, bid, 1, true, 'All green');

    expect(sim.claimPayout({ address: DEMO_ADDRESSES.hunter2, isUserCall: true }, bid)).toBe(530001);
    expect(sim.claimPayout({ address: DEMO_ADDRESSES.sponsor, isUserCall: true }, bid)).toBe(45000); // 3 * 15000
    const b = sim.getBounty(bid);
    expect(b.slots[0].slashCount).toBe(3);
    expect(b.slashedTotalUgnot).toBe(90003);
    expect(b.slashedUgnot).toBe(45003);
    expect(b.lockedUgnot + b.claimableUgnot + b.claimedUgnot + b.slashedUgnot).toBe(b.depositedUgnot);
  });

  it('rejects non-positive advanceBlocks', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    expect(() => sim.advanceBlocks(0)).toThrow(/positive integer/);
    expect(() => sim.advanceBlocks(-2)).toThrow(/positive integer/);
  });

  it('shows EXPIRED status label when bounty TTL passes with OPEN slots remaining', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim, 300000, 1, 20000, 10, 15);
    expect(sim.getBounty(bid).status).toBe('OPEN');
    sim.advanceBlocks(16);
    expect(sim.getBounty(bid).status).toBe('EXPIRED');
    expect(sim.render('')).toContain('EXPIRED');
  });

  it('rejects >9 reviewers on PostBounty and returns RECLAIMED status after full reclaim', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const tenRevs = Array.from({ length: 10 }, () => DEMO_ADDRESSES.rev1).join(',');
    expect(() =>
      sim.postBounty(
        { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 100000 },
        'Too many reviewers',
        '',
        tenRevs,
        6,
        1,
        10000,
        10,
        40,
      ),
    ).toThrow();

    const bid = setupDefaultBounty(sim, 300000, 2, 20000, 10, 15);
    sim.advanceBlocks(16);
    expect(sim.reclaimExpired({ address: DEMO_ADDRESSES.sponsor, isUserCall: true }, bid)).toBe(300000);
    expect(sim.getBounty(bid).status).toBe('RECLAIMED');
  });

  it('computes identical GetPoolStatsJSON conservation fields after Sponsor payout claim', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    const bid = setupDefaultBounty(sim, 400000, 1, 20000, 10, 15);
    sim.advanceBlocks(16);
    sim.reclaimExpired({ address: DEMO_ADDRESSES.sponsor, isUserCall: true }, bid);
    sim.claimPayout({ address: DEMO_ADDRESSES.sponsor, isUserCall: true }, bid);
    const stats = JSON.parse(sim.getPoolStatsJSON());
    expect(stats.totalDepositedUgnot).toBe(400000);
    expect(stats.totalClaimedUgnot).toBe(400000);
    expect(stats.totalLockedUgnot).toBe(0);
    expect(stats.totalClaimableUgnot).toBe(0);
  });

  it('throws on GetBountyJSON for non-existent bounty ID', () => {
    const sim = new BountyPoolRealm('onyx-1', 1000);
    expect(() => sim.getBountyJSON(42)).toThrow(/bounty not found/);
  });
});
