import { isValidGnoAddress } from './bech32';
import { sha256Hex } from './sha256';

export const DENOM_UGNOT = 'ugnot';
export const MAX_TITLE_LEN = 96;
export const MAX_URI_LEN = 280;
export const MAX_NOTE_LEN = 280;
export const MAX_SLOTS = 12;
export const MAX_REVIEWERS = 9;
export const MAX_CLAIM_TTL_BLOCKS = 500_000;
export const MAX_BOUNTY_TTL_BLOCKS = 1_000_000;
export const BPS_DENOMINATOR = 10_000;
export const GENESIS_AUDIT_DIGEST =
  '0000000000000000000000000000000000000000000000000000000000000000';

export const DEMO_ADDRESSES = {
  sponsor: 'g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5',
  hunter1: 'g1us8428u2a5satrlxzagqqa5m6vmuze025anjlj',
  hunter2: 'g10p5yt46ypn5wey48zqevauwjlyaghh5vtdz7yg',
  rev1: 'g1ecely4gjy0yl6s9kt409ll330q9hk2lj9ls3ec',
  rev2: 'g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4',
  rev3: 'g1wymu47drhr0kuq2098m792lytgtj2nyx77yrsm',
} as const;

export type SlotStatus = 'OPEN' | 'CLAIMED' | 'SUBMITTED' | 'APPROVED' | 'RECLAIMED';
export type BountyStatusLabel =
  | 'OPEN'
  | 'CLAIMED'
  | 'IN_REVIEW'
  | 'EXPIRED'
  | 'COMPLETED'
  | 'RECLAIMED';

export interface CallerContext {
  address: string;
  isUserCall: boolean;
  sentUgnot?: number;
}

export interface ReviewVote {
  reviewer: string;
  approve: boolean;
  rationale: string;
  height: number;
}

export interface BountySlot {
  index: number;
  rewardUgnot: number;
  status: SlotStatus;
  hunter: string;
  claimBondLocked: number;
  claimedHeight: number;
  claimDeadlineBlk: number;
  workHashHex: string;
  deliverableURI: string;
  submittedHeight: number;
  approveVotes: number;
  rejectVotes: number;
  votes: ReviewVote[];
  resolvedHeight: number;
  resolutionNote: string;
  slashCount: number;
  lastSlashReason: string;
}

export interface Bounty {
  id: number;
  title: string;
  specURI: string;
  status: BountyStatusLabel;
  sponsor: string;
  reviewers: string[];
  quorumThreshold: number;
  maxSlots: number;
  claimBondUgnot: number;
  claimTTLBlocks: number;
  bountyTTLBlocks: number;
  createdAtBlk: number;
  expiresAtBlk: number;
  totalRewardUgnot: number;
  depositedUgnot: number;
  lockedUgnot: number;
  claimableUgnot: number;
  claimedUgnot: number;
  slashedUgnot: number;
  slashedTotalUgnot: number;
  approvedCount: number;
  reclaimedCount: number;
  slots: BountySlot[];
  participantAddrs: string[];
  claimableByAddr: Record<string, number>;
}

export interface AuditEntry {
  seq: number;
  height: number;
  action: string;
  bountyId: number;
  slotIdx: number;
  actor: string;
  amountUgnot: number;
  note: string;
  prevDigest: string;
  digest: string;
}

export interface PoolStats {
  chainId: string;
  blockHeight: number;
  bountyCount: number;
  auditCount: number;
  totalDepositedUgnot: number;
  totalLockedUgnot: number;
  totalClaimableUgnot: number;
  totalClaimedUgnot: number;
  totalSlashedUgnot: number;
  totalSlashedBondGrossUgnot: number;
  latestAuditDigest: string;
}

function requireCond(cond: boolean, msg: string): void {
  if (!cond) {
    throw new Error(msg);
  }
}

function isValidHex64(s: string): boolean {
  return /^[0-9a-f]{64}$/.test(s);
}

function mulDivBps(amount: number, bps: number): number {
  requireCond(
    Number.isSafeInteger(amount) && amount >= 0 && bps >= 0 && bps <= BPS_DENOMINATOR,
    'invalid bps input',
  );
  return Math.floor((amount * bps) / BPS_DENOMINATOR);
}

function shortDigest(d: string): string {
  if (d.length <= 16) return d;
  return `${d.slice(0, 10)}...${d.slice(-6)}`;
}

function shortAddr(a: string): string {
  if (a.length <= 14) return a;
  return `${a.slice(0, 8)}...${a.slice(-4)}`;
}

function computeStatusLabel(b: Bounty, curHeight: number): BountyStatusLabel {
  if (b.approvedCount + b.reclaimedCount === b.slots.length) {
    return b.reclaimedCount === b.slots.length ? 'RECLAIMED' : 'COMPLETED';
  }
  if (b.slots.some((s) => s.status === 'SUBMITTED')) return 'IN_REVIEW';
  if (b.slots.some((s) => s.status === 'CLAIMED')) return 'CLAIMED';
  if (curHeight > b.expiresAtBlk) return 'EXPIRED';
  return 'OPEN';
}

export function computeWorkDigest(
  hunterStr: string,
  bountyId: number,
  slotIdx: number,
  deliverableURI: string,
  summary: string,
): string {
  const preimage = `bountypool:v1|${hunterStr.trim()}|${bountyId}|${slotIdx}|${deliverableURI.trim()}|${summary.trim()}`;
  return sha256Hex(preimage);
}

export class BountyPoolRealm {
  readonly chainId: string;
  blockHeight: number;
  private bounties = new Map<number, Bounty>();
  private claimableByKey = new Map<string, number>();
  private balances = new Map<string, number>();
  private audits: AuditEntry[] = [];
  private nextBountyId = 1;
  private nextAuditSeq = 1;
  private latestAuditDigest = GENESIS_AUDIT_DIGEST;
  private totalDepositedUgnot = 0;
  private totalLockedUgnot = 0;
  private totalClaimableUgnot = 0;
  private totalClaimedUgnot = 0;
  private totalSlashedUgnot = 0;
  private totalSlashedBondGrossUgnot = 0;

  constructor(chainId = 'onyx-1', initialHeight = 148200) {
    this.chainId = chainId;
    this.blockHeight = initialHeight;
  }

  advanceBlocks(blocks: number): number {
    requireCond(Number.isInteger(blocks) && blocks > 0, 'blocks must be a positive integer');
    this.blockHeight += blocks;
    return this.blockHeight;
  }

  getBalance(addr: string): number {
    return this.balances.get(addr) ?? 0;
  }

  getClaimable(bountyId: number, addrStr: string): number {
    const clean = addrStr.trim();
    if (!isValidGnoAddress(clean)) return 0;
    return this.claimableByKey.get(`${bountyId}:${clean}`) ?? 0;
  }

  postBounty(
    caller: CallerContext,
    title: string,
    specURI: string,
    reviewersCSV: string,
    quorumThreshold: number,
    maxSlots: number,
    claimBondUgnot: number,
    claimTTLBlocks: number,
    bountyTTLBlocks: number,
  ): number {
    requireCond(caller.isUserCall, 'PostBounty must be called directly by an EOA (maketx call)');
    const sponsor = caller.address.trim();
    requireCond(isValidGnoAddress(sponsor), 'invalid sponsor address');

    const cleanTitle = title.trim();
    const cleanSpec = specURI.trim();
    requireCond(cleanTitle.length >= 3 && cleanTitle.length <= MAX_TITLE_LEN, 'title must be 3..96 chars');
    requireCond(cleanSpec.length <= MAX_URI_LEN, 'specURI must be <= 280 chars');

    const reviewers = this.parseReviewers(reviewersCSV, sponsor);
    requireCond(
      Number.isInteger(quorumThreshold) &&
        quorumThreshold > Math.floor(reviewers.length / 2) &&
        quorumThreshold <= reviewers.length,
      'quorumThreshold must be a strict majority within reviewer count',
    );

    requireCond(Number.isInteger(maxSlots) && maxSlots >= 1 && maxSlots <= MAX_SLOTS, 'maxSlots must be 1..12');
    requireCond(Number.isInteger(claimBondUgnot) && claimBondUgnot > 0, 'claimBondUgnot must be positive');
    requireCond(
      Number.isInteger(claimTTLBlocks) && claimTTLBlocks >= 1 && claimTTLBlocks <= MAX_CLAIM_TTL_BLOCKS,
      'claimTTLBlocks must be 1..500000',
    );
    requireCond(
      Number.isInteger(bountyTTLBlocks) &&
        bountyTTLBlocks >= claimTTLBlocks &&
        bountyTTLBlocks <= MAX_BOUNTY_TTL_BLOCKS,
      'bountyTTLBlocks must be >= claimTTLBlocks and <= 1000000',
    );

    const totalReward = caller.sentUgnot ?? 0;
    requireCond(
      Number.isSafeInteger(totalReward) && totalReward >= maxSlots,
      'PostBounty requires attached ugnot >= maxSlots',
    );

    const slots = this.buildSlots(maxSlots, totalReward);
    const bountyId = this.nextBountyId++;
    const expiresAtBlk = this.blockHeight + bountyTTLBlocks;

    const bounty: Bounty = {
      id: bountyId,
      title: cleanTitle,
      specURI: cleanSpec,
      status: 'OPEN',
      sponsor,
      reviewers,
      quorumThreshold,
      maxSlots,
      claimBondUgnot,
      claimTTLBlocks,
      bountyTTLBlocks,
      createdAtBlk: this.blockHeight,
      expiresAtBlk,
      totalRewardUgnot: totalReward,
      depositedUgnot: totalReward,
      lockedUgnot: totalReward,
      claimableUgnot: 0,
      claimedUgnot: 0,
      slashedUgnot: 0,
      slashedTotalUgnot: 0,
      approvedCount: 0,
      reclaimedCount: 0,
      slots,
      participantAddrs: [sponsor],
      claimableByAddr: { [sponsor]: 0 },
    };

    this.assertConservation(bounty);
    this.bounties.set(bountyId, bounty);
    this.totalDepositedUgnot += totalReward;
    this.totalLockedUgnot += totalReward;

    this.appendAudit(
      'BOUNTY_POSTED',
      bountyId,
      0,
      sponsor,
      totalReward,
      `slots=${maxSlots} quorum=${quorumThreshold}/${reviewers.length} bond=${claimBondUgnot} ttl=${claimTTLBlocks}/${bountyTTLBlocks}`,
    );

    return bountyId;
  }

  claimBounty(caller: CallerContext, bountyId: number, slotIdx: number): number {
    requireCond(caller.isUserCall, 'ClaimBounty must be called directly by an EOA');
    const hunter = caller.address.trim();
    requireCond(isValidGnoAddress(hunter), 'invalid hunter address');

    const b = this.mustGetBounty(bountyId);
    requireCond(hunter !== b.sponsor, 'sponsor cannot claim own bounty');
    requireCond(!b.reviewers.includes(hunter), 'appointed reviewer cannot claim bounty slot');
    requireCond(this.blockHeight <= b.expiresAtBlk, 'bounty TTL has already expired');

    const s = this.mustGetSlot(b, slotIdx);
    requireCond(s.status === 'OPEN', 'bounty slot is not OPEN');

    const attached = caller.sentUgnot ?? 0;
    requireCond(attached === b.claimBondUgnot, 'ClaimBounty requires exact ClaimBondUgnot attached');

    const deadline = this.blockHeight + b.claimTTLBlocks;
    s.status = 'CLAIMED';
    s.hunter = hunter;
    s.claimBondLocked = attached;
    s.claimedHeight = this.blockHeight;
    s.claimDeadlineBlk = deadline;
    s.workHashHex = '';
    s.deliverableURI = '';
    s.submittedHeight = 0;
    s.approveVotes = 0;
    s.rejectVotes = 0;
    s.votes = [];

    this.ensureParticipant(b, hunter);
    b.depositedUgnot += attached;
    b.lockedUgnot += attached;
    this.totalDepositedUgnot += attached;
    this.totalLockedUgnot += attached;

    this.assertConservation(b);
    this.appendAudit('BOUNTY_CLAIMED', bountyId, slotIdx, hunter, attached, `claim_deadline=#${deadline}`);
    return deadline;
  }

  submitWork(
    caller: CallerContext,
    bountyId: number,
    slotIdx: number,
    workHashHex: string,
    deliverableURI: string,
  ): void {
    requireCond(caller.isUserCall, 'SubmitWork must be called directly by an EOA');
    requireCond((caller.sentUgnot ?? 0) === 0, 'SubmitWork does not accept attached ugnot');

    const b = this.mustGetBounty(bountyId);
    const s = this.mustGetSlot(b, slotIdx);
    requireCond(s.status === 'CLAIMED', 'bounty slot is not in CLAIMED state');
    requireCond(caller.address.trim() === s.hunter, 'only active slot hunter can submit work');
    requireCond(this.blockHeight <= s.claimDeadlineBlk, 'claim TTL has already expired');

    const cleanHash = workHashHex.trim().toLowerCase();
    requireCond(isValidHex64(cleanHash), 'workHashHex must be a 64-character lowercase SHA-256 hex digest');
    const cleanURI = deliverableURI.trim();
    requireCond(cleanURI.length >= 3 && cleanURI.length <= MAX_URI_LEN, 'deliverableURI must be 3..280 chars');

    s.status = 'SUBMITTED';
    s.workHashHex = cleanHash;
    s.deliverableURI = cleanURI;
    s.submittedHeight = this.blockHeight;
    s.approveVotes = 0;
    s.rejectVotes = 0;
    s.votes = [];

    this.appendAudit(
      'WORK_SUBMITTED',
      bountyId,
      slotIdx,
      caller.address.trim(),
      s.rewardUgnot,
      `hash=${cleanHash.slice(0, 12)} uri=${cleanURI}`,
    );
  }

  voteReview(
    caller: CallerContext,
    bountyId: number,
    slotIdx: number,
    approve: boolean,
    rationale: string,
  ): 'VOTED' | 'APPROVED' | 'REOPENED' {
    requireCond(caller.isUserCall, 'VoteReview must be called directly by an EOA');
    requireCond((caller.sentUgnot ?? 0) === 0, 'VoteReview does not accept attached ugnot');
    const rev = caller.address.trim();

    const b = this.mustGetBounty(bountyId);
    requireCond(b.reviewers.includes(rev), 'caller is not an appointed reviewer for this bounty');

    const s = this.mustGetSlot(b, slotIdx);
    requireCond(s.status === 'SUBMITTED', 'bounty slot is not in SUBMITTED state');
    requireCond(!s.votes.some((v) => v.reviewer === rev), 'reviewer already voted on this submission');

    const cleanRationale = rationale.trim();
    requireCond(cleanRationale.length >= 3 && cleanRationale.length <= MAX_NOTE_LEN, 'rationale must be 3..280 chars');

    s.votes.push({
      reviewer: rev,
      approve,
      rationale: cleanRationale,
      height: this.blockHeight,
    });
    if (approve) {
      s.approveVotes += 1;
    } else {
      s.rejectVotes += 1;
    }

    this.appendAudit(
      'REVIEW_VOTE',
      bountyId,
      slotIdx,
      rev,
      0,
      `approve=${approve} tally=${s.approveVotes}/${b.quorumThreshold}|${s.rejectVotes}/${b.quorumThreshold} ${cleanRationale}`,
    );

    if (s.approveVotes >= b.quorumThreshold) {
      const hunter = s.hunter;
      const bond = s.claimBondLocked;
      const payout = s.rewardUgnot + bond;

      s.status = 'APPROVED';
      s.claimBondLocked = 0;
      s.resolvedHeight = this.blockHeight;
      s.resolutionNote = 'Reviewer quorum approved deliverable; reward + claim bond unlocked';

      b.lockedUgnot -= payout;
      this.totalLockedUgnot -= payout;
      this.addClaimable(b, hunter, payout);
      b.approvedCount += 1;

      this.assertConservation(b);
      this.appendAudit(
        'SLOT_APPROVED',
        bountyId,
        slotIdx,
        rev,
        payout,
        `hunter=${hunter} reward=${s.rewardUgnot} bond_refund=${bond}`,
      );
      return 'APPROVED';
    }

    if (s.rejectVotes >= b.quorumThreshold) {
      const slashedHunter = s.hunter;
      const bond = s.claimBondLocked;
      this.slashClaimBond(b, s, bond, 'Submission rejected by reviewer quorum');
      this.assertConservation(b);
      this.appendAudit(
        'SLOT_REJECTED_REOPENED',
        bountyId,
        slotIdx,
        rev,
        bond,
        `slashed_hunter=${slashedHunter} bond_slashed=${bond} slot_reopened=true`,
      );
      return 'REOPENED';
    }

    return 'VOTED';
  }

  expireStaleClaim(caller: CallerContext, bountyId: number, slotIdx: number): number {
    requireCond(caller.isUserCall, 'ExpireStaleClaim must be called directly by an EOA');
    requireCond((caller.sentUgnot ?? 0) === 0, 'ExpireStaleClaim does not accept attached ugnot');

    const b = this.mustGetBounty(bountyId);
    const s = this.mustGetSlot(b, slotIdx);
    requireCond(s.status === 'CLAIMED', 'bounty slot is not in CLAIMED state');
    requireCond(this.blockHeight > s.claimDeadlineBlk, 'claim TTL has not expired yet');

    const slashedHunter = s.hunter;
    const bond = s.claimBondLocked;
    this.slashClaimBond(b, s, bond, 'Claim TTL expired without deliverable submission');
    this.assertConservation(b);

    this.appendAudit(
      'CLAIM_EXPIRED_SLASHED',
      bountyId,
      slotIdx,
      caller.address.trim(),
      bond,
      `slashed_hunter=${slashedHunter} bond_slashed=${bond} slot_reopened=true`,
    );
    return bond;
  }

  reclaimExpired(caller: CallerContext, bountyId: number): number {
    requireCond(caller.isUserCall, 'ReclaimExpired must be called directly by an EOA');
    requireCond((caller.sentUgnot ?? 0) === 0, 'ReclaimExpired does not accept attached ugnot');

    const b = this.mustGetBounty(bountyId);
    requireCond(caller.address.trim() === b.sponsor, 'only bounty sponsor can reclaim expired slots');
    requireCond(this.blockHeight > b.expiresAtBlk, 'bounty TTL has not expired yet');

    let reclaimed = 0;
    let reclaimedCount = 0;
    for (const s of b.slots) {
      if (s.status === 'OPEN') {
        s.status = 'RECLAIMED';
        s.resolvedHeight = this.blockHeight;
        s.resolutionNote = 'Unclaimed slot reclaimed by sponsor after bounty TTL expiry';
        reclaimed += s.rewardUgnot;
        reclaimedCount += 1;
      }
    }
    requireCond(reclaimed > 0 && reclaimedCount > 0, 'no OPEN un-claimed slots available to reclaim');

    b.lockedUgnot -= reclaimed;
    this.totalLockedUgnot -= reclaimed;
    this.addClaimable(b, b.sponsor, reclaimed);
    b.reclaimedCount += reclaimedCount;

    this.assertConservation(b);
    this.appendAudit(
      'BOUNTY_RECLAIMED',
      bountyId,
      0,
      b.sponsor,
      reclaimed,
      `reclaimed_slots=${reclaimedCount}`,
    );
    return reclaimed;
  }

  claimPayout(caller: CallerContext, bountyId: number): number {
    requireCond(caller.isUserCall, 'ClaimPayout must be called directly by an EOA');
    const addr = caller.address.trim();
    requireCond(isValidGnoAddress(addr), 'invalid caller address');
    requireCond((caller.sentUgnot ?? 0) === 0, 'ClaimPayout does not accept attached ugnot');

    const b = this.mustGetBounty(bountyId);
    const key = `${bountyId}:${addr}`;
    const amount = this.claimableByKey.get(key) ?? 0;
    requireCond(amount > 0, 'no claimable payout remaining for caller');

    // Checks-Effects-Interactions: zero claimable balance before updating external balance
    this.claimableByKey.set(key, 0);
    b.claimableByAddr[addr] = 0;
    b.claimableUgnot -= amount;
    b.claimedUgnot += amount;
    this.totalClaimableUgnot -= amount;
    this.totalClaimedUgnot += amount;

    this.assertConservation(b);
    this.appendAudit('PAYOUT_CLAIMED', bountyId, 0, addr, amount, b.title);

    this.balances.set(addr, (this.balances.get(addr) ?? 0) + amount);
    return amount;
  }

  getBounty(bountyId: number): Bounty {
    const b = this.mustGetBounty(bountyId);
    const claimableByAddr: Record<string, number> = {};
    for (const addr of b.participantAddrs) {
      claimableByAddr[addr] = this.getClaimable(b.id, addr);
    }
    return {
      ...b,
      status: computeStatusLabel(b, this.blockHeight),
      reviewers: [...b.reviewers],
      participantAddrs: [...b.participantAddrs],
      claimableByAddr,
      slots: b.slots.map((s) => ({ ...s, votes: s.votes.map((v) => ({ ...v })) })),
    };
  }

  listBounties(): Bounty[] {
    return Array.from(this.bounties.keys())
      .sort((a, b) => b - a)
      .map((id) => this.getBounty(id));
  }

  listAudits(): AuditEntry[] {
    return [...this.audits].reverse().map((a) => ({ ...a }));
  }

  getStats(): PoolStats {
    return {
      chainId: this.chainId,
      blockHeight: this.blockHeight,
      bountyCount: this.bounties.size,
      auditCount: this.audits.length,
      totalDepositedUgnot: this.totalDepositedUgnot,
      totalLockedUgnot: this.totalLockedUgnot,
      totalClaimableUgnot: this.totalClaimableUgnot,
      totalClaimedUgnot: this.totalClaimedUgnot,
      totalSlashedUgnot: this.totalSlashedUgnot,
      totalSlashedBondGrossUgnot: this.totalSlashedBondGrossUgnot,
      latestAuditDigest: this.latestAuditDigest,
    };
  }

  getPoolStatsJSON(): string {
    return JSON.stringify(this.getStats());
  }

  getBountyJSON(bountyId: number): string {
    const b = this.getBounty(bountyId);
    return JSON.stringify({
      id: b.id,
      title: b.title,
      specURI: b.specURI,
      status: b.status,
      sponsor: b.sponsor,
      quorumThreshold: b.quorumThreshold,
      maxSlots: b.maxSlots,
      claimBondUgnot: b.claimBondUgnot,
      claimTTLBlocks: b.claimTTLBlocks,
      bountyTTLBlocks: b.bountyTTLBlocks,
      createdAtBlk: b.createdAtBlk,
      expiresAtBlk: b.expiresAtBlk,
      totalRewardUgnot: b.totalRewardUgnot,
      depositedUgnot: b.depositedUgnot,
      lockedUgnot: b.lockedUgnot,
      claimableUgnot: b.claimableUgnot,
      claimedUgnot: b.claimedUgnot,
      slashedUgnot: b.slashedUgnot,
      slashedTotalUgnot: b.slashedTotalUgnot,
      reviewers: b.reviewers,
      slots: b.slots.map((s) => ({
        index: s.index,
        rewardUgnot: s.rewardUgnot,
        status: s.status,
        hunter: s.hunter,
        claimBondLocked: s.claimBondLocked,
        claimedHeight: s.claimedHeight,
        claimDeadlineBlk: s.claimDeadlineBlk,
        workHashHex: s.workHashHex,
        deliverableURI: s.deliverableURI,
        submittedHeight: s.submittedHeight,
        approveVotes: s.approveVotes,
        rejectVotes: s.rejectVotes,
        slashCount: s.slashCount,
        resolvedHeight: s.resolvedHeight,
        resolutionNote: s.resolutionNote,
      })),
    });
  }

  render(path: string): string {
    const clean = path.trim().replace(/^\/+|\/+$/g, '');
    if (clean === '') {
      return this.renderHome();
    }
    const parts = clean.split('/');
    if (parts.length === 2 && parts[0] === 'bounty') {
      const id = Number(parts[1]);
      if (!Number.isInteger(id) || id <= 0) {
        return '# 404 — Invalid Bounty ID\n\nExpected `/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/bountypool:bounty/<id>`.';
      }
      return this.renderBounty(id);
    }
    if (parts.length === 1 && parts[0] === 'audit') {
      return this.renderAudit();
    }
    if (parts.length === 1 && parts[0] === 'safety') {
      return this.renderSafety();
    }
    return '# 404 — Route Not Found\n\nAvailable routes: `/`, `bounty/<id>`, `audit`, `safety`.';
  }

  private renderHome(): string {
    const s = this.getStats();
    const lines: string[] = [
      '# BountyPool — Permissionless Bug & Task Bounty Escrow Realm',
      '',
      'Permissionless task/bug bounty pools on Gno.land with anti-spam claim bonds, exclusive block-height claim TTLs, SHA-256 deliverable proofs, reviewer quorum payouts, and permissionless stale-claim slashing.',
      '',
      '| Pool Metric | Value |',
      '|---|---|',
      `| Chain / Block Height | \`${s.chainId}\` @ \`#${s.blockHeight}\` |`,
      `| Bounties / Audit Events | \`${s.bountyCount}\` bounties · \`${s.auditCount}\` events |`,
      `| Total Deposited | \`${s.totalDepositedUgnot} ugnot\` |`,
      `| Locked Rewards + Claim Bonds | \`${s.totalLockedUgnot} ugnot\` |`,
      `| Claimable Pull Balances | \`${s.totalClaimableUgnot} ugnot\` |`,
      `| Claimed Payouts | \`${s.totalClaimedUgnot} ugnot\` |`,
      `| Slashed Treasury / Gross Slashed | \`${s.totalSlashedUgnot} ugnot\` / \`${s.totalSlashedBondGrossUgnot} ugnot\` |`,
      `| Audit Chain Head | \`${shortDigest(s.latestAuditDigest)}\` |`,
      '',
      '## Navigation',
      '',
      '- [Audit Trail (:audit)](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/bountypool:audit)',
      '- [Safety & Conservation Invariants (:safety)](/r/g1fhl5xrwkjy3enekd3puz5w8j2d4252uwhewdf4/bountypool:safety)',
      '',
      '## Active & Settled Bounties',
      '',
    ];

    const list = this.listBounties();
    if (list.length === 0) {
      lines.push(
        '_No bounties posted yet. Call `PostBounty` with attached ugnot reward to open a bounty pool._',
        '',
      );
    } else {
      lines.push(
        '| Bounty | Title | Status | Reward | Slots | Claim Bond | Claim TTL | Expiry | Detail |',
        '|---|---|---|---|---|---|---|---|---|',
      );
      for (const b of list) {
        lines.push(
          `| #${b.id} | ${b.title} | \`${b.status}\` | ${b.totalRewardUgnot} | ${b.approvedCount}/${b.maxSlots} | ${b.claimBondUgnot} | ${b.claimTTLBlocks} blk | #${b.expiresAtBlk} | [View](:bounty/${b.id}) |`,
        );
      }
      lines.push('');
    }

    lines.push('## Recent Audit Events', '', this.renderAuditTable(6));
    return lines.join('\n');
  }

  private renderBounty(id: number): string {
    const raw = this.bounties.get(id);
    if (!raw) {
      return `# 404 — Bounty #${id} Not Found\n\n[Back to BountyPool](:)`;
    }
    const b = this.getBounty(id);
    const lines: string[] = [
      `# Bounty #${b.id} — ${b.title}`,
      '',
    ];
    if (b.specURI) {
      lines.push(`Spec URI: \`${b.specURI}\``, '');
    }
    lines.push(
      '| Field | Value |',
      '|---|---|',
      `| Status | \`${b.status}\` (${b.approvedCount} approved, ${b.reclaimedCount} reclaimed of ${b.maxSlots} slots) |`,
      `| Sponsor | \`${b.sponsor}\` |`,
      `| Reviewer Quorum | \`${b.quorumThreshold} of ${b.reviewers.length}\` reviewers |`,
      `| Claim Bond / Claim TTL | \`${b.claimBondUgnot} ugnot\` / \`${b.claimTTLBlocks} blocks\` |`,
      `| Bounty Expiry Block | \`#${b.expiresAtBlk}\` (current \`#${this.blockHeight}\`) |`,
      `| Slashed Bonds Gross (\`SlashedTotalUgnot\`) | \`${b.slashedTotalUgnot} ugnot\` |`,
      `| Conservation (\`Locked + Claimable + Claimed + Slashed == Deposited\`) | \`${b.lockedUgnot} + ${b.claimableUgnot} + ${b.claimedUgnot} + ${b.slashedUgnot} == ${b.depositedUgnot} ugnot\` |`,
      '',
      '## Bounty Slots',
      '',
      '| Slot | Reward | Status | Hunter | Claim Deadline | Proof / Review |',
      '|---|---|---|---|---|---|',
    );
    for (const s of b.slots) {
      const hunterCol = s.hunter ? `\`${shortAddr(s.hunter)}\`` : '-';
      const deadlineCol = s.claimDeadlineBlk > 0 ? `#${s.claimDeadlineBlk}` : '-';
      let proofCol = '-';
      if (s.status === 'SUBMITTED') {
        proofCol = `\`${shortDigest(s.workHashHex)}\` (${s.approveVotes}A/${s.rejectVotes}R)`;
      } else if (s.workHashHex) {
        proofCol = `\`${shortDigest(s.workHashHex)}\``;
      } else if (s.slashCount > 0) {
        proofCol = `Reopened (${s.slashCount} slash)`;
      }
      lines.push(
        `| #${s.index} | ${s.rewardUgnot} ugnot | \`${s.status}\` | ${hunterCol} | ${deadlineCol} | ${proofCol} |`,
      );
    }
    lines.push('', '## Participant Pull Balances', '', '| Participant | Claimable |', '|---|---|');
    for (const addr of b.participantAddrs) {
      lines.push(`| \`${addr}\` | \`${this.getClaimable(b.id, addr)} ugnot\` |`);
    }
    lines.push('', '[Back to Dashboard](:) · [Audit Trail](:audit)');
    return lines.join('\n');
  }

  private renderAudit(): string {
    return [
      '# BountyPool — SHA-256 Chained Audit Ledger',
      '',
      `Chain head digest: \`${this.latestAuditDigest}\``,
      '',
      this.renderAuditTable(60),
      '',
      '[Back to Dashboard](:)',
    ].join('\n');
  }

  private renderAuditTable(limit: number): string {
    if (this.audits.length === 0) {
      return '_No audit events recorded._\n';
    }
    const rows = [...this.audits].reverse().slice(0, limit);
    const lines = [
      '| Seq | Block | Action | Bounty | Slot | Actor | Amount | Digest |',
      '|---|---|---|---|---|---|---|---|',
    ];
    for (const e of rows) {
      const slotCol = e.slotIdx > 0 ? `#${e.slotIdx}` : '-';
      lines.push(
        `| #${e.seq} | ${e.height} | \`${e.action}\` | #${e.bountyId} | ${slotCol} | \`${shortAddr(e.actor)}\` | ${e.amountUgnot} | \`${shortDigest(e.digest)}\` |`,
      );
    }
    return lines.join('\n');
  }

  private renderSafety(): string {
    return [
      '# BountyPool — Safety & Conservation Invariants',
      '',
      '1. **Zero-Dust Multi-Slot Allocation:** Slots `1..N-1` receive `totalReward / N` and slot `N` absorbs `totalReward - sum(1..N-1)` so `sum(slotRewards) == totalRewardUgnot` with zero rounding dust.',
      '2. **Anti-Spam Claim Bond & Exclusive Lock:** `ClaimBounty` requires exact `ClaimBondUgnot` attached and rejects Sponsor or appointed Reviewers from claiming slots.',
      '3. **Stale Claim Expiry & Failed-Review Slashing:** `ExpireStaleClaim` (once `ChainHeight > ClaimDeadlineBlk` without submission) or reviewer rejection quorum slashes `ClaimBondLocked` (`SlashedTotalUgnot`) split 50% Sponsor compensation and 50% Treasury Slash Reserve, and cleanly reopens the slot as `OPEN`.',
      '4. **Sponsor Expiry Reclamation (`ReclaimExpired`):** After `ChainHeight > ExpiresAtBlk`, Sponsor can reclaim all `OPEN` un-claimed slots without disturbing active `CLAIMED` or `SUBMITTED` slots.',
      '5. **Strict Ledger Conservation & CEI Pull Claims:** `Locked + Claimable + Claimed + Slashed == Deposited` is asserted on-chain after every mutation, all mutating functions enforce `cur.Previous().IsUserCall()`, and `ClaimPayout` zeroes claimable state before `banker.SendCoins`.',
      '',
      '[Back to Dashboard](:)',
    ].join('\n');
  }

  private slashClaimBond(b: Bounty, s: BountySlot, bond: number, reason: string): void {
    const sponsorComp = mulDivBps(bond, 5000);
    const treasurySlash = bond - sponsorComp;

    b.lockedUgnot -= bond;
    this.totalLockedUgnot -= bond;
    if (sponsorComp > 0) {
      this.addClaimable(b, b.sponsor, sponsorComp);
    }
    b.slashedUgnot += treasurySlash;
    b.slashedTotalUgnot += bond;
    this.totalSlashedUgnot += treasurySlash;
    this.totalSlashedBondGrossUgnot += bond;

    s.status = 'OPEN';
    s.hunter = '';
    s.claimBondLocked = 0;
    s.claimedHeight = 0;
    s.claimDeadlineBlk = 0;
    s.workHashHex = '';
    s.deliverableURI = '';
    s.submittedHeight = 0;
    s.approveVotes = 0;
    s.rejectVotes = 0;
    s.votes = [];
    s.slashCount += 1;
    s.lastSlashReason = reason;
  }

  private parseReviewers(csv: string, sponsor: string): string[] {
    const revs: string[] = [];
    for (const part of csv.split(',')) {
      const addr = part.trim();
      if (!addr) continue;
      requireCond(isValidGnoAddress(addr), 'invalid reviewer address');
      requireCond(addr !== sponsor, 'reviewer cannot be bounty sponsor');
      requireCond(!revs.includes(addr), 'duplicate reviewer address');
      revs.push(addr);
    }
    requireCond(revs.length >= 1 && revs.length <= MAX_REVIEWERS, 'bounty requires 1..9 reviewers');
    return revs;
  }

  private buildSlots(maxSlots: number, totalReward: number): BountySlot[] {
    const slots: BountySlot[] = [];
    const base = Math.floor(totalReward / maxSlots);
    let allocated = 0;
    for (let i = 0; i < maxSlots; i++) {
      const amt = i < maxSlots - 1 ? base : totalReward - allocated;
      if (i < maxSlots - 1) allocated += amt;
      requireCond(amt > 0, 'slot reward must be positive');
      slots.push({
        index: i + 1,
        rewardUgnot: amt,
        status: 'OPEN',
        hunter: '',
        claimBondLocked: 0,
        claimedHeight: 0,
        claimDeadlineBlk: 0,
        workHashHex: '',
        deliverableURI: '',
        submittedHeight: 0,
        approveVotes: 0,
        rejectVotes: 0,
        votes: [],
        resolvedHeight: 0,
        resolutionNote: '',
        slashCount: 0,
        lastSlashReason: '',
      });
    }
    return slots;
  }

  private addClaimable(b: Bounty, addr: string, amount: number): void {
    if (amount <= 0) return;
    this.ensureParticipant(b, addr);
    const key = `${b.id}:${addr}`;
    const next = (this.claimableByKey.get(key) ?? 0) + amount;
    this.claimableByKey.set(key, next);
    b.claimableByAddr[addr] = next;
    b.claimableUgnot += amount;
    this.totalClaimableUgnot += amount;
  }

  private ensureParticipant(b: Bounty, addr: string): void {
    if (!b.participantAddrs.includes(addr)) {
      b.participantAddrs.push(addr);
      b.claimableByAddr[addr] = this.getClaimable(b.id, addr);
    }
  }

  private assertConservation(b: Bounty): void {
    const lhs = b.lockedUgnot + b.claimableUgnot + b.claimedUgnot + b.slashedUgnot;
    requireCond(lhs === b.depositedUgnot, 'bounty ledger conservation invariant violated');
  }

  private mustGetBounty(bountyId: number): Bounty {
    const b = this.bounties.get(bountyId);
    requireCond(Boolean(b), 'bounty not found');
    return b!;
  }

  private mustGetSlot(b: Bounty, slotIdx: number): BountySlot {
    requireCond(Number.isInteger(slotIdx) && slotIdx >= 1 && slotIdx <= b.slots.length, 'slot index out of bounds');
    return b.slots[slotIdx - 1];
  }

  private appendAudit(
    action: string,
    bountyId: number,
    slotIdx: number,
    actor: string,
    amountUgnot: number,
    note: string,
  ): void {
    const seq = this.nextAuditSeq++;
    const height = this.blockHeight;
    const prev = this.latestAuditDigest;
    const payload = `${prev}|${seq}|${height}|${action}|${bountyId}|${slotIdx}|${actor}|${amountUgnot}|${note}`;
    const digest = sha256Hex(payload);
    this.audits.push({
      seq,
      height,
      action,
      bountyId,
      slotIdx,
      actor,
      amountUgnot,
      note,
      prevDigest: prev,
      digest,
    });
    this.latestAuditDigest = digest;
  }
}

export function createSeededBountyPoolRealm(): BountyPoolRealm {
  const realm = new BountyPoolRealm('onyx-1', 148200);
  const revs = `${DEMO_ADDRESSES.rev1},${DEMO_ADDRESSES.rev2},${DEMO_ADDRESSES.rev3}`;

  // Bounty #1: Multi-slot protocol bug bounty (Slot 1 APPROVED & claimed, Slot 2 SUBMITTED awaiting 1 more vote, Slot 3 CLAIMED with active TTL)
  const b1 = realm.postBounty(
    { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 1500001 },
    'GnoVM Storage Gas & AVL Cursor Audit',
    'https://github.com/cocvn157/bounty-pool/issues/1',
    revs,
    2,
    3,
    75001,
    30,
    180,
  );
  realm.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 75001 }, b1, 1);
  realm.advanceBlocks(4);
  const h1 = computeWorkDigest(
    DEMO_ADDRESSES.hunter1,
    b1,
    1,
    'https://github.com/cocvn157/bounty-pool/pull/11',
    'Patch AVL reverse iterator boundary panic',
  );
  realm.submitWork(
    { address: DEMO_ADDRESSES.hunter1, isUserCall: true },
    b1,
    1,
    h1,
    'https://github.com/cocvn157/bounty-pool/pull/11',
  );
  realm.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, b1, 1, true, 'Reproducible test vector passes');
  realm.voteReview({ address: DEMO_ADDRESSES.rev2, isUserCall: true }, b1, 1, true, 'Gas bounds verified cleanly');
  realm.claimPayout({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, b1);

  realm.claimBounty({ address: DEMO_ADDRESSES.hunter2, isUserCall: true, sentUgnot: 75001 }, b1, 2);
  realm.advanceBlocks(3);
  const h2 = computeWorkDigest(
    DEMO_ADDRESSES.hunter2,
    b1,
    2,
    'https://github.com/cocvn157/bounty-pool/pull/14',
    'Storage metering overflow guard',
  );
  realm.submitWork(
    { address: DEMO_ADDRESSES.hunter2, isUserCall: true },
    b1,
    2,
    h2,
    'https://github.com/cocvn157/bounty-pool/pull/14',
  );
  realm.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, b1, 2, true, 'Overflow check confirmed, awaiting 2nd reviewer');

  realm.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 75001 }, b1, 3);
  realm.advanceBlocks(5);

  // Bounty #2: Single-slot bounty where a squatter's stale claim expired and was slashed, reopening the slot OPEN
  const b2 = realm.postBounty(
    { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 600000 },
    'IBC-Lite Relayer Proof Verifier',
    'https://github.com/cocvn157/bounty-pool/issues/2',
    revs,
    2,
    1,
    50001,
    12,
    150,
  );
  realm.claimBounty({ address: DEMO_ADDRESSES.hunter2, isUserCall: true, sentUgnot: 50001 }, b2, 1);
  realm.advanceBlocks(13);
  realm.expireStaleClaim({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, b2, 1);

  // Bounty #3: Two-slot bounty fully settled (1 approved, 1 rejected -> slashed -> reopened -> approved)
  const b3 = realm.postBounty(
    { address: DEMO_ADDRESSES.sponsor, isUserCall: true, sentUgnot: 800000 },
    'gnokey Multisig Signing Scripts',
    'https://github.com/cocvn157/bounty-pool/issues/3',
    revs,
    2,
    2,
    40000,
    25,
    120,
  );
  realm.claimBounty({ address: DEMO_ADDRESSES.hunter1, isUserCall: true, sentUgnot: 40000 }, b3, 1);
  const h3a = computeWorkDigest(
    DEMO_ADDRESSES.hunter1,
    b3,
    1,
    'https://github.com/cocvn157/bounty-pool/pull/21',
    'CLI multisig sign & broadcast helpers',
  );
  realm.submitWork(
    { address: DEMO_ADDRESSES.hunter1, isUserCall: true },
    b3,
    1,
    h3a,
    'https://github.com/cocvn157/bounty-pool/pull/21',
  );
  realm.voteReview({ address: DEMO_ADDRESSES.rev1, isUserCall: true }, b3, 1, true, 'All multisig tests pass');
  realm.voteReview({ address: DEMO_ADDRESSES.rev3, isUserCall: true }, b3, 1, true, 'Confirmed deterministic output');
  realm.claimPayout({ address: DEMO_ADDRESSES.hunter1, isUserCall: true }, b3);

  realm.claimBounty({ address: DEMO_ADDRESSES.hunter2, isUserCall: true, sentUgnot: 40000 }, b3, 2);
  const h3b = computeWorkDigest(
    DEMO_ADDRESSES.hunter2,
    b3,
    2,
    'https://github.com/cocvn157/bounty-pool/pull/22',
    'Air-gapped ledger verification test',
  );
  realm.submitWork(
    { address: DEMO_ADDRESSES.hunter2, isUserCall: true },
    b3,
    2,
    h3b,
    'https://github.com/cocvn157/bounty-pool/pull/22',
  );
  realm.voteReview({ address: DEMO_ADDRESSES.rev2, isUserCall: true }, b3, 2, true, 'Clean verification script');
  realm.voteReview({ address: DEMO_ADDRESSES.rev3, isUserCall: true }, b3, 2, true, 'Signed payload matches spec');
  realm.claimPayout({ address: DEMO_ADDRESSES.hunter2, isUserCall: true }, b3);

  return realm;
}
